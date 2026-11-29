"""What the first version turns on.

The first version shows six things: make a room, invite a person, pick your Bots,
talk with @, give work and get results, take someone out. Meetings, the secretary,
the bar raiser, decisions, threads and DMs, standing approvals, limit and budget
settings and the Slack pipe stay in the code but are switched off. The safety
checks (screening another owner's words, tamper alarms on the room document, and
"whose Bot, whose wake") are not features: they always run.

``TEAM_MODE_FULL=1`` in the gateway's environment turns everything back on (the
old page, the meeting tools, the secretary and the bar raiser).
"""

from __future__ import annotations

import os

#: Lead tools the first version does not offer (meetings, their to-dos, tree relay).
HIDDEN_TOOL_PREFIXES = ("team_meeting_",)
HIDDEN_TOOLS = frozenset({"team_todo_list", "team_todo_close", "team_relay_note"})


def full() -> bool:
    return os.environ.get("TEAM_MODE_FULL") == "1"


def tool_on(name: str) -> bool:
    return full() or not (name.startswith(HIDDEN_TOOL_PREFIXES) or name in HIDDEN_TOOLS)
