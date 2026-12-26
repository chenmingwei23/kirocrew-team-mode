"""``room.message`` MCP Events for remote rooms (``croom.py``), on either transport.

Three layers, each one file, so that moving to Kiro Crew's Event service changes one adapter
(EVENT-READY.md):

- where new messages come from: ``source.py`` (the Kiro Files stream ``kfstream``, the Slack
  ``transport_slack.Poller``, later the Event service). A source only appends to the room's
  local log (``rstore``); none of them wakes a Bot itself.
- what a message is to a Bot: ``envelope.py``, the one shape every route carries.
- how it reaches the Bot: ``wake_route.py``, every check first, then one route (this Bot's
  own ``events/poll``, the host's wake, later the Event service).

This file reads the log for one Bot (:func:`collect`, the checks of ``wake_route``) and
serves the two routes the app has today: :func:`poll` (the ``room.message`` MCP Event the
Bot's harness polls: KAS natively, any other harness through Kiro Crew's auto events shim)
and :func:`wake_due` / :func:`wake_read` (the wake fallback).

The room's "check before waking" switch is the seam for a decision model and is not built:
every message that passes goes out, and the Bot's floor rules and room rules
(``team_room_read``) decide whether it answers. There is no round cap: Bots may talk as long
as the budget lasts.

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

from . import croom, envelope, ledger, limits, rstore, source, wake_route
from .wake_route import (LIVE_SECS, NAME, NEXT, WAKES, delivered_marks, events_live,  # noqa: F401
                         note_polled, wake_failed)

EXTENSION = "io.modelcontextprotocol/events"
PAGE = 20
#: How soon to ask again when the room could not be read or the wake not paid for.
RETRY_MS = 15000
TEXT_MAX = envelope.TEXT_MAX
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
    envs, marks, more = got
    events: list[dict] = []
    if envs:
        sent = wake_route.hand_over(root, bot, envs, marks, wake_route.MCP_EVENTS, now)
        if sent is None:
            return later  # the wake could not be paid for (budget, stop): nothing goes out, the cursor stays
        events = sent[1] or []
    return {"events": events, "cursor": _cursor(marks), "hasMore": more, "nextPollMs": 3000}


# --------------------------------------------------------------------------- the wake fallback
#
# A Bot whose harness subscribes to room.message polls :func:`poll`; that marks it live
# (``note_polled``). A Bot that never polls (a Kiro Agent chat has no subscription today:
# CORE-ISSUE-KAS-EVENTS) is woken by the gateway with the app's ``wake`` scope instead
# (``POST /api/members/{slug}/wake``, ``hooks.on_startup`` -> :func:`wake_due`), with a ref
# ``<room>:<message_id>``; the Bot reads the same envelopes back with ``team_room_wake``.
# Both routes take their envelopes from :func:`collect` and go through
# ``wake_route.hand_over``, which skips what either one delivered, so a message wakes a Bot once.

WAKES_PER_WINDOW, WINDOW_SECS = 20, 300  # the host's own limit for one app and one Bot
wake_ref = wake_route.WakeFallback.ref


def wake_due(root: Path, now: float | None = None) -> list[dict]:
    """The wakes to send now: ``[{bot, ref}]``, each already recorded as delivered and
    charged (``wake_route.pick``: once the Event service is live, its events are handed to
    it here instead and nothing is returned). A Bot that polls its own subscription gets none; one woken
    :data:`WAKES_PER_WINDOW` times in :data:`WINDOW_SECS` waits, and everything new is
    handed over together with its next wake (nothing is dropped)."""
    now = time.time() if now is None else now
    bots = sorted({b for g in croom.rooms(root).values() for b in g["bots"]})
    todo = []
    for bot in bots:
        route = wake_route.pick(root, bot, now)
        if route is None:
            continue  # its own subscription polls
        rows = wake_route._wake_rows(root, bot)
        recent = [r for r in rows if r["data"].get("via") == "wake" and now - r["ts"] < WINDOW_SECS]
        if len(recent) >= WAKES_PER_WINDOW:
            continue  # held: the next wake carries these too
        start = delivered_marks(root, bot)
        if not rows:  # first look: from now on, as a fresh subscription would
            got = collect(root, bot, {}, None)
            if got is not None:
                wake_route.record(root, bot, got[1], "start", [])
            continue
        got = collect(root, bot, {}, start)
        if got is None:
            continue  # a room cannot be read: nobody is woken
        envs, marks, _more = got
        sent = wake_route.hand_over(root, bot, envs, marks, route, now) if envs else ([], None)
        if sent is None:
            continue
        if not sent[0]:
            if marks != start:
                wake_route.record(root, bot, marks, "skip", [])  # passed over (stopped, own words, seen)
            continue
        if route is wake_route.WAKE:
            todo.append(sent[1])  # the gateway loop sends it; the Event service already has its events
    return todo


def wake_read(root: Path, bot: str, ref: str) -> dict:
    """What ``team_room_wake`` answers: the envelopes every wake up to *ref* handed this Bot
    (``[]`` for a ref that is not this Bot's)."""
    hit = next((r for r in wake_route._wake_rows(root, bot)
                if r["data"].get("via") == "wake" and r["data"].get("ref") == ref), None)
    return {"messages": list(hit["data"].get("items") or []) if hit else []}


def collect(root: Path, bot: str, args: dict, marks: dict[str, int] | None
            ) -> tuple[list[dict], dict[str, int], bool] | None:
    """The envelopes for *bot* after *marks* (``None`` = from now on), through every check
    of ``wake_route``; the new marks; whether more wait. ``None`` when a room cannot be read."""
    fresh = marks is None
    marks = dict(marks or {})
    only = args.get("room")
    mine = [g for c, g in croom.rooms(root).items() if bot in g["bots"] and (not only or c == only)]
    stopped = limits.stopped(root)
    done = delivered_marks(root, bot)
    out, more = [], False
    for g in mine:
        if not source.fresh(Path(root).parent, g):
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
        closed = wake_route.room_closed(root, code, d, stopped)
        for r in ledger.read(root, rstore.log_file(code), since_seq=marks[code]):
            if len(out) >= PAGE:
                more = True
                break
            marks[code] = r["seq"]
            m = r["data"]
            if r["seq"] <= done.get(code, 0):
                continue  # the other route already handed it out
            if r["type"] != "msg/seen" or closed or not wake_route.admit(m, my_id):
                continue
            root_id = m.get("parent") or m["id"]
            if args.get("thread") and root_id != args["thread"]:
                continue
            e = envelope.build(code, m, me, my_id)
            if args.get("mentions_only") and not e["mentions_me"]:
                continue
            out.append(e)
        if more:
            break
    return out, marks, more
