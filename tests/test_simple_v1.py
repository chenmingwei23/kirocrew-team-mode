"""The first version's page (teamapp/simple.py) over the fake `ks`: Alice makes a room
and invites Bob by name, Bob's Team Mode finds the invite in the room document and
joins with one click, Alice's gateway admits him at once, both talk with @, Pike
delivers, Alice takes Bob out. Plus what the first version switches off."""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path
from types import SimpleNamespace

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

from teamapp import crossowner, features, fold, identity, ledger, peer, pipe_kirospace, send, simple  # noqa: E402


def _ctx():
    untrusted = SimpleNamespace(flagged=lambda t: False, record_dropped=lambda *a, **k: None)
    return SimpleNamespace(scrub=SimpleNamespace(outbound=lambda t: SimpleNamespace(text=t)), untrusted=untrusted)


def _setup(tmp_path, monkeypatch):
    fake = APP / "tests" / "fake_ks.py"
    fake.chmod(0o755)
    monkeypatch.setenv("TEAM_MODE_KS", str(fake))
    monkeypatch.setenv("FAKE_KS_DIR", str(tmp_path / "space"))
    monkeypatch.setenv("FAKE_KS_USER", "bob")  # both gateways use one Kiro Space user here
    monkeypatch.setenv("TEAM_MODE_NO_WATCH", "1")
    monkeypatch.setattr(simple, "_scan", {"at": 0.0, "running": False, "whoami": "", "docs": {}})
    a, b = tmp_path / "a" / "ledger", tmp_path / "b" / "ledger"
    ca, cb = _ctx(), _ctx()
    sage = identity.register_bot(a, "sage", "member-sage")
    pike = identity.register_bot(b, "pike", "member-pike")
    made: dict = {}

    def run(n=3):
        for _ in range(n):
            for c, r in ((ca, a), (cb, b)):
                def pf(kind, key, r=r):
                    return made.setdefault((str(r), key), pipe_kirospace.KiroSpacePipe(r.parent, key))
                asyncio.run(crossowner.tick(c, r, crossowner.pipes_for(peer.fold(r), pf)))
    return SimpleNamespace(a=a, b=b, sage=sage, pike=pike, run=run)


def test_room_invite_join_talk_and_remove(tmp_path, monkeypatch):
    s = _setup(tmp_path, monkeypatch)
    room = simple.create_room(s.a, "Bake sale", "alice")["room"]  # step 1, no Bot yet
    assert simple.set_bots(s.a, room, [s.sage], [])["status"] == "accepted"  # step 3
    res = simple.invite(s.a, room, "bob")  # step 2
    assert res["share_needed"] is False  # the same Kiro Space user can already open it
    assert simple.invite(s.a, room, "carol")["share_needed"] is True
    simple._run_scan(set())
    assert simple.invites_for_me(s.a, peer.fold(s.a)) == []  # never your own room
    bob_sees = simple.invites_for_me(s.b, peer.fold(s.b))
    assert [(i["room"], i["from"]) for i in bob_sees] == [(room, "alice")]
    simple._name(s.b, "bob")
    assert simple.join(s.b, room, [s.pike])["status"] == "accepted"
    s.run()
    assert s.pike in fold.fold_channel(s.a, room)["members"]  # admitted with no second click
    assert peer.self_id(s.b) in peer.fold(s.a)["trusted"]
    assert simple.invites_for_me(s.b, peer.fold(s.b)) == []  # joined: the card goes away

    # Bob (a person in Alice's room) @s Alice's Bot: an assignment on Alice's side
    send.post(s.b, "owner", channel_id=room, text="@sage which cakes sell best?", mentions=[s.sage])
    s.run()
    ch = fold.fold_channel(s.a, room)
    a1 = next(a for a in ch["assignments"].values() if a["to"] == s.sage)
    assert a1["from"] == f"peer:{peer.self_id(s.b)}"
    assert any(r["type"] == "todo/assigned" and r["data"]["assignment_id"] == a1["assignment_id"]
               for r in ledger.read(s.a, fold.member_file(s.sage)))  # Alice's own gateway wakes Sage
    # Alice gives Pike work; Pike delivers from Bob's gateway
    send.post(s.a, "owner", channel_id=room, text="@pike price list please", mentions=[s.pike])
    s.run()
    aid = next(a["assignment_id"] for a in fold.fold_channel(s.b, room)["assignments"].values() if a["to"] == s.pike)
    send.post(s.b, s.pike, channel_id=room, text="Taking it", answers=aid, response="take")
    s.run()
    send.post(s.b, s.pike, channel_id=room, text="Cupcakes 2, cookies 1", answers=aid, response="result")
    s.run()
    assert fold.fold_channel(s.a, room)["assignments"][aid]["state"] == "closed"

    va, vb = simple.view(s.a), simple.view(s.b)
    ra = next(r for r in va["rooms"] if r["id"] == room)
    assert [p["name"] for p in ra["people"]] == ["alice", "bob"]
    assert {(b["name"], b["owner"], b["mine"]) for b in ra["bots"]} == {("sage", "alice", True), ("pike", "bob", False)}
    assert {"person": "bob", "joined": True} in ra["invited"]
    rb = next(r for r in vb["rooms"] if r["id"] == room)
    assert rb["host"] is False and rb["host_name"] == "alice"
    assert ("sage", "alice", False) in {(b["name"], b["owner"], b["mine"]) for b in rb["bots"]}

    # step 6: Alice takes Bob out; his Bot goes with him
    assert simple.remove_person(s.a, room, f"peer:{peer.self_id(s.b)}")["status"] == "accepted"
    s.run()
    assert s.pike not in fold.fold_channel(s.a, room)["members"]
    simple._run_scan(set())
    assert simple.invites_for_me(s.b, peer.fold(s.b)) == []  # the used invite does not come back
    simple.invite(s.a, room, "bob")  # a new invite lets him back in
    simple._run_scan(set())
    assert simple.join(s.b, room, [s.pike])["status"] == "accepted"
    s.run()
    assert s.pike in fold.fold_channel(s.a, room)["members"]


def test_an_uninvited_persons_at_is_text_only(tmp_path, monkeypatch):
    """A person who joined with a pasted code (not invited by name) gets no auto-trust."""
    s = _setup(tmp_path, monkeypatch)
    room = simple.create_room(s.a, "Bake sale", "alice")["room"]
    simple.set_bots(s.a, room, [s.sage], [])
    doc = peer.fold(s.a)["docs"][room]
    peer.configure(s.b, "bob")
    crossowner.join(s.b, peer.make_invite(s.a, room, "Bake sale", doc=doc), [s.pike])
    s.run()
    assert crossowner.admit(s.a, peer.self_id(s.b), room)["status"] == "accepted"
    s.run()
    send.post(s.b, "owner", channel_id=room, text="@sage hello", mentions=[s.sage])
    s.run()
    assert not fold.fold_channel(s.a, room)["assignments"]


def test_first_version_switches_off(monkeypatch):
    monkeypatch.delenv("TEAM_MODE_FULL", raising=False)
    assert not features.tool_on("team_meeting_convene") and not features.tool_on("team_relay_note")
    assert features.tool_on("team_send") and features.tool_on("team_inbox_read")
    monkeypatch.setenv("TEAM_MODE_FULL", "1")
    assert features.tool_on("team_meeting_convene")
