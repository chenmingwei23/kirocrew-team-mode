"""How a room message reaches a Bot: the checks, then one route.

Every wake goes through :func:`hand_over`, in this order:

1. the checks (all here, none inside a route): the room could be read (``croom_events.collect``
   answers ``None`` otherwise, and nobody is woken); the app is not stopped, the room has
   budget left and no person stopped it (:func:`room_closed`); the message is a message and
   not this Bot's own (:func:`admit`). A person of my own crew already counts only when this
   gateway posted it (``croom.message``, before the log), so an impersonated person arrives
   here as a Bot.
2. de-duplication on ``eventId`` (``envelope.py``): an envelope already handed to this Bot,
   by any route, is dropped, so a message that arrives twice (a retry, two paths) wakes once.
3. the charge (``limits.charge_wake``): budget and stop again, under the ledger lock. Not
   paid for: nothing goes out and nothing is recorded.
4. ``route.deliver(bot, envelopes)``, then the delivery is recorded in ``wakes.jsonl``.

Routes (``deliver(bot, envelopes)``; a list, because one wake carries everything new):

- :class:`McpEvents`: the ``room.message`` events a Bot's own subscription polls
  (``events/poll`` on the Team Mode server).
- :class:`WakeFallback`: a Bot whose harness does not poll is woken through the host's
  ``POST /api/members/{slug}/wake`` with a ref; ``deliver`` names the ref, the gateway loop
  (``hooks._room_wakes``) sends it, and a refusal is undone (:func:`wake_failed`).
- :class:`EventService`: Kiro Crew's Event service (core #59689). Empty until that service
  is live: no sender is set, :meth:`EventService.live` is false and :func:`pick` never
  chooses it. Switching over is filling in :attr:`EventService.sender` (EVENT-READY.md).
"""

from __future__ import annotations

import hashlib
import re
import time
from pathlib import Path
from typing import Any, Callable

from . import ledger, limits

NAME = "room.message"
#: The one line an event says about the tool, and nothing about whether or where to answer.
NEXT = ("team_room_send: to post in a thread, pass thread (this thread's id, or a main-room "
        "message_id to start its thread); to post in the main room, leave thread out.")
WAKES = "wakes.jsonl"
LIVE_SECS = 60


# --------------------------------------------------------------------------- the checks


def room_closed(root: Path, code: str, d: Any, app_stopped: bool) -> bool:
    """Nobody is woken for this room: the app is stopped, its budget is spent, or a person
    stopped it (``d`` is the room's ``rstore.Derived``)."""
    return bool(app_stopped or limits.room_budget(root, code)["spent"] or d.stopped_by)


def admit(m: dict, my_id: str) -> bool:
    """A log message that may wake *my_id*: not a stop / resume line, not its own words."""
    return not m.get("type") and m["by"] != my_id


# --------------------------------------------------------------------------- the routes


class McpEvents:
    name = "events"

    def deliver(self, bot: str, envelopes: list[dict]) -> list[dict]:
        return [{"eventId": e["eventId"], "name": NAME,
                 "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(e["ts"] / 1000)),
                 "data": {**e, "next": NEXT}} for e in envelopes]


class WakeFallback:
    name = "wake"

    @staticmethod
    def ref(e: dict) -> str:
        """``<room>:<message_id>`` (the eventId), within the host's ref alphabet and size."""
        ref = f"{e['room']}:{e['message_id']}"
        return ref if len(ref) <= 64 and re.match(r"^[A-Za-z0-9_.:-]+$", ref) else \
            f"{e['room']}:h-{hashlib.sha256(ref.encode()).hexdigest()[:40]}"

    def deliver(self, bot: str, envelopes: list[dict]) -> dict:
        return {"bot": bot, "ref": self.ref(envelopes[-1])}


class NotLive(RuntimeError):
    pass


class EventService:
    """Kiro Crew's Event service: each envelope as one event to the Bot's address
    (Inbox ``send(address, event)``; at-least-once, the receiver de-duplicates on ``id``).
    shortcut: the service and its Bot handler are not on core main yet; set :attr:`sender`
    when they are (EVENT-READY.md)."""

    name = "event_service"
    sender: Callable[[str, dict], Any] | None = None

    @staticmethod
    def address(bot: str) -> str:
        return f"bot:{bot}"

    @staticmethod
    def event(e: dict) -> dict:
        return {"id": e["eventId"], "type": NAME, "source": "team-mode", "data": e}

    def live(self) -> bool:
        return self.sender is not None

    def deliver(self, bot: str, envelopes: list[dict]) -> list[Any]:
        if self.sender is None:
            raise NotLive("Kiro Crew's Event service is not live yet")
        return [self.sender(self.address(bot), self.event(e)) for e in envelopes]


MCP_EVENTS, WAKE, EVENT_SERVICE = McpEvents(), WakeFallback(), EventService()


def _polled_mark(root: Path, bot: str) -> Path:
    return Path(root) / "events-polled" / bot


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


def pick(root: Path, bot: str, now: float | None = None) -> Any:
    """The route the app pushes through for *bot*, or ``None`` when the Bot's own
    subscription polls (it then gets :data:`MCP_EVENTS` from ``events/poll``)."""
    if EVENT_SERVICE.live():
        return EVENT_SERVICE
    if events_live(root, bot, now):
        return None
    return WAKE


# --------------------------------------------------------------------------- what went out


def _wake_rows(root: Path, bot: str) -> list[dict]:
    if not (Path(root) / WAKES).exists():
        return []
    rows = ledger.read(root, WAKES)
    undone = {r["data"].get("ref") for r in rows if r["type"] == "wake/undone" and r["data"].get("bot") == bot}
    return [r for r in rows if r["type"] == "wake/delivered" and r["data"].get("bot") == bot
            and not (r["data"].get("via") == "wake" and r["data"].get("ref") in undone)]


def delivered_marks(root: Path, bot: str) -> dict[str, int]:
    """Per room, the last log seq any route handed this Bot (or passed over)."""
    out: dict[str, int] = {}
    for r in _wake_rows(root, bot):
        for code, seq in (r["data"].get("marks") or {}).items():
            out[code] = max(out.get(code, 0), int(seq))
    return out


def delivered_ids(root: Path, bot: str) -> set[str]:
    """Every eventId any route handed this Bot (a refused wake's are not counted)."""
    return {i.get("eventId") or f"{i.get('room')}:{i.get('message_id')}"
            for r in _wake_rows(root, bot) for i in r["data"].get("items") or []}


def record(root: Path, bot: str, marks: dict[str, int], via: str, envelopes: list[dict], ref: str = "") -> None:
    ledger.append(root, WAKES, "wake/delivered", "app",
                  {"bot": bot, "via": via, "marks": marks, "ref": ref, "items": envelopes})


def wake_failed(root: Path, bot: str, ref: str) -> None:
    """The host refused the wake: its events go out again with the next one."""
    ledger.append(root, WAKES, "wake/undone", "app", {"bot": bot, "ref": ref})


def hand_over(root: Path, bot: str, envelopes: list[dict], marks: dict[str, int], route: Any,
              now: float) -> tuple[list[dict], Any] | None:
    """Steps 2-4 above (the checks of step 1 ran in ``croom_events.collect``): the envelopes
    that went out and what *route* answered; ``([], None)`` when every one was a duplicate;
    ``None`` when the wake could not be paid for (nothing recorded, the cursor stays)."""
    seen = delivered_ids(root, bot)
    fresh = []
    for e in envelopes:
        if e["eventId"] not in seen:
            seen.add(e["eventId"])
            fresh.append(e)
    if not fresh:
        return [], None
    if not limits.charge_wake(root, bot, now, rooms=sorted({e["room"] for e in fresh})):
        return None
    out = route.deliver(bot, fresh)
    record(root, bot, marks, route.name, fresh, out["ref"] if route is WAKE else "")
    return fresh, out
