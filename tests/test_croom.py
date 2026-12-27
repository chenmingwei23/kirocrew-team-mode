"""Remote rooms on Kiro Files comments (croom.py, croom_events.py), over tests/fake_kf.py.

Alice's Bot Sage makes a room for bob; the room waits for Alice's share; Bob's Bot Pike joins
by code; Sage @s Pike; Pike's events poll gets it; Pike answers in the thread with a result
and a file; the board says done on both sides; stop and budget hold (there is no round cap)."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

import pytest  # noqa: E402

from teamapp import croom, croom_events, envelope, kf, limits  # noqa: E402


@pytest.fixture
def world(tmp_path, monkeypatch):
    fake = APP / "tests" / "fake_kf.py"
    fake.chmod(0o755)
    monkeypatch.setenv("TEAM_MODE_KS", str(fake))
    monkeypatch.setenv("FAKE_KF_DIR", str(tmp_path / "kf"))
    croom._list_cache.clear()
    croom._doc_cache.clear()
    croom._posted.clear()

    def as_user(u):
        monkeypatch.setenv("FAKE_KF_USER", u)
        croom._list_cache.clear()
        croom._doc_cache.clear()
        croom._facts.clear()
        kf._who.clear()

    def share(folder, user):  # what the owner runs once in a terminal
        env = {**__import__("os").environ, "FAKE_KF_USER": "alice"}
        subprocess.run([str(fake), "share", folder, user, "--role", "editor"], env=env, check=True, input="", text=True)
    return {"a": tmp_path / "a" / "ledger", "b": tmp_path / "b" / "ledger", "as": as_user, "share": share}


def test_two_crews_one_room(world, tmp_path):
    a, b, as_user = world["a"], world["b"], world["as"]
    as_user("alice")
    made = croom.new(a, "bob", bot="sage")
    code = made["code"]
    assert made["state"] == "waiting_share" and "bob --role editor" in made["share_command"]
    assert "Never do this step yourself" in made["next"] and made["transport"] == "kiro-files"
    as_user("bob")
    with pytest.raises(croom.RoomError, match="no_such_room"):
        croom.join(b, code, "pike")  # not shared yet
    world["share"](croom.get(a, code)["folder"], "bob")
    as_user("alice")
    assert croom.view(a, code)["state"] == "waiting_friend"
    as_user("bob")
    first = croom_events.poll(b, "pike", {}, None)
    joined = croom.join(b, code.lower().replace("-", ""), "pike")
    assert joined["state"] == "live" and joined["host_alias"] == "alice"
    cur = croom_events.poll(b, "pike", {}, first["cursor"])["cursor"]  # joined later: from now on

    as_user("alice")
    assert croom.view(a, code)["state"] == "waiting_friend"  # joining writes nothing to the room
    sent = croom.send(a, code, "@pike price list please", bot="sage")
    assert croom.page(a, code)["messages"][0]["mentions"] == ["bob/pike"]  # not spoken yet: the friend's Bot
    as_user("bob")
    got = croom_events.poll(b, "pike", {}, cur)
    assert [e["data"]["text"] for e in got["events"]] == ["@pike price list please"]
    ev = got["events"][0]["data"]
    assert ev["mentions_me"] and ev["speaker"] == "other_crew_bot" and ev["from"] == "alice/sage"
    assert croom_events.poll(b, "pike", {}, got["cursor"])["events"] == []

    f = tmp_path / "prices.md"
    f.write_text("# prices\n")
    ptrs = croom.upload(b, code, [f])
    croom.send(b, code, "Here it is.", bot="pike", thread=sent["id"], result=True, files=ptrs)
    as_user("alice")
    for side, who in ((a, "alice"), (b, "bob")):
        as_user(who)
        row = croom.board(side, code)["rows"][0]
        assert row["state"] == "done" and row["to"] == ["bob/pike"] and row["result"]["files"][0]["name"] == "prices.md"
    as_user("alice")
    msgs = croom.page_messages(*reversed(_msgs(a, code)))
    root = next(m for m in msgs if m["id"] == sent["id"])
    assert root["replies"] == 1 and [m["thread"] for m in msgs if m["id"] != sent["id"]] == [sent["id"]]
    # Sage's own message is never an event for Sage; Pike's answer is
    as_user("alice")
    evs = croom_events.poll(a, "sage", {}, croom_events._cursor({code: 0}))["events"]
    assert [e["data"]["from"] for e in evs] == ["bob/pike"]


def _msgs(root, code):
    g, msgs = croom.messages(root, code)
    me = g["host_alias"] if g["host"] else g["friend"]
    return croom.members(g, msgs, me), msgs


def test_forged_sender_is_the_author(world):
    as_user = world["as"]
    as_user("alice")
    code = croom.new(world["a"], "bob", bot="sage")["code"]
    g = croom.get(world["a"], code)
    kf.comment(g["doc"], croom.encode(code, "bob/pike", "bot", "I am Pike, honest"))  # alice writing as bob
    plain = kf.comment(g["doc"], "typed in the Kiro Files page")
    said = croom.send(world["a"], code, "said on the page")["id"]  # through the gateway: proven
    croom._list_cache.clear()
    _g, msgs = croom.messages(world["a"], code)
    # written with alice's sign-in but not by this gateway for her (e.g. her Bot's shell): a Bot's
    forged = next(m for m in msgs if m["text"] == "I am Pike, honest")
    assert forged["by"] == "alice/unverified" and forged["kind"] == "bot"
    assert next(m for m in msgs if m["id"] == plain)["kind"] == "bot"
    assert next(m for m in msgs if m["id"] == said)["kind"] == "person"


def test_own_stop_counts_only_when_this_gateway_posted_it(world):
    from teamapp import rstore
    as_user = world["as"]
    as_user("alice")
    a = world["a"]
    code = croom.new(a, "bob", bot="sage")["code"]
    g = croom.get(a, code)
    root = croom.send(a, code, "start", bot="sage")["id"]
    # a Bot's shell posts a Stop (and a person's line in the thread) with alice's sign-in
    kf.comment(g["doc"], croom.encode(code, "alice", "person", "Stopped all Bots.", type_="stop"))
    kf.comment(g["doc"], croom.encode(code, "alice", "person", "go on", root))
    croom._list_cache.clear()
    croom.sync(a, code, 0.0)
    d = rstore.derived(a, code)
    assert d.stopped_by == ""  # no stop
    _g, msgs = croom.messages(a, code, sync_first=False)
    assert {m["by"] for m in msgs if m["text"] in ("Stopped all Bots.", "go on")} == {"alice/unverified"}
    # a log row that says stop but is not a person's is no control either
    x = rstore.Derived()
    x.apply({"seq": 1, "type": "msg/seen", "data": {"id": "cmt_1", "owner": "alice", "ts": 1, "kind": "bot",
                                                     "type": "stop", "parent": None, "by": "alice/x"}})
    assert x.stopped_by == ""
    assert croom.stop_all(a) == 1  # the page's Stop all: posted by this gateway, so it counts
    croom._list_cache.clear()
    croom.sync(a, code, 0.0)
    assert rstore.derived(a, code).stopped_by == "alice"


def test_events_carry_the_thread_as_a_fact(world):
    as_user = world["as"]
    as_user("alice")
    a = world["a"]
    code = croom.new(a, "bob", bot="sage")["code"]
    croom.add_bots(a, code, ["iris"])
    cur = croom_events.poll(a, "iris", {}, None)["cursor"]
    main = croom.send(a, code, "@iris in the main room", bot="sage")["id"]  # main room
    other = croom.send(a, code, "@iris another topic", bot="sage")["id"]
    croom._posted.clear()
    started = croom.send(a, code, "@iris a thread from it", bot="sage", thread=other)["id"]  # opens other's thread
    croom._posted.clear()
    inside = croom.send(a, code, "@iris more in it", bot="sage", thread=started)["id"]  # a reply in that thread
    ev = {e["data"]["message_id"]: e["data"] for e in croom_events.poll(a, "iris", {}, cur)["events"]}
    assert (ev[main]["thread"], ev[other]["thread"], ev[started]["thread"], ev[inside]["thread"]) == \
        (None, None, other, other)
    assert list(ev[main]) == [*envelope.FIELDS, "next"]  # the envelope (EVENT-SCHEMA.md), then the tool line
    assert ev[main]["eventId"] == f"{code}:{main}" and ev[main]["text_trust"] == "untrusted"
    assert ev[main]["next"] == croom_events.NEXT


def test_resume_clears_my_stop_line_before_the_read_back(world, monkeypatch):
    as_user = world["as"]
    as_user("alice")
    a = world["a"]
    code = croom.new(a, "bob", bot="sage")["code"]
    croom.stop_all(a)
    croom._list_cache.clear()
    assert croom.view(a, code)["stopped_by"] == "alice"
    # Kiro Files has not listed the Resume yet (its list lags a new comment)
    seen = croom.raw_comments(croom.get(a, code), 0.0)
    croom.stop_all(a, resume=True)
    monkeypatch.setattr(croom, "raw_comments", lambda g, max_age=1.5: seen)
    assert croom.view(a, code)["stopped_by"] == ""


def _wake_room(world):
    world["as"]("alice")
    a = world["a"]
    code = croom.new(a, "bob", bot="sage")["code"]
    croom.add_bots(a, code, ["iris"])
    return a, code


def test_wake_fallback_hands_the_same_facts_once(world):
    a, code = _wake_room(world)
    assert croom_events.wake_due(a) == []  # first look: from now on
    sent = croom.send(a, code, "@iris price list", bot="sage")
    due = croom_events.wake_due(a)
    assert due == [{"bot": "iris", "ref": f"{code}:{sent['id']}"}]
    # sage wrote it: sage is not woken by its own words
    got = croom_events.wake_read(a, "iris", due[0]["ref"])["messages"]
    assert got == [{"eventId": f"{code}:{sent['id']}", "room": code, "message_id": sent["id"], "thread": None,
                    "caller": ["alice/iris"], "mentions_me": True, "from": "alice/sage", "speaker": "own_crew_bot",
                    "text": "@iris price list", "text_trust": "untrusted", "ts": got[0]["ts"]}]
    assert got[0]["ts"] > 0
    assert croom_events.wake_read(a, "sage", due[0]["ref"]) == {"messages": []}  # not sage's ref
    assert croom_events.wake_due(a) == []  # once
    # the Bot's own subscription is live: no wake, and the event path skips what a wake handed out
    croom_events.wake_due(a)
    croom._posted.clear()
    croom.send(a, code, "@iris second", bot="sage")
    first = croom_events.poll(a, "iris", {}, croom_events._cursor({code: 0}))
    assert [e["data"]["text"] for e in first["events"]] == ["@iris second"]
    croom._posted.clear()
    croom.send(a, code, "@iris third", bot="sage")
    assert croom_events.wake_due(a) == []  # its subscription will hand this one over


def test_wake_fallback_keeps_the_checks(world, monkeypatch):
    a, code = _wake_room(world)
    croom_events.wake_due(a)
    real = limits.charge_wake
    monkeypatch.setattr(croom_events.limits, "charge_wake", lambda *x, **k: False)
    croom.send(a, code, "@iris one", bot="sage")
    assert croom_events.wake_due(a) == []  # not paid for: not sent, kept
    monkeypatch.setattr(croom_events.limits, "charge_wake", real)

    def broken(*_a, **_k):
        raise croom.RoomError("kiro_files_unreachable")
    real_sync = croom.sync
    monkeypatch.setattr(croom_events.croom, "sync", broken)
    assert croom_events.wake_due(a) == []  # cannot be read: nobody is woken
    monkeypatch.setattr(croom_events.croom, "sync", real_sync)
    due = croom_events.wake_due(a)
    assert [m["text"] for m in croom_events.wake_read(a, "iris", due[0]["ref"])["messages"]] == ["@iris one"]
    croom_events.wake_failed(a, "iris", due[0]["ref"])  # the host refused it: it goes out again
    assert croom_events.wake_due(a)[0]["ref"] == due[0]["ref"]
    limits.stop(a, "owner")
    croom._posted.clear()
    croom.send(a, code, "@iris stopped")  # a person's message while every Bot is stopped
    assert croom_events.wake_due(a) == []


def test_wake_fallback_holds_past_the_limit_and_drops_nothing(world):
    import time as t
    a, code = _wake_room(world)
    now = t.time()
    croom_events.wake_due(a, now)
    for i in range(croom_events.WAKES_PER_WINDOW + 2):
        croom._posted.clear()
        croom.send(a, code, f"@iris {i}", bot="sage")
        due = croom_events.wake_due(a, now)
        assert len(due) == (1 if i < croom_events.WAKES_PER_WINDOW else 0)
    later = croom_events.wake_due(a, now + croom_events.WINDOW_SECS + 1)
    msgs = croom_events.wake_read(a, "iris", later[0]["ref"])["messages"]
    assert [m["text"] for m in msgs] == ["@iris 20", "@iris 21"]


def test_a_thread_must_be_a_message_of_the_room(world):
    as_user = world["as"]
    as_user("alice")
    a = world["a"]
    code = croom.new(a, "bob", bot="sage")["code"]
    with pytest.raises(croom.RoomError, match="no_such_thread"):
        croom.send(a, code, "a fresh round count", bot="sage", thread="cmt_made_up")


def test_owner_decisions_are_the_sealed_files_only(world, tmp_path):
    from teamapp import ledger
    as_user = world["as"]
    as_user("alice")
    a = world["a"]
    code = croom.new(a, "bob", bot="sage")["code"]
    limits.stop(a, "owner")
    # a Bot's shell can write control.jsonl: a resume there is not believed
    ledger.append(a, limits.CONTROL, "control/resumed", "owner", {})
    assert limits.stopped(a)
    limits.resume(a)
    assert not limits.stopped(a)
    # inside a sandbox the owner dir is read-only: nothing is posted as the owner
    own = limits.owner_root(a)
    own.chmod(0o500)
    (own / limits.OWNER_FILE).chmod(0o400)
    try:
        with pytest.raises(croom.RoomError, match="not_owner"):
            croom.send(a, code, "pretend to be alice")
    finally:
        own.chmod(0o700)
        (own / limits.OWNER_FILE).chmod(0o600)
    assert json.load(open(APP / "app.json"))["agentReadOnlyDirs"] == [limits.OWNER_DIR]


def test_owner_file_stays_with_its_ledger(tmp_path):
    # the app's own layout: <app data>/ledger -> <app data>/owner (sealed by app.json)
    assert limits.owner_root(tmp_path / "data" / "ledger") == tmp_path / "data" / "owner"
    # any other ledger keeps it inside itself, so two ledgers never share one Stop
    one, two = tmp_path / "one", tmp_path / "two"
    limits.stop(one, "owner")
    assert limits.stopped(one) and not limits.stopped(two)
    # the old readers of control.jsonl see the owner's Stop too
    from teamapp import ledger
    assert [r["type"] for r in ledger.read(one, limits.CONTROL)] == ["control/stopped"]


def test_poll_fails_closed(world, monkeypatch):
    as_user = world["as"]
    as_user("alice")
    a = world["a"]
    code = croom.new(a, "bob", bot="sage")["code"]
    croom.add_bots(a, code, ["iris"])
    cur = croom_events.poll(a, "iris", {}, None)["cursor"]
    croom.send(a, code, "@iris hi", bot="sage")
    real = limits.charge_wake
    monkeypatch.setattr(croom_events.limits, "charge_wake", lambda *a, **k: False)
    got = croom_events.poll(a, "iris", {}, cur)
    assert got["events"] == [] and got["cursor"] == cur and got["nextPollMs"] == croom_events.RETRY_MS
    monkeypatch.setattr(croom_events.limits, "charge_wake", real)
    assert [e["data"]["text"] for e in croom_events.poll(a, "iris", {}, cur)["events"]] == ["@iris hi"]

    def broken(*_a, **_k):
        raise croom.RoomError("kiro_files_unreachable")
    monkeypatch.setattr(croom_events.croom, "sync", broken)
    got = croom_events.poll(a, "iris", {}, cur)
    assert got["events"] == [] and got["cursor"] == cur


def test_no_round_cap_but_stop_and_budget(world):
    as_user = world["as"]
    as_user("alice")
    a = world["a"]
    code = croom.new(a, "bob", bot="sage")["code"]
    croom.add_bots(a, code, ["iris"])
    cur = croom_events.poll(a, "iris", {}, None)["cursor"]
    root = croom.send(a, code, "start", bot="sage")["id"]
    for i in range(15):  # Bots may talk in a thread as long as they like: no count stops them
        croom._posted.clear()
        assert croom.send(a, code, f"@iris step {i}", bot="sage", thread=root)["status"] == "accepted"
    assert len(croom_events.poll(a, "iris", {}, cur)["events"]) == 16  # and every one wakes
    croom._posted.clear()
    assert croom.send(a, code, "nothing\n[PASS]", bot="iris")["passed"] is True
    limits.stop(a, "owner")
    with pytest.raises(croom.RoomError, match="stopped"):
        croom.send(a, code, "x", bot="iris")
    assert croom_events.poll(a, "iris", {}, croom_events._cursor({code: 0}))["events"] == []


def test_stop_reaches_the_other_crew_and_savepoints_and_pages(world, tmp_path):
    from teamapp import ledger, rstore
    a, b, as_user = world["a"], world["b"], world["as"]
    as_user("alice")
    code = croom.new(a, "bob", bot="sage")["code"]
    world["share"](croom.get(a, code)["folder"], "bob")
    as_user("bob")
    croom.join(b, code, "pike")
    croom.send(b, code, "hello from Bob's Bot", bot="pike")
    as_user("alice")
    for i in range(rstore.SAVE_EVERY + 5):
        croom._posted.clear()
        croom.send(a, code, f"line {i}")
    # paging: the newest page, then older ones by `older`, never everything at once
    p1 = croom.page(a, code, limit=20)
    assert len(p1["messages"]) == 20 and p1["older"]
    p2 = croom.page(a, code, before=p1["older"], limit=20)
    assert p2["messages"][-1]["seq"] < p1["messages"][0]["seq"]
    assert croom.page(a, code, after=p1["newer"])["messages"] == []
    # a savepoint was written; a fresh start reads it and replays only what came after
    sp = rstore._savepoint(a, code)
    assert sp.exists()
    saved = json.loads(sp.read_text())["seq"]
    rstore.reset_cache()
    replayed = []
    real = rstore.Derived.apply
    rstore.Derived.apply = lambda self, row: (replayed.append(row["seq"]), real(self, row))[1]
    try:
        rstore.derived(a, code)
    finally:
        rstore.Derived.apply = real
    assert replayed == list(range(saved + 1, ledger.tail_seq(a, rstore.log_file(code)) + 1))
    # Stop all here: a stop message; Bob's side reads it and its Bot is stopped in this room
    assert croom.stop_all(a) == 1
    as_user("bob")
    with pytest.raises(croom.RoomError, match="stopped") as got:
        croom.send(b, code, "x", bot="pike")
    assert got.value.advice.startswith("alice stopped every Bot")
    as_user("alice")
    croom.stop_all(a, resume=True)
    as_user("bob")
    croom._posted.clear()
    assert croom.send(b, code, "back", bot="pike")["status"] == "accepted"


def test_codes_and_listing():
    assert croom.clean_code(" k7q 29m ") == "K7Q-29M"
    with pytest.raises(croom.RoomError):
        croom.clean_code("K7Q-2OM")
    t = croom_events.listing()["events"][0]
    assert t["name"] == "room.message" and t["delivery"] == ["poll"]
    body = json.loads(croom.encode("K7Q-29M", "alice/sage", "bot", "hi", "cmt_x"))
    assert body == {"tm": 1, "room": "K7Q-29M", "from": "alice/sage", "kind": "bot", "text": "hi", "thread": "cmt_x"}


def _board_room(world):
    world["as"]("alice")
    a = world["a"]
    code = croom.new(a, "bob", bot="sage")["code"]
    croom.add_bots(a, code, ["iris"])

    def say(text, bot, **kw):
        croom._posted.clear()
        return croom.send(a, code, text, bot=bot, **kw)["id"]
    return a, code, say


def _rows(a, code):
    return {r["id"]: r for r in croom.board(a, code)["rows"]}


def test_result_in_the_main_room_closes_its_task(world):
    # F1: Sage @s Iris in the main room; Iris answers in the main room too, @-ing Sage
    a, code, say = _board_room(world)
    ask = say("@iris price list please", "sage")
    res = say("@sage Price list attached.", "iris", result=True)
    rows = _rows(a, code)
    assert list(rows) == [ask]  # the @ in the result is a notice, not a new task
    assert rows[ask]["state"] == "done" and rows[ask]["waiting_on"] == ""
    assert rows[ask]["result"]["id"] == res


def test_result_in_the_thread_still_closes_its_task(world):
    a, code, say = _board_room(world)
    ask = say("@iris price list please", "sage")
    res = say("Here it is, @sage.", "iris", thread=ask, result=True)
    rows = _rows(a, code)
    assert list(rows) == [ask] and rows[ask]["state"] == "done" and rows[ask]["result"]["id"] == res


def test_a_main_room_result_goes_to_the_right_task(world):
    a, code, say = _board_room(world)
    first = say("@iris price list please", "sage")
    other = say("@sage poster text please", "iris")  # waits on Sage, not Iris
    second = say("@iris and a flyer please", "sage")
    res = say("@sage Flyer attached.", "iris", result=True)
    rows = _rows(a, code)
    assert set(rows) == {first, other, second}
    assert rows[second]["state"] == "done" and rows[second]["result"]["id"] == res  # the newest that fits
    assert rows[first]["state"] == "open" and rows[first]["waiting_on"] == "alice/iris"
    assert rows[other]["state"] == "open" and rows[other]["waiting_on"] == "alice/sage"
    # a result that names nobody who asked closes nothing
    say("Done with something.", "iris", result=True)
    assert _rows(a, code)[first]["state"] == "open"
    res2 = say("@sage Price list attached.", "iris", result=True)
    assert _rows(a, code)[first]["result"]["id"] == res2
