"""Where new room messages come from: one source per transport, chosen in :data:`ACTIVE`.

A source keeps each room's local log (``rstore``) fresh and does nothing else: it never
wakes a Bot (``wake_route.py`` does, from the log). Every message is appended once, by its
message id (``rstore.append``), so a repeat, a replay or a second source costs nothing.

A source has ``name``, ``runner(root, data_dir)`` (an object with ``async run(stop)`` that the
gateway starts in ``hooks.on_startup``, or ``None``) and ``fresh(data_dir)`` (it is healthy,
so a Bot's ``events/poll`` need not read the room itself).

Today:

- :class:`KiroFilesStream`: the local ``kiro-files mcp`` server's ``files.comment.changed``
  stream, one per room document (``kfstream.py``), with the comment list as the body source
  and the backstop.
- :class:`SlackPoll`: ``conversations.history`` on a timer, rung early by Socket Mode
  (``transport_slack.Poller``, ``slack_socket``).

Later, :class:`EventServiceInbound`: Kiro Crew's Event service sends ``files.comment.changed``
to the app's address and the app hands it to :meth:`EventServiceInbound.handle`. It needs no
loop of its own. Switching Kiro Files rooms to it is one line in :data:`ACTIVE`
(EVENT-READY.md).

:func:`seen` is the de-duplication a source does before it reads a room: when every message
an event names is already in the log (an echo of the app's own post, the same change from
two sources), the room is not read again.
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

from . import transport

log = logging.getLogger("kirocrew.app.team-mode")


def seen(root: Path, code: str, message_ids: list[str]) -> bool:
    """Every one of *message_ids* is already in room *code*'s log (``False`` for none)."""
    from . import rstore
    ids = [i for i in message_ids if isinstance(i, str) and i]
    if not ids:
        return False
    known = rstore.derived(root, code).ids
    return all(i in known for i in ids)


def notify(root: Path, code: str, message_ids: list[str] = ()) -> bool:
    """Room *code* changed (naming *message_ids* when the source knows them): read it into the
    log unless :func:`seen`. Whether it was read. Raises ``croom.RoomError`` when it cannot be."""
    from . import croom
    if seen(root, code, list(message_ids)):
        return False
    croom.sync(root, code, 0.0)
    return True


class KiroFilesStream:
    name = transport.KIRO_FILES

    def runner(self, root: Path, data_dir: Path) -> Any:
        return transport.get(self.name).streams(root, data_dir)

    def fresh(self, data_dir: Path) -> bool:
        from . import kfstream
        return kfstream.alive(data_dir)


class SlackPoll:
    name = transport.SLACK

    def runner(self, root: Path, data_dir: Path) -> Any:
        return transport.get(self.name).streams(root, data_dir)

    def fresh(self, data_dir: Path) -> bool:
        from . import transport_slack
        return transport_slack.alive(data_dir)


class EventServiceInbound:
    """``files.comment.changed`` from Kiro Crew's Event service, sent to the app's address.
    shortcut: the service has no app address (Receiver: App) yet; nothing calls
    :meth:`handle` until it does (EVENT-READY.md)."""

    name = "event_service"
    EVENT = "files.comment.changed"
    live = False

    def runner(self, root: Path, data_dir: Path) -> Any:
        return None  # pushed to the app: no loop

    def fresh(self, data_dir: Path) -> bool:
        return self.live

    def handle(self, root: Path, event: dict) -> str | None:
        """One event from the service: the room it names is read unless every comment it
        names is already in the log. The room's code, or ``None`` for an event that names no
        room of mine (its words are never used: bodies come from the comment list)."""
        from . import croom
        data = event.get("data") if isinstance(event, dict) and event.get("type") == self.EVENT else None
        if not isinstance(data, dict):
            return None
        code = next((c for c, g in croom.rooms(root).items()
                     if g.get("doc") == data.get("artifactId") and (g.get("transport") or transport.KIRO_FILES)
                     == transport.KIRO_FILES), None)
        if code is None:
            return None
        ids = [e.get("commentId") for e in data.get("events") or [] if isinstance(e, dict)]
        notify(root, code, ids)
        return code


KIRO_FILES_STREAM, SLACK_POLL, EVENT_SERVICE = KiroFilesStream(), SlackPoll(), EventServiceInbound()
#: The source of each transport's rooms. To move Kiro Files rooms to the Event service:
#: ``transport.KIRO_FILES: EVENT_SERVICE`` (and set ``EVENT_SERVICE.live``).
ACTIVE: dict[str, Any] = {transport.KIRO_FILES: KIRO_FILES_STREAM, transport.SLACK: SLACK_POLL}


def of(g: dict) -> Any:
    return ACTIVE[g.get("transport") or transport.KIRO_FILES]


def fresh(data_dir: Path, g: dict) -> bool:
    """Room *g*'s source is healthy: the log is fresh without reading the room here."""
    return bool(of(g).fresh(Path(data_dir)))


def runners(root: Path, data_dir: Path) -> list[tuple[str, Any]]:
    """``(name, runner)`` for every source that has a loop to run on this machine."""
    out = []
    for name, src in ACTIVE.items():
        try:
            r = src.runner(root, data_dir)
        except Exception:  # noqa: BLE001 - a transport this machine lacks (no Slack set up)
            r = None
        if r is not None:
            out.append((name, r))
    return out
