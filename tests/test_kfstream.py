"""The Kiro Files stream subscriber (kfstream.py): frames route to the room, a truncated
cursor leaves a gap record, the cursor is kept for the next reconnect."""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

from teamapp import croom, kfstream, ledger, rstore  # noqa: E402

from test_croom import world  # noqa: E402,F401


def test_frames(world, monkeypatch):  # noqa: F811
    world["as"]("alice")
    a = world["a"]
    code = croom.new(a, "bob", bot="sage")["code"]
    doc = croom.get(a, code)["doc"]
    s = kfstream.Streams(a, a.parent)
    s.subs[7] = code
    read = []
    monkeypatch.setattr(croom, "sync", lambda root, c, max_age=1.5: read.append(c))

    async def go():
        await s.handle({"method": "notifications/events/active",
                        "params": {"cursor": "c1.aa", "truncated": True, "_meta": {"io.modelcontextprotocol/subscriptionId": 7}}})
        await s.handle({"method": "notifications/events/event",
                        "params": {"cursor": "c1.bb", "data": {"artifactId": doc, "events": [{"kind": "comment"}]}}})
    asyncio.run(go())
    rows = ledger.read(a, rstore.log_file(code))
    assert [r["type"] for r in rows] == ["msg/gap"]
    assert read == [code, code] and s.cursors[code] == "c1.bb"
    assert kfstream.Streams(a, a.parent).cursors[code] == "c1.bb"  # kept on disk for a restart
