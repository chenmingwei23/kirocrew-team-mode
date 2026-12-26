"""The main path for new messages: one local ``kiro-files mcp`` process per crew, one
``files.comment.changed`` stream per room document (KIROFILES-PROBE.md: works on prod
through the local stdio server, no session cap, p50 0.66 s, heartbeat every 15 s).

Runs in the gateway (``hooks.on_startup``). A stream event says only that a room changed;
the room is then read with ``croom.sync`` (the comment list), because an event's
``data.text`` is cut near 1500 characters and sits in an untrusted fence. ``sync`` appends
each new comment to the room's local log once, by comment id, so a repeat, an echo of our
own post, or a replay after a reconnect costs nothing; an event whose comments are all in
the log already is not read at all (``source.seen``). This is the Kiro Files source of
``source.py``.

Liveness: no frame for :data:`DEAD_SECS` (three heartbeats) restarts the process and opens
every stream again with its last cursor; ``truncated: true`` on an ``active`` frame (a cursor
the server no longer knows) appends a ``msg/gap`` record to that room's log, then a full read
fills what is missing. Every :data:`BACKSTOP_SECS` each room is read once anyway. While the
streams are healthy this process writes ``kfstream.alive``; the Bots' ``events/poll``
(``croom_events``) then skips its own comment-list read.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import time
from pathlib import Path
from typing import Any

from . import croom, kf, ledger, rstore, source

log = logging.getLogger("kirocrew.app.team-mode")

EVENT = "files.comment.changed"
DEAD_SECS = 45.0
BACKSTOP_SECS = 60.0
RESCAN_SECS = 10.0
ALIVE = "kfstream.alive"


def alive(data_dir: Path, max_age: float = DEAD_SECS) -> bool:
    try:
        return time.time() - (Path(data_dir) / ALIVE).stat().st_mtime < max_age
    except OSError:
        return False


class Streams:
    def __init__(self, root: Path, data_dir: Path):
        self.root, self.data_dir = Path(root), Path(data_dir)
        self.proc: asyncio.subprocess.Process | None = None
        self.next_id = 0
        self.subs: dict[int, str] = {}        # request id -> room code
        self.cursors: dict[str, str] = {}     # room code -> last cursor
        self.last_frame = 0.0
        self.last_read: dict[str, float] = {}
        self._cursor_file = self.data_dir / "kfstream-cursors.json"
        try:
            self.cursors = json.loads(self._cursor_file.read_text())
        except (OSError, ValueError):
            self.cursors = {}

    # -- process ------------------------------------------------------------------

    async def _send(self, msg: dict) -> None:
        assert self.proc and self.proc.stdin
        self.proc.stdin.write((json.dumps(msg) + "\n").encode())
        await self.proc.stdin.drain()

    async def _request(self, method: str, params: dict) -> int:
        self.next_id += 1
        await self._send({"jsonrpc": "2.0", "id": self.next_id, "method": method, "params": params})
        return self.next_id

    async def start(self) -> None:
        cli = kf.find_cli()
        if cli is None:
            raise RuntimeError("kiro-files is not installed")
        self.proc = await asyncio.create_subprocess_exec(
            cli, "mcp", stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL, limit=8 * 1024 * 1024)
        self.subs.clear()
        await self._request("initialize", {"protocolVersion": "2025-06-18",
                                           "capabilities": {"extensions": {croom_events_ext(): {}}},
                                           "clientInfo": {"name": "team-mode", "version": "0.3"}})
        await self._send({"jsonrpc": "2.0", "method": "notifications/initialized"})
        self.last_frame = time.monotonic()

    async def stop(self) -> None:
        p, self.proc = self.proc, None
        if p and p.returncode is None:
            p.terminate()
            try:
                await asyncio.wait_for(p.wait(), 5)
            except asyncio.TimeoutError:
                p.kill()

    async def subscribe_new(self) -> None:
        open_codes = set(self.subs.values())
        for code, g in croom.rooms(self.root).items():
            if code in open_codes or (g.get("transport") or "kiro-files") != "kiro-files":
                continue
            params: dict[str, Any] = {"name": EVENT, "arguments": {"artifactId": g["doc"]}}
            if self.cursors.get(code):
                params["cursor"] = self.cursors[code]
            rid = await self._request("events/stream", params)
            self.subs[rid] = code
            await self._read(code)  # whatever came while no stream was open

    # -- frames -------------------------------------------------------------------

    async def _read(self, code: str) -> None:
        self.last_read[code] = time.monotonic()
        try:
            await asyncio.to_thread(croom.sync, self.root, code, 0.0)
        except croom.RoomError as exc:
            log.info("team-mode: reading room %s: %s", code, exc.code)

    def _code_of(self, params: dict) -> str | None:
        meta = params.get("_meta") or {}
        sid = meta.get("io.modelcontextprotocol/subscriptionId")
        if isinstance(sid, (int, str)) and str(sid).isdigit() and int(sid) in self.subs:
            return self.subs[int(sid)]
        doc = (params.get("data") or {}).get("artifactId")
        for code, g in croom.rooms(self.root).items():
            if g["doc"] == doc:
                return code
        return None

    async def handle(self, msg: dict) -> None:
        self.last_frame = time.monotonic()
        method, params = msg.get("method"), msg.get("params") or {}
        if method == "notifications/events/active":
            code = self._code_of(params)
            if code:
                if params.get("truncated"):
                    await asyncio.to_thread(ledger.append, self.root, rstore.log_file(code), "msg/gap", "app",
                                            {"why": "cursor_unknown", "at": time.time()})
                    await self._read(code)
                self._keep_cursor(code, params.get("cursor"))
        elif method == "notifications/events/event":
            code = self._code_of(params)
            if code:
                self._keep_cursor(code, params.get("cursor"))
                ids = [e.get("commentId") for e in (params.get("data") or {}).get("events") or []
                       if isinstance(e, dict)]
                if not await asyncio.to_thread(source.seen, self.root, code, ids):
                    await self._read(code)  # else: every comment it names is in the log (my own post's echo)
        elif "id" in msg and "error" in msg and msg["id"] in self.subs:
            code = self.subs.pop(msg["id"])
            log.warning("team-mode: stream for room %s refused: %s", code, str(msg["error"])[:200])

    def _keep_cursor(self, code: str, cursor: object) -> None:
        if isinstance(cursor, str) and cursor and self.cursors.get(code) != cursor:
            self.cursors[code] = cursor
            tmp = self._cursor_file.with_suffix(".tmp")
            tmp.write_text(json.dumps(self.cursors))
            os.replace(tmp, self._cursor_file)

    # -- loop ---------------------------------------------------------------------

    async def run(self, stop: asyncio.Event) -> None:
        backoff = 5.0
        while not stop.is_set():
            try:
                await self.start()
                await self.subscribe_new()
                backoff = 5.0
                await self._pump(stop)
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001 - restarted below; the Bots' own poll reads meanwhile
                log.warning("team-mode: Kiro Files stream failed; restarting", exc_info=True)
            finally:
                await self.stop()
            if not stop.is_set():
                await asyncio.sleep(backoff)
                backoff = min(backoff * 2, 300.0)

    async def _pump(self, stop: asyncio.Event) -> None:
        assert self.proc and self.proc.stdout
        next_scan = time.monotonic() + RESCAN_SECS
        while not stop.is_set():
            try:
                line = await asyncio.wait_for(self.proc.stdout.readline(), 5)
            except asyncio.TimeoutError:
                line = None
            if line == b"":
                raise RuntimeError("kiro-files mcp exited")
            if line:
                try:
                    msg = json.loads(line)
                except ValueError:
                    msg = None
                if isinstance(msg, dict):
                    await self.handle(msg)
            now = time.monotonic()
            if now - self.last_frame > DEAD_SECS:
                raise RuntimeError("no frame from kiro-files mcp in 45 s")
            (self.data_dir / ALIVE).touch()
            if now >= next_scan:
                next_scan = now + RESCAN_SECS
                await self.subscribe_new()
                for code in list(set(self.subs.values())):
                    if now - self.last_read.get(code, 0) > BACKSTOP_SECS:
                        await self._read(code)


def croom_events_ext() -> str:
    from . import croom_events
    return croom_events.EXTENSION
