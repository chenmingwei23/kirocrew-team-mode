"""Slack Socket Mode as a doorbell for Slack rooms (``transport_slack``).

With an app-level token (``xapp-``, scope ``connections:write``, Socket Mode on, event
``message.groups`` subscribed) Slack pushes each new channel message over a WebSocket. Here a
push only rings the bell: it names the channel, and the ``Poller`` reads that room at once
through the one read path (``croom.sync`` -> ``Slack.list`` -> the local log). The body is
never taken from the push, so the cursor, the author checks and the log stay one code path.
Nothing here wakes a Bot: Bots are woken only by ``room.message`` MCP Events
(``croom_events``), from the log. Without an ``xapp-`` token the Poller reads
``conversations.history`` on its timer, as before.

The app token is the owner's, kept like the bot token: a 0600 file in the app's data dir.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Callable

log = logging.getLogger("kirocrew.app.team-mode")

APP_TOKEN_FILE = "slack-app-token"
ALIVE = "slack-socket.alive"
TIMEOUT = 15


def app_token_path(data_dir: Path) -> Path:
    return Path(data_dir) / APP_TOKEN_FILE


def save_app_token(data_dir: Path, token: str) -> None:
    if not isinstance(token, str) or not token.startswith("xapp-") or len(token) > 256 or any(
            c.isspace() for c in token):
        raise ValueError("bad_app_token")
    path = app_token_path(data_dir)
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    tmp = path.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(token)
    os.replace(tmp, path)


def ready(data_dir: Path) -> bool:
    return app_token_path(data_dir).exists()


def alive(data_dir: Path, max_age: float = 90.0) -> bool:
    """The socket was connected within *max_age* seconds."""
    try:
        return time.time() - (Path(data_dir) / ALIVE).stat().st_mtime < max_age
    except OSError:
        return False


def _ws_ok(url: str, api_base: str) -> bool:
    # the socket goes only to Slack, or to the local fake server a test runs
    return (url.startswith("wss://") and ".slack.com/" in url) or (
        api_base.startswith("http://127.0.0.1:") and url.startswith("ws://127.0.0.1:"))


def open_url(data_dir: Path) -> str:
    """``apps.connections.open``: the WebSocket URL for one connection."""
    from . import transport_slack
    base = transport_slack.settings(data_dir)["api_base"]
    token = app_token_path(data_dir).read_text().strip()
    req = urllib.request.Request(base + "apps.connections.open", data=b"", method="POST",
                                 headers={"Authorization": f"Bearer {token}",
                                          "Content-Type": "application/x-www-form-urlencoded"})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
            body = json.loads(resp.read().decode() or "{}")
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        raise RuntimeError(f"apps.connections.open: {exc}") from exc
    url = str(body.get("url") or "") if isinstance(body, dict) and body.get("ok") else ""
    if not url or not _ws_ok(url, base):
        raise RuntimeError(f"apps.connections.open: {body.get('error') if isinstance(body, dict) else 'bad answer'}")
    return url


def channel_of(envelope: dict) -> str:
    """The channel a pushed ``message`` event is in, or ""."""
    if envelope.get("type") != "events_api":
        return ""
    ev = ((envelope.get("payload") or {}).get("event") or {})
    return str(ev.get("channel") or "") if ev.get("type") == "message" else ""


async def run(data_dir: Path, stop: asyncio.Event, ring: Callable[[str], None]) -> None:
    """Keep one Socket Mode connection; ack every envelope; ``ring(channel)`` for each
    message event. Reconnects on ``disconnect`` or any error, backing off to a minute."""
    import aiohttp
    back = 1.0
    while not stop.is_set():
        try:
            url = await asyncio.to_thread(open_url, data_dir)
            async with aiohttp.ClientSession() as s, s.ws_connect(url, heartbeat=30) as ws:
                back = 1.0
                while not stop.is_set():
                    try:
                        msg = await ws.receive(timeout=30)
                    except asyncio.TimeoutError:
                        (Path(data_dir) / ALIVE).touch()
                        continue
                    if msg.type != aiohttp.WSMsgType.TEXT:
                        break
                    (Path(data_dir) / ALIVE).touch()
                    try:
                        env = json.loads(msg.data)
                    except ValueError:
                        continue
                    if not isinstance(env, dict):
                        continue
                    if env.get("envelope_id"):
                        await ws.send_json({"envelope_id": env["envelope_id"]})
                    if env.get("type") == "disconnect":
                        break
                    ch = channel_of(env)
                    if ch:
                        ring(ch)
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001 - the timer read still runs; try again later
            log.info("team-mode: Slack Socket Mode: %s", exc)
        try:
            await asyncio.wait_for(stop.wait(), back)
        except asyncio.TimeoutError:
            pass
        back = min(60.0, back * 2)
