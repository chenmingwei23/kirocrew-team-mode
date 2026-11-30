"""What each Bot in a room is doing right now: woken, working, using a tool, done.

Nothing here is a ledger row. It is a live view built from three sources:

* the Bot's member file: ``wake/due`` / ``wake/sent`` (it was woken for these rooms),
  ``wake/skipped`` (its secretary let it sleep), and its own posts in the room;
* ``GET /api/members`` with the app token (scope ``read``): ``status: busy | idle``
  for each ticked Bot. The wake loop polls it only while some Bot was woken lately;
* ``<ledger root>/activity/<lead_id>.json``: the newest Team Mode tool the Bot
  called, written by ``mcp/server.py`` on every call.

shortcut: the host gives an app no reach into a Bot's chat (api-reference "Bots"), so
only Team Mode's own tools (team_inbox_read, team_send ...) can be named. Any other
tool the Bot runs shows as plain "working". Upgrade when the host offers apps a
turn-activity read.

A Bot from another owner is reported by its own gateway: each gateway sends an
``activity`` envelope for its own Bots when their state changes (crossowner.py), and
:func:`set_remote` keeps the newest one in memory.
"""

from __future__ import annotations

import json
import os
import time
from pathlib import Path
from typing import Any

from . import fold, identity, ledger

#: A wake older than this, with nothing seen since, is no longer shown.
ACTIVE_SECS = 20 * 60
#: A tool call newer than this, while the Bot is busy, is what it is doing now.
TOOL_SECS = 20.0
#: "Done" stays on the Bot's dot this long after it finished.
DONE_SECS = 120.0
#: At most one ``GET /api/members`` this often.
POLL_SECS = 3.0
#: A busy reading older than this is stale (the page shows the wake only).
BUSY_STALE_SECS = 30.0
#: What a remote Bot's own gateway said stays this long without a new report.
REMOTE_SECS = 30 * 60

STATES = ("idle", "woken", "working", "tool", "done", "skipped")

# bot crew key -> {"busy": bool, "ts": seen at, "since": busy since}
_busy: dict[str, dict] = {}
_last_poll = {"at": 0.0}
# (room, lead_id) -> {"state", "tool", "why", "since", "ts"}
_remote: dict[tuple[str, str], dict] = {}


# --------------------------------------------------------------------------- tool calls (MCP side)


def _tool_path(root: Path, lead_id: str) -> Path:
    return Path(root) / "activity" / f"{lead_id}.json"


def note_tool(root: Path, lead_id: str, tool: str, now: float | None = None) -> None:
    """Record the newest Team Mode tool a lead called. Never raises: a tool call must
    not fail because its activity line could not be written."""
    try:
        path = _tool_path(root, lead_id)
        path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        tmp = path.with_suffix(f".{os.getpid()}.tmp")
        tmp.write_text(json.dumps({"tool": str(tool)[:64], "ts": time.time() if now is None else now}))
        os.replace(tmp, path)
    except OSError:
        pass


def last_tool(root: Path, lead_id: str) -> dict:
    try:
        d = json.loads(_tool_path(root, lead_id).read_text())
        return d if isinstance(d, dict) and isinstance(d.get("tool"), str) else {}
    except (OSError, ValueError):
        return {}


# --------------------------------------------------------------------------- busy / idle (host)


def record_busy(bot: str, busy: bool, now: float | None = None) -> None:
    now = time.time() if now is None else now
    key = bot.strip().lower()
    prev = _busy.get(key)
    since = prev["since"] if prev and prev["busy"] and busy else now
    _busy[key] = {"busy": bool(busy), "ts": now, "since": since,
                  "idle_after_busy": now if prev and prev["busy"] and not busy else
                  (prev or {}).get("idle_after_busy", 0.0)}


def _woken_lately(root: Path, now: float) -> list[dict]:
    out = []
    for lid, lead in identity.active_leads(root).items():
        if lead.get("kind") == "remote" or not lead.get("bot"):
            continue
        rows = ledger.read(root, fold.member_file(lid))
        wake = next((r for r in reversed(rows) if r["type"] in ("wake/due", "wake/sent")), None)
        prev = _busy.get(lead["bot"].strip().lower())
        if (wake and now - wake["ts"] < ACTIVE_SECS) or (prev and prev["busy"]):
            out.append(lead)
    return out


async def poll(ctx: Any, root: Path, now: float | None = None) -> int:
    """Read the ticked Bots' busy/idle once, if a Bot was woken lately. Returns rows read."""
    from . import bot_wake
    import aiohttp

    now = time.time() if now is None else now
    if now - _last_poll["at"] < POLL_SECS or not _woken_lately(root, now):
        return 0
    _last_poll["at"] = now
    sess = await bot_wake._session(ctx)
    if isinstance(sess, str):
        return 0
    origin, headers = sess
    try:
        timeout = aiohttp.ClientTimeout(total=bot_wake.TIMEOUT_SECS)
        async with aiohttp.ClientSession(timeout=timeout, headers=headers) as http:
            async with http.get(f"{origin}/api/members") as resp:
                if resp.status != 200:
                    return 0
                rows = (await resp.json(content_type=None)).get("data") or []
    except (aiohttp.ClientError, TimeoutError, ValueError):
        return 0
    n = 0
    for row in rows:
        if isinstance(row, dict) and row.get("status") in ("busy", "idle"):
            for key in {str(row.get("id", "")), str(row.get("name", ""))} - {""}:
                record_busy(key, row["status"] == "busy", now)
            n += 1
    return n


# --------------------------------------------------------------------------- the view


def _rooms_of(row: dict) -> set[str]:
    d = row.get("data") or {}
    rooms = set(d.get("rooms") or [])
    rooms |= set((d.get("upto") or {}).keys()) if isinstance(d.get("upto"), dict) else set()
    for c in ((d.get("summary") or {}).get("channels") or []):
        if isinstance(c, dict) and c.get("channel_id"):
            rooms.add(c["channel_id"])
    return rooms


def bot_now(root: Path, lead_id: str, room: str, now: float | None = None,
            channel_rows: list[dict] | None = None) -> dict:
    """``{state, tool, why, since}`` for one of MY Bots in one room. ``state`` is one of
    :data:`STATES`; ``tool`` is set only for ``tool``, ``why`` only for ``skipped``."""
    from . import secretary

    now = time.time() if now is None else now
    lead = identity.active_leads(root).get(lead_id) or {}
    idle = {"state": "idle", "tool": "", "why": "", "since": 0.0}
    rows = ledger.read(root, fold.member_file(lead_id))
    wake = skip = None
    sent_seq: set[int] = set()
    for r in reversed(rows):
        if r["type"] == "wake/sent":
            sent_seq.add(r["data"].get("due_seq"))
        if wake is None and r["type"] == "wake/due" and room in _rooms_of(r):
            wake = r
        if skip is None and r["type"] == secretary.SKIPPED and room in _rooms_of(r):
            skip = r
        if wake and skip:
            break
    if channel_rows is None:
        channel_rows = ledger.read(root, fold.channel_file(room))
    posted = max((r["ts"] for r in channel_rows
                  if r["type"] == "message/posted" and fold.actor(r["by"]) == lead_id), default=0.0)
    b = _busy.get(str(lead.get("bot", "")).strip().lower()) or {}
    fresh = b and now - b["ts"] < BUSY_STALE_SECS
    if wake is not None and now - wake["ts"] < ACTIVE_SECS and (skip is None or wake["ts"] >= skip["ts"]):
        t = last_tool(root, lead_id)
        if posted >= wake["ts"] and posted >= t.get("ts", 0) - 1:
            # it answered here and has called nothing since: its turn may still be closing,
            # but for the room the job is done
            return {"state": "done", "tool": "", "why": "", "since": posted} \
                if now - posted < DONE_SECS else idle
        if fresh and b["busy"]:
            if t and now - t.get("ts", 0) < TOOL_SECS and t.get("ts", 0) >= wake["ts"]:
                return {"state": "tool", "tool": t["tool"], "why": "", "since": t["ts"]}
            return {"state": "working", "tool": "", "why": "", "since": max(b["since"], wake["ts"])}
        finished = max(posted, b.get("idle_after_busy", 0.0) if b else 0.0)
        if finished >= wake["ts"]:
            return {"state": "done", "tool": "", "why": "", "since": finished} \
                if now - finished < DONE_SECS else idle
        return {"state": "woken", "tool": "", "why": "", "since": wake["ts"]}
    if skip is not None and now - skip["ts"] < ACTIVE_SECS:
        why = secretary.SKIP_WHY.get(skip["data"].get("reason"), "nothing new for it")
        return {"state": "skipped", "tool": "", "why": why, "since": skip["ts"]}
    return idle


def set_remote(room: str, lead_id: str, report: dict, now: float | None = None) -> bool:
    """Keep what another owner's gateway said its Bot is doing. False if malformed."""
    if not isinstance(report, dict) or report.get("state") not in STATES:
        return False
    tool, why, age = report.get("tool", ""), report.get("why", ""), report.get("age_min", 0)
    if not isinstance(tool, str) or not isinstance(why, str) or not isinstance(age, int) or isinstance(age, bool):
        return False
    now = time.time() if now is None else now
    _remote[(room, lead_id)] = {"state": report["state"], "tool": tool[:64], "why": why[:80],
                                "since": now - 60 * min(max(age, 0), 24 * 60), "ts": now}
    return True


def remote_now(room: str, lead_id: str, now: float | None = None) -> dict:
    now = time.time() if now is None else now
    r = _remote.get((room, lead_id))
    if not r or now - r["ts"] > REMOTE_SECS:
        return {"state": "idle", "tool": "", "why": "", "since": 0.0}
    return {k: r[k] for k in ("state", "tool", "why", "since")}


def wire(state: dict, now: float | None = None) -> dict:
    """The part of a state another gateway gets: an age in whole minutes, never a
    timestamp (its clock is its own)."""
    now = time.time() if now is None else now
    age = int((now - state["since"]) // 60) if state.get("since") else 0
    return {"state": state["state"], "tool": state["tool"], "why": state["why"], "age_min": max(0, age)}


def mine_in_room(root: Path, room: str, now: float | None = None) -> dict[str, dict]:
    """``{lead_id: wire state}`` for my own Bots in ``room`` (what an envelope carries)."""
    now = time.time() if now is None else now
    try:
        ch = fold.fold_channel(root, room)
    except ledger.LedgerError:
        return {}
    rows = ledger.read(root, fold.channel_file(room))
    leads = identity.active_leads(root)
    return {lid: wire(bot_now(root, lid, room, now, rows), now) for lid in ch["members"]
            if lid in leads and leads[lid].get("kind") != "remote"}
