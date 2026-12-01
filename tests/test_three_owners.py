"""Three owners in one room (A hosts, B and C are guests), and a guest's own messages.

* A guest sees only the host's envelopes, so the host passes B's Bot states on to C:
  ``test_host_relays_bot_states_to_every_guest`` (drop ``relayed`` from
  ``crossowner._publish_activity`` and it fails). A relayed state is a screen hint only:
  it is never written to a ledger and wakes nobody; the host cannot relay its own Bots
  or the reader's, and a guest cannot relay at all.
* The host writes a guest's words with the guest's own ``client_id``:
  ``test_guest_message_carries_its_own_client_id`` (key every say by envelope again and
  it fails); a resend after a lost answer still posts once.
"""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

from teamapp import activity, crossowner, fold, identity, ledger, peer, send  # noqa: E402
from test_cross_owner import CHANNEL, LossyPipe, Pipe, _ctx  # noqa: E402


@pytest.fixture(autouse=True)
def _clean():
    activity._busy.clear()
    activity._remote.clear()
    crossowner._sent_activity.clear()


def _tick(ctx, root, pipe):
    asyncio.run(crossowner.tick(ctx, root, pipe))


def _setup(tmp_path, pipe=None):
    a, b, c = (tmp_path / n / "ledger" for n in "abc")
    s = SimpleNamespace(a=a, b=b, c=c, ca=_ctx(), cb=_ctx(), cc=_ctx(), pipe=pipe or Pipe())
    for root, name in ((a, "alice"), (b, "bob"), (c, "carol")):
        peer.configure(root, name, CHANNEL)
    s.sage = identity.register_bot(a, "sage", "member-sage")
    s.pike = identity.register_bot(b, "pike", "member-pike")
    s.oak = identity.register_bot(c, "oak", "member-oak")
    s.g = send.open_group(a, "owner", "Offsite", [s.sage])["channel_id"]
    crossowner.join(b, peer.make_invite(a, s.g, "Offsite"), [s.pike])
    crossowner.join(c, peer.make_invite(a, s.g, "Offsite"), [s.oak])
    s.run = lambda n=3: [_tick(x, r, s.pipe) for _ in range(n) for x, r in ((s.ca, a), (s.cb, b), (s.cc, c))]
    s.run()
    for guest in (b, c):
        assert crossowner.admit(a, peer.self_id(guest), s.g)["status"] == "accepted"
    s.run()
    return s


def _wake(root, lead, room):
    ledger.append(root, fold.member_file(lead), "wake/due", "app",
                  {"upto": {room: 1}, "summary": {"channels": [{"channel_id": room}]}})


def test_host_relays_bot_states_to_every_guest(tmp_path):
    s = _setup(tmp_path)
    pike = identity.active_leads(s.c)[s.pike]
    assert pike["peer"] == peer.self_id(s.b) and pike["handle"] == "pike.bob"  # C knows Pike is Bob's
    _wake(s.b, s.pike, s.g)  # Bob's Pike is woken on Bob's gateway
    _tick(s.cb, s.b, s.pipe)  # B says so (to the host)
    _tick(s.ca, s.a, s.pipe)  # A takes it in
    _tick(s.ca, s.a, s.pipe)  # ... and passes it on
    activity._remote.clear()  # one process plays three gateways: keep only what C reads next
    files = {p: p.read_bytes() for p in s.c.rglob("*.jsonl")}
    _tick(s.cc, s.c, s.pipe)
    assert activity.remote_now(s.g, s.pike)["state"] == "woken"  # Carol's page shows Pike at work
    # a hint for the screen only: C's ledger got no new row and nobody was woken
    changed = [p for p in s.c.rglob("*.jsonl") if p.read_bytes() != files.get(p) and "peers" not in p.name]
    assert changed == [], changed
    # the host cannot relay its own Bot, nor tell C about C's own Bot; a guest cannot relay
    activity._remote.clear()
    hub, bob = peer.self_id(s.a), peer.self_id(s.b)
    crossowner._on_activity(s.c, s.g, hub, {"bots": {}, "relayed": {s.sage: {"state": "tool", "tool": "x"},
                                                                     s.oak: {"state": "working"}}}, hub=hub)
    crossowner._on_activity(s.c, s.g, bob, {"bots": {}, "relayed": {s.pike: {"state": "done"}}}, hub=hub)
    assert activity._remote == {}


def test_two_owners_send_no_relay(tmp_path):
    s = _setup(tmp_path)
    crossowner.remove(s.a, peer.self_id(s.c), s.g)
    s.run()
    _wake(s.b, s.pike, s.g)
    s.run()
    since = len(s.pipe.msgs)
    s.run()
    envs = [peer.decode(m["text"]) for m in s.pipe.msgs[since:]]
    hub = [e for e in envs if e and e["kind"] == "activity" and e["from"] == peer.self_id(s.a)]
    assert all("relayed" not in e["data"] for e in hub)  # one guest needs nobody's states passed on


def test_guest_message_carries_its_own_client_id(tmp_path):
    pipe = LossyPipe()
    s = _setup(tmp_path, pipe)
    res = send.post(s.b, "owner", channel_id=s.g, text="ok", client_id="c-1")
    assert res["queued"] is True
    pipe.lose_next = True  # Bob's network drops: the write lands, its answer is lost
    try:
        _tick(s.cb, s.b, pipe)
    except ConnectionError:
        pass
    s.run()  # B sends the same envelope again
    # Bob sends "ok" a second time: same words, a new client_id
    send.post(s.b, "owner", channel_id=s.g, text="ok", client_id="c-2")
    s.run()
    for root, me in ((s.a, f"peer:{peer.self_id(s.b)}"), (s.b, "owner")):
        mine = [r["data"] for r in ledger.read(root, fold.channel_file(s.g))
                if r["type"] == "message/posted" and r["by"] == me]
        assert [(m["text"], m.get("client_id")) for m in mine] == [("ok", "c-1"), ("ok", "c-2")]
    # no client_id from the sender: one key per envelope, as before
    send.post(s.b, "owner", channel_id=s.g, text="no id")
    s.run()
    row = next(r for r in ledger.read(s.b, fold.channel_file(s.g)) if r["data"].get("text") == "no id")
    assert row["data"]["client_id"].startswith("x-")
