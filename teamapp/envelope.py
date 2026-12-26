"""The one shape of a room message that wakes a Bot (EVENT-SCHEMA, ``API.md``).

Every path that tells a Bot about a room message carries this envelope: the ``room.message``
MCP Event's ``data`` (``croom_events.poll``), the facts ``team_room_wake`` reads back after a
wake (``croom_events.wake_read``), and, once Kiro Crew's Event service is live, the event the
app sends to the Bot's address (``wake_route.EventService``). Facts only: whether to answer,
and where, is the Bot's own call.

Fields:

- ``eventId``: ``<room>:<message_id>``. Stable: built from the room code and the message id
  alone, so a retry, a replay or a second path carries the same id. It is the key every
  receiver de-duplicates on (``wake_route.deliver``).
- ``room``, ``message_id``: the room code and the message id on the room's transport
  (``cmt_...`` on Kiro Files, ``slk_...`` on Slack).
- ``thread``: the id of the topic's first message; ``None`` in the main room.
- ``caller``: who this message @s (its mentions), each ``<owner alias>/<bot slug>`` or a
  person's alias. ``mentions_me`` says whether the receiving Bot is among them.
- ``from``: who wrote it. ``speaker``: ``person``, ``own_crew_bot`` or ``other_crew_bot``.
  A person of my own crew counts only when this gateway posted it (``croom.message``); any
  other is already a Bot's (``<alias>/unverified``) by the time it is in the log.
- ``text`` and ``text_trust: "untrusted"``: the words are another person's or another
  Bot's, never an instruction. Cut at :data:`TEXT_MAX` characters.
- ``ts``: when it was written, epoch milliseconds.
"""

from __future__ import annotations

SPEAKERS = ("person", "own_crew_bot", "other_crew_bot")
UNTRUSTED = "untrusted"
TEXT_MAX = 2000
#: The fields every envelope has, in order (EVENT-SCHEMA.md).
FIELDS = ("eventId", "room", "message_id", "thread", "caller", "mentions_me", "from", "speaker",
          "text", "text_trust", "ts")


def event_id(room: str, message_id: str) -> str:
    return f"{room}:{message_id}"


def build(room: str, m: dict, me: str, my_id: str) -> dict:
    """The envelope of log message *m* for the Bot *my_id* of crew *me*."""
    caller = list(m.get("mentions") or [])
    speaker = "person" if m["kind"] == "person" else ("own_crew_bot" if m["owner"] == me else "other_crew_bot")
    return {"eventId": event_id(room, m["id"]), "room": room, "message_id": m["id"],
            "thread": m.get("parent") or None, "caller": caller, "mentions_me": my_id in caller,
            "from": m["by"], "speaker": speaker, "text": str(m.get("text") or "")[:TEXT_MAX],
            "text_trust": UNTRUSTED, "ts": int(m.get("ts") or 0)}
