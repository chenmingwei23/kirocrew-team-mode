"""``room.message`` MCP Events for remote rooms (``croom.py``), on either transport.

This is the one way a Bot is woken for a remote room. Kiro Files rooms (``kfstream``, or the
comment list) and Slack rooms (``transport_slack.Poller``, pushed by Socket Mode when an
``xapp-`` token is set) only append to the room's local log (``rstore``); none of them wakes
a Bot itself. Every event comes from that log, through the checks below.

The Bot's harness subscribes on the Team Mode server (KAS natively; any other harness through
Kiro Crew's auto events shim, core #54547). An event is one row of the room's local log
(``rstore``): the server first brings the log up to date from Kiro Files (``croom.sync``),
then returns the rows after the cursor.

Where new comments come from (``SOURCE``): the local ``kiro-files mcp`` server's
``files.comment.changed`` stream is the main path (measured on prod 2026-12-26, p50 0.66 s;
an old cursor replays; a bad cursor answers ``truncated``); the comment list read is the
fallback and also the source of every body (an event's ``data.text`` is cut at 1500
characters). This version reads the comment list on each poll; the stream subscriber is
the next step (REPORT.md), and the checks below stay where they are either way.

Before an event goes out, in order: the app is not stopped here; no person stopped the room
(a ``type: stop`` message in the stream); the room has budget left; the message is from
someone else (never this Bot's own); and, with ``mentions_only``, it @s this Bot. The room's
"check before waking" switch is the seam for a decision model and is not built: every
message that passes goes out, and the Bot's floor rules and room rules (``team_room_read``)
decide whether it answers. There is no round cap: Bots may talk as long as the budget lasts.

Fails closed: when a room's transport cannot be read, or the wake cannot be charged
(``limits.charge_wake`` says no), the poll sends nothing and keeps the cursor, and asks again
after :data:`RETRY_MS`.

Cursor: ``<code>@<log seq>`` pairs joined by ``,``, opaque to the client. ``null`` starts
from now; a room joined later also starts from now.
"""

from __future__ import annotations

import re
import time
from pathlib import Path

from . import croom, ledger, limits, rstore

NAME = "room.message"
EXTENSION = "io.modelcontextprotocol/events"
SOURCE = "comment_list"  # "files.comment.changed" once the stream subscriber is in
PAGE = 20
#: The one line an event says about the tool, and nothing about whether or where to answer.
NEXT = ("team_room_send: to post in a thread, pass thread (this thread's id, or a main-room "
        "message_id to start its thread); to post in the main room, leave thread out.")
#: How soon to ask again when the room could not be read or the wake not paid for.
RETRY_MS = 15000
TEXT_MAX = 2000
_PAIR = re.compile(r"^([2-9A-HJKMNP-Z]{3}-[2-9A-HJKMNP-Z]{3})@(\d{1,12})$")

INPUT_SCHEMA = {
    "type": "object",
    "properties": {
        "room": {"type": "string", "description": "One room's code (like K7Q-29M); every room of mine when left out."},
        "thread": {"type": "string", "description": "Only this thread (the id of its first message)."},
        "mentions_only": {"type": "boolean", "description": "Only messages that @ this Bot."},
        "bot": {"type": "string", "description": "Only for a subscription the owner configures for a Bot "
                                                 "(its member slug); a Bot's own session never needs it."},
    },
    "additionalProperties": False,
}


def listing() -> dict:
    return {"events": [{
        "name": NAME,
        "description": "A new message in a Team Mode room you are in, from a person or a Bot.",
        "delivery": ["poll"],
        "inputSchema": INPUT_SCHEMA,
        "payloadSchema": {"type": "object"},
    }]}


def parse_cursor(cursor: object) -> dict[str, int] | None:
    if cursor in (None, ""):
        return None
    out = {}
    for part in str(cursor).split(","):
        m = _PAIR.match(part.strip())
        if m:
            out[m.group(1)] = int(m.group(2))
    return out


def _cursor(marks: dict[str, int]) -> str:
    return ",".join(f"{c}@{s}" for c, s in sorted(marks.items())) or "start"


def poll(root: Path, bot: str, arguments: dict | None, cursor: object, now: float | None = None) -> dict:
    args = arguments if isinstance(arguments, dict) else {}
    now = time.time() if now is None else now
    note_polled(root, bot)
    marks = parse_cursor(cursor)
    later = {"events": [], "cursor": cursor if isinstance(cursor, str) else None, "hasMore": False,
             "nextPollMs": RETRY_MS}
    got = collect(root, bot, args, marks)
    if got is None:
        return later  # a room cannot be read now: wake nobody, try again later
    out, marks, more = got
    if out and not limits.charge_wake(root, bot, now, rooms=sorted({e["data"]["room"] for e in out})):
        return later  # the wake could not be paid for (budget, stop): nothing goes out, the cursor stays
    if out:
        record_delivered(root, bot, marks, "events", out)
    return {"events": out, "cursor": _cursor(marks), "hasMore": more, "nextPollMs": 3000}


# --------------------------------------------------------------------------- the wake fallback
#
# A Bot whose harness subscribes to room.message polls :func:`poll`; that marks it live
# (``note_polled``). A Bot that never polls (a Kiro Agent chat has no subscription today:
# CORE-ISSUE-KAS-EVENTS) is woken by the gateway with the app's ``wake`` scope instead
# (``POST /api/members/{slug}/wake``, ``hooks.on_startup`` -> :func:`wake_due`), with a ref
# ``<room>:<message_id>``; the Bot reads the same facts back with ``team_room_wake``.
# Both paths take their events from :func:`collect` (the same checks) and write what they
# handed out to ``wakes.jsonl`` (:func:`record_delivered`), and each skips what either one
# delivered, so a message wakes a Bot once.

WAKES = "wakes.jsonl"
LIVE_SECS = 60
WAKES_PER_WINDOW, WINDOW_SECS = 20, 300  # the host's own limit for one app and one Bot


def _polled_mark(root: Path, bot: str) -> Path:
    return Path(root).parent / "events-polled" / bot


def note_polled(root: Path, bot: str) -> None:
    p = _polled_mark(root, bot)
    try:
        p.parent.mkdir(parents=True, exist_ok=True)
        p.touch()
    except OSError:
        pass


def events_live(root: Path, bot: str, now: float | None = None) -> bool:
    """The Bot's own subscription polled within :data:`LIVE_SECS`."""
    try:
        return (time.time() if now is None else now) - _polled_mark(root, bot).stat().st_mtime < LIVE_SECS
    except OSError:
        return False


def _wake_rows(root: Path, bot: str) -> list[dict]:
    if not (Path(root) / WAKES).exists():
        return []
    rows = ledger.read(root, WAKES)
    undone = {r["data"].get("ref") for r in rows if r["type"] == "wake/undone" and r["data"].get("bot") == bot}
    return [r for r in rows if r["type"] == "wake/delivered" and r["data"].get("bot") == bot
            and not (r["data"].get("via") == "wake" and r["data"].get("ref") in undone)]


def delivered_marks(root: Path, bot: str) -> dict[str, int]:
    """Per room, the last log seq either path handed this Bot (or passed over)."""
    out: dict[str, int] = {}
    for r in _wake_rows(root, bot):
        for code, seq in (r["data"].get("marks") or {}).items():
            out[code] = max(out.get(code, 0), int(seq))
    return out


def record_delivered(root: Path, bot: str, marks: dict[str, int], via: str, out: list[dict],
                     ref: str = "") -> None:
    ledger.append(root, WAKES, "wake/delivered", "app",
                  {"bot": bot, "via": via, "marks": marks, "ref": ref,
                   "items": [{k: v for k, v in e["data"].items() if k != "next"} for e in out]})


def wake_ref(e: dict) -> str:
    """``<room>:<message_id>`` of the newest event, within the host's ref alphabet and size."""
    ref = f"{e['data']['room']}:{e['data']['message_id']}"
    return ref if len(ref) <= 64 and re.match(r"^[A-Za-z0-9_.:-]+$", ref) else \
        f"{e['data']['room']}:h-{__import__('hashlib').sha256(ref.encode()).hexdigest()[:40]}"


def wake_due(root: Path, now: float | None = None) -> list[dict]:
    """The wakes to send now: ``[{bot, ref}]``, each already recorded as delivered and
    charged. A Bot that polls its own subscription gets none; one woken
    :data:`WAKES_PER_WINDOW` times in :data:`WINDOW_SECS` waits, and everything new is
    handed over together with its next wake (nothing is dropped)."""
    now = time.time() if now is None else now
    bots = sorted({b for g in croom.rooms(root).values() for b in g["bots"]})
    todo = []
    for bot in bots:
        if events_live(root, bot, now):
            continue
        rows = _wake_rows(root, bot)
        recent = [r for r in rows if r["data"].get("via") == "wake" and now - r["ts"] < WINDOW_SECS]
        if len(recent) >= WAKES_PER_WINDOW:
            continue  # held: the next wake carries these too
        start = delivered_marks(root, bot)
        if not rows:  # first look: from now on, as a fresh subscription would
            got = collect(root, bot, {}, None)
            if got is not None:
                record_delivered(root, bot, got[1], "start", [])
            continue
        got = collect(root, bot, {}, start)
        if got is None:
            continue  # a room cannot be read: nobody is woken
        out, marks, _more = got
        if not out:
            if marks != start:
                record_delivered(root, bot, marks, "skip", [])  # passed over (stopped, own words)
            continue
        if not limits.charge_wake(root, bot, now, rooms=sorted({e["data"]["room"] for e in out})):
            continue
        ref = wake_ref(out[-1])
        record_delivered(root, bot, marks, "wake", out, ref)
        todo.append({"bot": bot, "ref": ref})
    return todo


def wake_failed(root: Path, bot: str, ref: str) -> None:
    """The host refused the wake: its events go out again with the next one."""
    ledger.append(root, WAKES, "wake/undone", "app", {"bot": bot, "ref": ref})


def wake_read(root: Path, bot: str, ref: str) -> dict:
    """What ``team_room_wake`` answers: the facts every wake up to *ref* handed this Bot
    (``[]`` for a ref that is not this Bot's)."""
    hit = next((r for r in _wake_rows(root, bot) if r["data"].get("via") == "wake" and r["data"].get("ref") == ref),
               None)
    return {"messages": list(hit["data"].get("items") or []) if hit else []}


def collect(root: Path, bot: str, args: dict, marks: dict[str, int] | None
            ) -> tuple[list[dict], dict[str, int], bool] | None:
    """The events for *bot* after *marks* (``None`` = from now on), through every check;
    the new marks; whether more wait. ``None`` when a room cannot be read."""
    fresh = marks is None
    marks = dict(marks or {})
    only = args.get("room")
    mine = [g for c, g in croom.rooms(root).items() if bot in g["bots"] and (not only or c == only)]
    stopped = limits.stopped(root)
    done = delivered_marks(root, bot)
    out, more = [], False
    from . import kfstream, transport_slack
    # the gateway's streams (Kiro Files) and poller (Slack) keep each room's log fresh
    streamed = {"kiro-files": kfstream.alive(Path(root).parent), "slack": transport_slack.alive(Path(root).parent)}
    for g in mine:
        if not streamed.get(g.get("transport") or "kiro-files"):
            try:
                croom.sync(root, g["code"])
            except croom.RoomError:
                return None
        code = g["code"]
        tail = ledger.tail_seq(root, rstore.log_file(code))
        if fresh or code not in marks:
            marks[code] = tail
            continue
        d = rstore.derived(root, code)
        me = g["host_alias"] if g["host"] else g["friend"]
        my_id = f"{me}/{bot}"
        spent = limits.room_budget(root, code)["spent"]
        for r in ledger.read(root, rstore.log_file(code), since_seq=marks[code]):
            if len(out) >= PAGE:
                more = True
                break
            marks[code] = r["seq"]
            m = r["data"]
            if r["seq"] <= done.get(code, 0):
                continue  # the other path already handed it out
            if r["type"] != "msg/seen" or m.get("type") or m["by"] == my_id:
                continue
            if stopped or spent or d.stopped_by:
                continue
            root_id = m.get("parent") or m["id"]
            if args.get("thread") and root_id != args["thread"]:
                continue
            at_me = my_id in (m.get("mentions") or [])
            if args.get("mentions_only") and not at_me:
                continue
            speaker = "person" if m["kind"] == "person" else ("own_crew_bot" if m["owner"] == me else "other_crew_bot")
            out.append({
                "eventId": f"{code}:{m['id']}", "name": NAME,
                "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(m["ts"] / 1000)),
                # facts only: whether to answer, and where, is the Bot's own call
                "data": {"room": code, "message_id": m["id"], "thread": m.get("parent") or None,
                         "from": m["by"], "speaker": speaker, "mentions_me": at_me, "text": m["text"][:TEXT_MAX],
                         "next": NEXT},
            })
        if more:
            break
    return out, marks, more
