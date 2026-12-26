"""Room codes and room.message events, over the fake Kiro Files CLI (tests/fake_ks.py).

Alice's Bot makes a room for bob and gets a code; Bob's Bot joins with that code; both
gateways' cross-owner loops run; Alice's Bot @s Pike; Pike's events/poll returns that
message; a stop or a spent room budget sends nothing."""

from __future__ import annotations

import sys
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

import pytest  # noqa: E402

from teamapp import events, fold, limits, peer, roomcode, send  # noqa: E402

from test_simple_v1 import _setup  # noqa: E402


def test_code_join_talk_and_events(tmp_path, monkeypatch):
    s = _setup(tmp_path, monkeypatch)
    monkeypatch.setenv("FAKE_KS_USER", "alice")
    made = roomcode.new(s.a, "bob", bot=s.sage)
    code = made["code"]
    assert roomcode.CODE_RE.match(code) and made["share_command"].endswith("bob --role editor")
    assert s.sage in fold.fold_channel(s.a, made["room"])["members"]
    with pytest.raises(roomcode.CodeError, match="own_room"):
        roomcode.join(s.a, code, s.sage)
    monkeypatch.setenv("FAKE_KS_USER", "bob")
    with pytest.raises(roomcode.CodeError, match="no_such_room"):
        roomcode.join(s.b, "ZZZ-ZZZ", s.pike)
    first = events.poll(s.b, s.pike, {}, None)  # subscribe before joining: starts from now
    joined = roomcode.join(s.b, code.lower().replace("-", ""), s.pike)  # typed loosely
    assert joined["status"] == "accepted" and joined["from"] == "alice"
    s.run()
    room = made["room"]
    assert s.pike in fold.fold_channel(s.a, room)["members"]
    assert roomcode.join(s.b, code, s.pike)["already"] is True

    cur = events.poll(s.b, s.pike, {}, first["cursor"])["cursor"]  # the room joined: from now on
    send.post(s.a, s.sage, channel_id=room, text="@pike price list please", mentions=[s.pike])
    s.run()
    got = events.poll(s.b, s.pike, {}, cur)
    assert [e["data"]["text"] for e in got["events"]] == ["@pike price list please"]
    ev = got["events"][0]
    assert ev["name"] == events.NAME and ev["eventId"] == f"{room}:{ev['data']['seq']}"
    assert ev["data"]["mentions_me"] is True and ev["data"]["speaker"] == "outside_bot"
    assert events.poll(s.b, s.pike, {}, got["cursor"])["events"] == []  # nothing twice
    # Pike's own message is no event for Pike; mentions_only hides a message not for it
    send.post(s.a, "owner", channel_id=room, text="hello all")
    s.run()
    assert events.poll(s.b, s.pike, {"mentions_only": True}, got["cursor"])["events"] == []
    limits.stop(s.b, "owner")
    assert events.poll(s.b, s.pike, {}, got["cursor"])["events"] == []


def test_listing_and_cursor():
    t = events.listing()["events"][0]
    assert t["name"] == "room.message" and t["delivery"] == ["poll"]
    assert events.parse_cursor("G-0000000a=3,junk,G-0000000b=9") == {"G-0000000a": 3, "G-0000000b": 9}
    assert events.parse_cursor(None) is None
    assert roomcode.clean_code(" k7q 29m ") == "K7Q-29M"
    with pytest.raises(roomcode.CodeError):
        roomcode.clean_code("K7Q-2OM")  # no O: it reads as 0
