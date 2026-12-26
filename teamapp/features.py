"""What the first version turns on.

The first version shows six things: make a room, invite a person, pick your Bots,
talk with @, give work and get results, take someone out. Two helpers run behind
them: each Bot's secretary (sorts its unread and may hold back a wake that is not
worth it) and the room's bar raiser (steps in when a room looks stuck). Meetings,
decisions, threads and DMs, standing approvals, limit settings and the Slack pipe
stay in the code but are switched off. The safety checks (screening another owner's
words, tamper alarms on the room document, floor rules before house rules, and
"whose Bot, whose wake") are not features: they always run.

``TEAM_MODE_FULL=1`` in the gateway's environment turns everything back on (the
old page, the meeting tools, and the bar raiser's full set of actions).
"""

from __future__ import annotations

import os

#: Lead tools the first version does not offer (meetings, their to-dos, tree relay).
HIDDEN_TOOL_PREFIXES = ("team_meeting_",)
HIDDEN_TOOLS = frozenset({"team_todo_list", "team_todo_close", "team_relay_note"})


def full() -> bool:
    return os.environ.get("TEAM_MODE_FULL") == "1"


def helpers() -> bool:
    """The secretary, the bar raiser, batched wakes and house rules. Off in the room-code
    version (2026-12-26): every new message from someone else goes to each Bot in the room,
    and the Bot's prompt decides whether to answer. The round cap, the budgets and Stop all
    still apply. ``TEAM_MODE_HELPERS=1`` (or full) turns them back on."""
    return full() or os.environ.get("TEAM_MODE_HELPERS") == "1"


def wake_filter(room: str) -> bool:
    """A room's "check before waking" switch: a decision model asks whether a message is
    worth a Bot's turn. Not built yet; always off (the page shows it as coming soon)."""
    return False


def legacy() -> bool:
    """The old rooms (this app's JSONL ledger, the wake loop, the signed pipe): kept as a
    fallback, off unless ``TEAM_MODE_LEGACY=1``."""
    return full() or os.environ.get("TEAM_MODE_LEGACY") == "1"


#: What a Bot sees in this version: rooms on Kiro Files comments (croom.py).
ROOM_TOOLS = frozenset({"team_room_new", "team_room_join", "team_room_list", "team_room_read", "team_room_send",
                        "team_room_wake"})


def tool_on(name: str) -> bool:
    if not legacy():
        return name in ROOM_TOOLS
    return full() or not (name.startswith(HIDDEN_TOOL_PREFIXES) or name in HIDDEN_TOOLS)
