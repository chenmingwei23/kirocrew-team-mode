"""Limits counted from the ledger: stop switch, the token budget, a few message rules.

Every number here is recomputed from the files on each call, so a gateway or MCP
server restart neither resets a counter nor lets a check drift from its charge.
Callers that check and then write hold ``ledger.transaction(root)`` around both.

**Token budgets.** Bots may talk to each other for as long as they like: there is
no hop count, no per-Bot or per-room hourly cap and no chain backstop. The bar raiser
(``bar_raiser.py``) steps in when a room looks stuck. What stops the spending is tokens:

* **each room** has its own budget, ≈ 1M estimated tokens (:data:`ROOM_TOKENS_EST`).
  A charge names the rooms it was for (``rooms``); a wake for two rooms is split
  between them. Once a room has used its budget, nothing more is spent for it (its
  items wake nobody, its bar raiser opens no case) and that room alone says so in one
  line. The owner adds one more room budget from the room (``room/budget_added``).
  A room may go over by the one charge that crossed it: the check is after, so a wake
  is never cut in half.
* **the gateway** keeps one total, ≈ 2M (:data:`TOTAL_TOKENS_EST`), as the backstop
  over every room. Reaching it writes ``control/stopped {reason: "budget"}`` and every
  room says so in one line, as before.

Every wake, secretary run and bar raiser case charges both.

Tokens are an estimate only (≈ 45k a hot wake, ≈ 96k a cold one, ≈ 5k a secretary
run, ≈ 20k a bar raiser case): the app cannot read real usage.

**Hard caps only tighten.** The owner may set a lower budget (``budget/limits_set``); a
value above a hard cap is kept as asked but not applied (:func:`effective_caps`).
Leads have no tool that sets limits at all.

**Owner away.** The page notes the owner's presence (``owner/seen``, at most once per
:data:`SEEN_EVERY_SECS`). After :data:`OWNER_AWAY_SECS` (or the owner's tighter
``owner_away_secs``) with no sign of the owner, batch wakes pause; they resume the
next time the owner shows up (:func:`owner_away`).
"""

from __future__ import annotations

import time
from pathlib import Path

from . import ledger

CONTROL = "control.jsonl"
#: The owner's own decisions live apart, in ``<app data>/owner/`` (``OWNER_DIR``), which
#: ``app.json`` declares in ``agentReadOnlyDirs``: every agent sandbox (a Bot's shell, the
#: Bot's own Team Mode tool server) can read it and never write it, while the in-gateway
#: page routes and the owner's own terminal can. ``control.jsonl`` stays writable by the
#: tool server (it charges wakes), so a row of these types found there is not believed,
#: except a stop, which only tightens.
OWNER_DIR = "owner"
OWNER_FILE = "owner.jsonl"
AUTHORITY = frozenset({"control/stopped", "control/resumed", "budget/reset", "room/budget_added",
                       "budget/limits_set"})

# --- token budgets: one per room, one gateway total as the backstop
TOTAL_TOKENS_EST = 2_000_000
ROOM_TOKENS_EST = 1_000_000
HOT_WAKE_TOKENS = 45_000
COLD_WAKE_TOKENS = 96_000
SECRETARY_TOKENS = 5_000
BAR_RAISER_TOKENS = 20_000
HOT_WINDOW_SECS = 300
#: What each ``charge`` kind costs in estimated tokens (``tokens`` is charged as given).
KIND_TOKENS = {"secretary": SECRETARY_TOKENS, "bar_raiser": BAR_RAISER_TOKENS}
BUDGET_TEXT = "The budget is used up, so the Bots stopped. The owner can add more."

# --- message rules (not rates)
DUP_TEXT_SECS = 30
UNSOLICITED_MAIN_REPLIES = 2
MAX_MENTIONS = 3
MAX_CC = 8
MAX_OPEN_ASSIGN_PAIR = 6
EVERYONE_PER_SENDER_HOUR = 2
EVERYONE_PER_GROUP_HOUR = 6
MAX_TEXT = 16_000
GROUP_MIN, GROUP_MAX = 2, 6

ADVICE_STOP = "do not retry; end this turn"

# --- owner away (botroster idle_routines pauses routines after 14 days nobody looked;
# a demo spends per hour, so the hard cap here is 2 hours and the owner may only shorten it)
OWNER_AWAY_SECS = 2 * 3600
SEEN_EVERY_SECS = 60

LIMIT_KEYS = ("total_tokens_est", "room_tokens_est", "owner_away_secs")
MIN_CAPS = {"owner_away_secs": 60}
COUNTED = ("wake", "tokens", "secretary", "bar_raiser", "message")


def hard_caps() -> dict[str, int]:
    """The hard caps (read at call time). The owner's limits may only be lower."""
    return {"total_tokens_est": TOTAL_TOKENS_EST, "room_tokens_est": ROOM_TOKENS_EST,
            "owner_away_secs": OWNER_AWAY_SECS}


def owner_root(root: Path) -> Path:
    """The sealed ledger root beside ``root`` (``<app data>/ledger`` -> ``<app data>/owner``,
    which ``app.json`` seals). A ledger kept anywhere else (``TEAM_MODE_LEDGER``, a test's
    directory) keeps its owner file inside itself, never in a directory it does not own."""
    root = Path(root)
    return root.parent / OWNER_DIR if root.name == "ledger" else root / OWNER_DIR


def owner_rows(root: Path) -> list[dict]:
    r = owner_root(root)
    return ledger.read(r, OWNER_FILE) if (r / OWNER_FILE).exists() else []


def owner_append(root: Path, rows: list[tuple[str, str, dict]]) -> list[int]:
    """Write the owner's rows. Raises ``OSError`` inside an agent sandbox (sealed)."""
    return ledger.append_many(owner_root(root), [(OWNER_FILE, t, by, d) for t, by, d in rows])


def owner_decide(root: Path, rows: list[tuple[str, str, dict]]) -> list[int]:
    """An owner's decision: into the sealed owner file first (what :func:`_control` believes),
    then the same rows into ``control.jsonl`` as before, for the readers that read that file
    themselves (the old rooms' modules and ``crons/inbox_probe.py``). Inside a sandbox the
    first write fails, so nothing is written at all."""
    owner_append(root, rows)
    return ledger.append_many(root, [(CONTROL, t, by, d) for t, by, d in rows])


def _control(root: Path) -> list[dict]:
    """``control.jsonl`` with the owner's decisions taken only from the sealed file, in time order."""
    rows = [r for r in ledger.read(root, CONTROL)
            if r["type"] not in AUTHORITY or (r["type"] == "control/stopped")]
    rows += owner_rows(root)
    return sorted(rows, key=lambda r: r["ts"])


def effective_caps(rows: list[dict]) -> dict:
    """``{caps, asked, clamped}`` from the newest ``budget/limits_set`` (pure).

    ``caps`` is what is enforced: ``min(asked, hard cap)`` per key. ``clamped`` names
    every key the owner asked looser than its hard cap; for those the hard cap applies.
    Keys an older version stored (hourly caps) are ignored.
    """
    hard = hard_caps()
    asked: dict[str, int] = {}
    for row in rows:
        if row["type"] == "budget/limits_set":
            asked = {k: int(v) for k, v in (row["data"].get("limits") or {}).items() if k in hard}
    caps = {k: min(asked.get(k, h), h) for k, h in hard.items()}
    clamped = sorted(k for k, v in asked.items() if v > hard[k])
    return {"caps": caps, "asked": asked, "clamped": clamped, "hard": hard}


def set_limits(root: Path, values: object, by: str = "owner") -> dict:
    """The owner's limits replace the previous ones. Unknown keys and non-positive
    numbers are refused; a value above a hard cap is stored as asked and clamped."""
    if not isinstance(values, dict):
        return {"status": "refused", "reason": "bad_limits"}
    clean: dict[str, int] = {}
    for k, v in values.items():
        if k not in LIMIT_KEYS:
            return {"status": "refused", "reason": "unknown_limit", "key": k}
        if not isinstance(v, int) or isinstance(v, bool) or v < MIN_CAPS.get(k, 1) or v > 10 ** 9:
            return {"status": "refused", "reason": "bad_limit", "key": k}
        clean[k] = v
    owner_decide(root, [("budget/limits_set", by, {"limits": clean})])
    return {"status": "accepted", **effective_caps(_control(root))}


def owner_seen_ts(rows: list[dict]) -> float | None:
    seen = None
    for row in rows:
        if row["type"] == "owner/seen":
            seen = row["ts"]
    return seen


def owner_away(rows: list[dict], now: float) -> bool:
    """True when the owner was last seen longer ago than the away cap (pure).

    Never seen at all counts as present (an older install has no ``owner/seen`` row;
    botroster also skips the pause when its last-seen marker is missing)."""
    seen = owner_seen_ts(rows)
    return seen is not None and now - seen >= effective_caps(rows)["caps"]["owner_away_secs"]


def batch_paused_since(rows: list[dict]) -> float | None:
    """ts of the open ``wake/batch_paused`` (no ``wake/batch_resumed`` after it), else None."""
    since = None
    for row in rows:
        if row["type"] == "wake/batch_paused":
            since = row["ts"]
        elif row["type"] == "wake/batch_resumed":
            since = None
    return since


def note_owner_seen(root: Path, now: float | None = None) -> None:
    """Record the owner's presence (at most once a minute) and end a pause it ends."""
    now = time.time() if now is None else now
    rows = _control(root)
    seen = owner_seen_ts(rows)
    paused = batch_paused_since(rows) is not None
    if not paused and seen is not None and now - seen < SEEN_EVERY_SECS:
        return
    with ledger.transaction(root):
        out = [(CONTROL, "owner/seen", "owner", {})]
        if batch_paused_since(_control(root)) is not None:
            out.append((CONTROL, "wake/batch_resumed", "app", {"reason": "owner_back"}))
        ledger.append_many(root, out, now=now)


def stopped(root: Path, rows: list[dict] | None = None) -> bool:
    """True after ``control/stopped`` with no later ``control/resumed``."""
    state = False
    for row in rows if rows is not None else _control(root):
        if row["type"] == "control/stopped":
            state = True
        elif row["type"] == "control/resumed":
            state = False
    return state


def stop_reason(root: Path) -> str:
    reason = ""
    for row in _control(root):
        if row["type"] == "control/stopped":
            reason = row["data"].get("reason", "")
        elif row["type"] == "control/resumed":
            reason = ""
    return reason


def app_running(rows: list[dict]) -> bool:
    """True when the newest ``app/started`` is after the newest ``app/stopped``."""
    started = stopped_at = 0
    for row in rows:
        if row["type"] == "app/started":
            started = row["seq"]
        elif row["type"] == "app/stopped":
            stopped_at = row["seq"]
    return started > stopped_at


def usage(root: Path, now: float | None = None, rows: list[dict] | None = None) -> dict:
    """Counters since the last ``budget/reset`` (totals) and in the last hour (shown only)."""
    now = time.time() if now is None else now
    rows = rows if rows is not None else _control(root)
    totals = dict.fromkeys(COUNTED, 0)
    hour = dict.fromkeys(totals, 0)
    per_lead_hour: dict[str, int] = {}
    last_wake: dict[str, float] = {}
    hot = cold = 0
    for row in rows:
        if row["type"] == "budget/reset":
            totals = dict.fromkeys(totals, 0)
            hour = dict.fromkeys(totals, 0)
            per_lead_hour = {}
            hot = cold = 0
        if row["type"] == "budget/charged" and row["data"].get("kind") == "tokens":
            n = int(row["data"].get("n", 0))
            hot += n == HOT_WAKE_TOKENS
            cold += n == COLD_WAKE_TOKENS
        if row["type"] != "budget/charged":
            continue
        d = row["data"]
        kind, n = d.get("kind", ""), int(d.get("n", 1))
        if kind not in totals:
            continue
        totals[kind] += n
        if now - row["ts"] < 3600:
            hour[kind] += n
            if kind == "wake" and d.get("lead_id"):
                per_lead_hour[d["lead_id"]] = per_lead_hour.get(d["lead_id"], 0) + n
        if kind == "wake" and d.get("lead_id"):
            last_wake[d["lead_id"]] = row["ts"]
    caps = effective_caps(rows)["caps"]
    return {"totals": totals, "hour": hour, "per_lead_hour": per_lead_hour, "last_wake": last_wake,
            "hot_wakes": hot, "cold_wakes": cold, "caps": {"total_tokens_est": caps["total_tokens_est"]}}


def room_usage(rows: list[dict]) -> dict[str, dict]:
    """``{room: {used, cap, added, spent_since}}`` since the last gateway ``budget/reset`` (pure).

    ``cap`` is the room budget (the owner's ``room_tokens_est`` or the default) times
    one plus each ``room/budget_added``. ``spent_since`` is when the room reached its
    cap (None while it has some left)."""
    base = effective_caps(rows)["caps"]["room_tokens_est"]
    out: dict[str, dict] = {}

    def room(cid: str) -> dict:
        return out.setdefault(cid, {"used": 0, "cap": base, "added": 0, "spent_since": None})
    for row in rows:
        t, d = row["type"], row["data"]
        if t == "budget/reset":
            out = {}
        elif t == "room/budget_added" and isinstance(d.get("channel_id"), str):
            r = room(d["channel_id"])
            r["added"] += 1
            r["cap"] = base * (1 + r["added"])
            if r["used"] < r["cap"]:
                r["spent_since"] = None
        elif t == "budget/charged" and d.get("kind") == "tokens" and isinstance(d.get("rooms"), dict):
            for cid, n in d["rooms"].items():
                r = room(cid)
                r["used"] += int(n)
                if r["used"] >= r["cap"] and r["spent_since"] is None:
                    r["spent_since"] = row["ts"]
    for r in out.values():  # a lowered room budget applies to rooms already counted
        r["cap"] = base * (1 + r["added"])
        if r["used"] < r["cap"]:
            r["spent_since"] = None
    return out


def room_budget(root: Path, room: str, rows: list[dict] | None = None) -> dict:
    """``{used, cap, left, spent}`` for one room."""
    rows = rows if rows is not None else _control(root)
    r = room_usage(rows).get(room) or {"used": 0, "cap": effective_caps(rows)["caps"]["room_tokens_est"],
                                       "spent_since": None}
    return {"used": r["used"], "cap": r["cap"], "left": max(0, r["cap"] - r["used"]),
            "spent": r["spent_since"] is not None}


def spent_rooms(root: Path, rows: list[dict] | None = None) -> set[str]:
    """Rooms that used up their own budget: nothing more is spent for them."""
    rows = rows if rows is not None else _control(root)
    return {cid for cid, r in room_usage(rows).items() if r["spent_since"] is not None}


def add_room_budget(root: Path, room: str, by: str = "owner") -> dict:
    """One more room budget for ``room`` (the owner's button in the room). If the gateway
    total had stopped everything, that is started again too (``budget/reset``), since
    one room's button cannot help while the backstop holds every room."""
    rows = _control(root)
    out = [("room/budget_added", by, {"channel_id": room})]
    if stopped(root, rows) and stop_reason(root) == "budget":
        out = [("budget/reset", by, {}), ("control/resumed", by, {})]
    owner_decide(root, out)
    return {"status": "accepted", **room_budget(root, room)}


def _split(tokens: int, rooms: list[str]) -> dict[str, int]:
    """``tokens`` shared out over ``rooms`` (the remainder goes to the first)."""
    rooms = list(dict.fromkeys(r for r in rooms if isinstance(r, str) and r))
    if not rooms or not tokens:
        return {}
    each, rest = divmod(tokens, len(rooms))
    return {cid: each + (rest if i == 0 else 0) for i, cid in enumerate(rooms)}


def wake_tokens_estimate(root: Path, lead_id: str, now: float | None = None) -> int:
    now = time.time() if now is None else now
    last = usage(root, now)["last_wake"].get(lead_id)
    return HOT_WAKE_TOKENS if last is not None and now - last < HOT_WINDOW_SECS else COLD_WAKE_TOKENS


def charge(root: Path, kind: str, n: int = 1, *, lead_id: str | None = None,
           now: float | None = None, rooms: list[str] | None = None) -> bool:
    """Record ``n`` units of ``kind``; False past a budget.

    ``kind`` is one of ``wake``, ``tokens``, ``secretary``, ``bar_raiser``,
    ``message``. ``secretary`` and ``bar_raiser`` also charge their token estimate
    (:data:`KIND_TOKENS`), both or neither. ``rooms`` names the rooms the tokens were
    spent for; the token row carries each room's share. A charge for a room that has
    used up its own budget is refused and records nothing (callers leave such rooms out
    first, so this is the backstop). A charge that would cross the gateway total is not
    recorded; the gateway stop is. Already stopped also returns False, so nothing is
    spent while stopped.
    """
    now = time.time() if now is None else now
    with ledger.transaction(root):
        rows = _control(root)
        if stopped(root, rows):
            return False
        u = usage(root, now, rows)
        tokens = n if kind == "tokens" else KIND_TOKENS.get(kind, 0) * n
        share = _split(tokens, rooms or [])
        if share and set(share) & spent_rooms(root, rows):
            return False
        if tokens and u["totals"]["tokens"] + tokens > u["caps"]["total_tokens_est"]:
            ledger.append(root, CONTROL, "control/stopped", "app",
                          {"reason": "budget", "limit": "total_tokens_est", "kind": kind}, now=now)
            return False
        data = {"kind": kind, "n": n}
        if lead_id:
            data["lead_id"] = lead_id
        if kind == "tokens" and share:
            data["rooms"] = share
        out = [(CONTROL, "budget/charged", "app", data)]
        if kind in KIND_TOKENS:
            out.append((CONTROL, "budget/charged", "app",
                        {"kind": "tokens", "n": tokens, **({"rooms": share} if share else {})}))
        ledger.append_many(root, out, now=now)
        return True


def charge_wake(root: Path, lead_id: str, now: float | None = None, rooms: list[str] | None = None) -> bool:
    """One wake delivery plus its token estimate, both or neither."""
    now = time.time() if now is None else now
    with ledger.transaction(root):
        rows = _control(root)
        u = usage(root, now, rows)
        tokens = wake_tokens_estimate(root, lead_id, now)
        if set(rooms or []) & spent_rooms(root, rows):
            return False
        if u["totals"]["tokens"] + tokens > u["caps"]["total_tokens_est"]:
            return charge(root, "tokens", tokens, now=now)  # writes the stop
        if not charge(root, "wake", 1, lead_id=lead_id, now=now):
            return False
        return charge(root, "tokens", tokens, now=now, rooms=rooms)


def stop(root: Path, reason: str, by: str = "owner") -> int:
    return owner_decide(root, [("control/stopped", by, {"reason": reason})])[0]


def resume(root: Path, *, reset_budget: bool = False, by: str = "owner") -> list[int]:
    rows = [("control/resumed", by, {})]
    if reset_budget:
        rows.insert(0, ("budget/reset", by, {}))
    return owner_decide(root, rows)


# --------------------------------------------------------------------------- chain segments


def is_person(by: object) -> bool:
    """The hub's owner (``owner``) or the other owner in a shared room (``peer:P-x``)."""
    return by == "owner" or str(by).startswith("peer:")


def _in_timeline(m: dict, timeline: str) -> bool:
    if timeline == "main":
        return m["thread_id"] is None or m["also_main"]
    return m["thread_id"] == timeline


def _reset_seq(rows: list[dict], channel: dict, timeline: str) -> int:
    """Seq of the newest segment start in ``timeline``: a person's message or ``chain/reset``.

    A segment is what the bar raiser rules on and what its "stop" closes until a person
    speaks again; nothing counts hops in it any more."""
    last = 0
    for row in rows:
        t, d = row["type"], row["data"]
        if t == "message/posted" and is_person(row["by"]):
            m = channel["messages"].get(d["msg_id"])
            if m is not None and _in_timeline(m, timeline):
                last = row["seq"]
        elif t == "chain/reset" and (d.get("thread_id") or "main") == timeline:
            last = row["seq"]
    return last
