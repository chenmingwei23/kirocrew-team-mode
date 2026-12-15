"""A Bot's live state in a room (teamapp/activity.py): woken, working, using a Team
Mode tool, done, or let sleep by its secretary; and the other owner sees it through an
``activity`` envelope that a gateway may send only for its own Bots."""

from __future__ import annotations

import sys
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

import pytest  # noqa: E402

from teamapp import activity, crossowner, fold, identity, ledger, limits, peer, send, simple  # noqa: E402
from test_simple_v1 import _setup  # noqa: E402


@pytest.fixture(autouse=True)
def _clean():
    activity._busy.clear()
    activity._remote.clear()
    crossowner._sent_activity.clear()


def _wake(root, lead, room, now):
    return ledger.append(root, fold.member_file(lead), "wake/due", "app",
                         {"upto": {room: 1}, "summary": {"channels": [{"channel_id": room}]}}, now=now)


def test_woken_working_tool_done(tmp_path):
    root = tmp_path / "ledger"
    sage = identity.register_bot(root, "sage", "member-sage")
    room = send.open_group(root, fold.OWNER, "Bake sale", [sage])["channel_id"]
    t = 1_000_000.0
    assert activity.bot_now(root, sage, room, t)["state"] == "idle"
    _wake(root, sage, room, t)
    assert activity.bot_now(root, sage, room, t + 1)["state"] == "woken"
    activity.record_busy("sage", True, t + 2)
    assert activity.bot_now(root, sage, room, t + 3)["state"] == "working"
    activity.note_tool(root, sage, "team_inbox_read", now=t + 4)
    now = activity.bot_now(root, sage, room, t + 5)
    assert (now["state"], now["tool"]) == ("tool", "team_inbox_read")
    # a tool call older than TOOL_SECS is no longer "what it does now"
    activity.record_busy("sage", True, t + 4 + activity.TOOL_SECS + 1)
    assert activity.bot_now(root, sage, room, t + 4 + activity.TOOL_SECS + 2)["state"] == "working"
    activity.record_busy("sage", False, t + 40)
    assert activity.bot_now(root, sage, room, t + 41)["state"] == "done"
    assert activity.bot_now(root, sage, room, t + 40 + activity.DONE_SECS + 1)["state"] == "idle"


def test_a_post_after_the_wake_is_done(tmp_path):
    root = tmp_path / "ledger"
    sage = identity.register_bot(root, "sage", "member-sage")
    room = send.open_group(root, fold.OWNER, "Bake sale", [sage])["channel_id"]
    t = __import__("time").time()
    _wake(root, sage, room, t - 5)
    send.post(root, sage, channel_id=room, text="Here it is")  # written as lead:L-...
    assert activity.bot_now(root, sage, room, t + 1)["state"] == "done"


def test_skipped_shows_why_and_only_in_its_room(tmp_path):
    root = tmp_path / "ledger"
    sage = identity.register_bot(root, "sage", "member-sage")
    room = send.open_group(root, fold.OWNER, "Bake sale", [sage])["channel_id"]
    other = send.open_group(root, fold.OWNER, "Other", [sage])["channel_id"]
    ledger.append(root, fold.member_file(sage), "wake/skipped", "app",
                  {"reason": "thanks_only", "rooms": [room], "upto": {room: 2}}, now=2000.0)
    assert activity.bot_now(root, sage, room, 2001.0) == {
        "state": "skipped", "tool": "", "why": "only said thanks", "since": 2000.0}
    assert activity.bot_now(root, sage, other, 2001.0)["state"] == "idle"


def test_other_owner_sees_my_bot_and_cannot_speak_for_it(tmp_path, monkeypatch):
    s = _setup(tmp_path, monkeypatch)
    room = simple.create_room(s.a, "Bake sale", "alice", "shared")["room"]
    simple.set_bots(s.a, room, [s.sage], [])
    simple.invite(s.a, room, "bob")
    simple._run_scan(set())
    simple._name(s.b, "bob")
    simple.join(s.b, room, [s.pike])
    s.run()
    _wake(s.a, s.sage, room, __import__("time").time())
    s.run()
    assert activity.remote_now(room, s.sage)["state"] == "woken"  # Bob's page reads this
    # Bob's gateway cannot tell Alice's what Alice's own Sage is doing
    activity._remote.clear()
    crossowner._on_activity(s.a, room, peer.self_id(s.b), {"bots": {s.sage: {"state": "working"}}})
    assert activity._remote == {}
    # ... but it may speak for its own Pike, and junk is ignored
    crossowner._on_activity(s.a, room, peer.self_id(s.b), {"bots": {s.pike: {"state": "tool", "tool": "team_send"}}})
    crossowner._on_activity(s.a, room, peer.self_id(s.b), {"bots": {s.pike: {"state": "hacked"}}})
    assert activity.remote_now(room, s.pike)["tool"] == "team_send"


def test_budget_today(tmp_path):
    root = tmp_path / "ledger"
    limits.charge(root, "tokens", 45_000)
    b = simple.budget_today(root)
    assert b["today"] == 45_000 and b["left"] == b["cap"] - 45_000
