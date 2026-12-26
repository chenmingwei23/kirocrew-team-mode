"""The three layers that make moving to Kiro Crew's Event service one adapter (EVENT-READY.md):
the envelope (envelope.py), the wake routes behind one set of checks (wake_route.py), and the
message sources (source.py). Over tests/fake_kf.py, like test_croom.py."""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

import pytest  # noqa: E402

from teamapp import croom, croom_events, envelope, kfstream, limits, source, wake_route  # noqa: E402

from test_croom import _wake_room, world  # noqa: E402,F401


@pytest.fixture
def service(monkeypatch):
    """The Event service's Inbox ``send(address, event)``, as if it were live."""
    sent = []
    monkeypatch.setattr(wake_route.EVENT_SERVICE, "sender", lambda address, event: sent.append((address, event)))
    return sent


def _m(**kw):
    return {"id": "cmt_1", "kind": "bot", "owner": "alice", "by": "alice/sage", "text": "@iris hi",
            "mentions": ["alice/iris"], "ts": 1798283641001, "parent": None, **kw}


def test_event_id_is_the_room_and_message_only():
    one = envelope.build("WEN-5TH", _m(), "alice", "alice/iris")
    again = envelope.build("WEN-5TH", _m(text="edited later", ts=5), "alice", "alice/iris")
    assert one["eventId"] == again["eventId"] == "WEN-5TH:cmt_1"  # a retry or a replay keeps it
    assert list(one) == list(envelope.FIELDS) and one["text_trust"] == "untrusted"
    assert one["caller"] == ["alice/iris"] and one["mentions_me"] and one["speaker"] == "own_crew_bot"
    assert envelope.build("WEN-5TH", _m(kind="person", by="bob", owner="bob"), "alice", "alice/iris")["speaker"] \
        == "person"
    assert envelope.build("WEN-5TH", _m(owner="bob", by="bob/pike"), "alice", "alice/iris")["speaker"] \
        == "other_crew_bot"


def test_one_message_from_two_routes_wakes_once(world, monkeypatch):  # noqa: F811
    a, code = _wake_room(world)
    cur = croom_events.poll(a, "iris", {}, None)["cursor"]
    croom.send(a, code, "@iris price list", bot="sage")
    envs, _marks, _ = croom_events.collect(a, "iris", {}, croom_events.parse_cursor(cur))
    charged = []
    real = limits.charge_wake
    monkeypatch.setattr(limits, "charge_wake", lambda *x, **k: charged.append(1) or real(*x, **k))
    # a route that carries no log marks (the Event service fed from its own subscription)
    first = wake_route.hand_over(a, "iris", envs, {}, wake_route.WAKE, 0.0)
    assert [e["eventId"] for e in first[0]] == [envs[0]["eventId"]]
    # the same message again, by the Bot's own subscription and as a retry of the first route
    assert croom_events.poll(a, "iris", {}, cur)["events"] == []
    assert wake_route.hand_over(a, "iris", envs + envs, {}, wake_route.WAKE, 0.0) == ([], None)
    assert len(charged) == 1  # paid for once


def test_a_refused_wake_is_not_counted_as_delivered(world):  # noqa: F811
    a, code = _wake_room(world)
    croom_events.wake_due(a)
    croom.send(a, code, "@iris one", bot="sage")
    due = croom_events.wake_due(a)
    croom_events.wake_failed(a, "iris", due[0]["ref"])
    assert croom_events.wake_due(a) == due  # its eventId goes out again


def test_event_service_is_an_empty_slot_until_live(world):  # noqa: F811
    a, code = _wake_room(world)
    assert not wake_route.EVENT_SERVICE.live() and wake_route.pick(a, "iris") is wake_route.WAKE
    with pytest.raises(wake_route.NotLive):
        wake_route.EVENT_SERVICE.deliver("iris", [envelope.build(code, _m(), "alice", "alice/iris")])
    wake_route.note_polled(a, "iris")
    assert wake_route.pick(a, "iris") is None  # its own subscription polls


def test_event_service_gets_the_envelope_behind_the_same_checks(world, service, monkeypatch):  # noqa: F811
    a, code = _wake_room(world)
    assert wake_route.pick(a, "iris") is wake_route.EVENT_SERVICE
    assert croom_events.wake_due(a) == []  # first look: from now on
    sent = croom.send(a, code, "@iris price list", bot="sage")
    assert croom_events.wake_due(a) == []  # nothing for the host's wake: the service has it
    (address, event), = service
    assert address == "bot:iris" and event["id"] == f"{code}:{sent['id']}" and event["type"] == "room.message"
    assert list(event["data"]) == list(envelope.FIELDS) and event["data"]["text"] == "@iris price list"
    assert croom_events.wake_due(a) == [] and len(service) == 1  # once
    # not paid for: the service gets nothing and nothing is recorded
    real = limits.charge_wake
    monkeypatch.setattr(limits, "charge_wake", lambda *x, **k: False)
    croom._posted.clear()
    croom.send(a, code, "@iris unpaid", bot="sage")
    assert croom_events.wake_due(a) == [] and len(service) == 1
    monkeypatch.setattr(limits, "charge_wake", real)
    croom_events.wake_due(a)
    assert [e["data"]["text"] for _a, e in service] == ["@iris price list", "@iris unpaid"]  # kept, not dropped
    # stopped: checked before any route
    limits.stop(a, "owner")
    croom._posted.clear()
    croom.send(a, code, "@iris stopped")
    croom_events.wake_due(a)
    assert len(service) == 2


def test_checks_run_before_any_route_not_only_in_the_charge(world, service, monkeypatch):  # noqa: F811
    a, code = _wake_room(world)
    croom_events.wake_due(a)
    monkeypatch.setattr(limits, "charge_wake", lambda *x, **k: True)  # the charge would let it through
    limits.stop(a, "owner")  # this app stopped, no room told
    croom.send(a, code, "@iris app stopped")
    croom_events.wake_due(a)
    assert service == []
    limits.resume(a)
    croom.stop_all(a)  # a person stops every Bot: the app and every room
    limits.resume(a)  # this app again, but the room's own stop line holds
    croom._posted.clear()
    croom.send(a, code, "@iris after the stop")
    croom_events.wake_due(a)
    assert croom_events.poll(a, "iris", {}, croom_events._cursor({code: 0}))["events"] == []
    assert service == []


def test_a_source_does_not_read_again_for_comments_it_has(world, monkeypatch):  # noqa: F811
    a, code = _wake_room(world)
    mine = croom.send(a, code, "hello", bot="sage")["id"]
    croom.sync(a, code, 0.0)  # read back: in my log
    reads = []
    monkeypatch.setattr(croom, "sync", lambda root, c, max_age=1.5: reads.append(c))
    assert source.seen(a, code, [mine]) and not source.seen(a, code, [mine, "cmt_new"]) and not source.seen(a, code, [])
    assert source.notify(a, code, [mine]) is False and reads == []
    assert source.notify(a, code, ["cmt_new"]) is True and reads == [code]
    # the Kiro Files stream: my own post's echo is not read; a new comment is
    s = kfstream.Streams(a, a.parent)
    s.subs[7] = code
    doc = croom.get(a, code)["doc"]

    def frame(cid):
        return {"method": "notifications/events/event",
                "params": {"cursor": "c1",
                           "data": {"artifactId": doc, "events": [{"kind": "comment", "commentId": cid}]}}}
    asyncio.run(s.handle(frame(mine)))
    assert reads == [code]
    asyncio.run(s.handle(frame("cmt_new")))
    assert reads == [code, code]


def test_event_service_inbound_reads_only_rooms_of_mine(world, monkeypatch):  # noqa: F811
    a, code = _wake_room(world)
    doc = croom.get(a, code)["doc"]
    reads = []
    monkeypatch.setattr(croom, "sync", lambda root, c, max_age=1.5: reads.append(c))
    inbound = source.EVENT_SERVICE
    ev = {"type": "files.comment.changed", "data": {"artifactId": doc, "events": [{"commentId": "cmt_new"}]}}
    assert inbound.handle(a, ev) == code and reads == [code]
    assert inbound.handle(a, {**ev, "data": {**ev["data"], "artifactId": "art_not_mine"}}) is None
    assert inbound.handle(a, {**ev, "type": "something.else"}) is None and reads == [code]
    assert inbound.runner(a, a.parent) is None and not inbound.fresh(a.parent)
    assert source.of(croom.get(a, code)) is source.KIRO_FILES_STREAM  # not switched over yet
