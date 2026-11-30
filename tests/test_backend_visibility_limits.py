"""Visibility (one exit), hop chain, rates, @/cc/@everyone caps, budget stop, stopped sends."""

from __future__ import annotations

import sys
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

from teamapp import fold, identity, ledger, limits, send, wake  # noqa: E402

T0 = 1_000_000.0


def _leads(root, n=4):
    return [identity.register(root, f"chat-{i}", f"lead{i}") for i in range(n)]


def _texts(entries):
    return [e["data"]["text"] for e in entries if e["type"] == "message/posted"]


# --------------------------------------------------------------------------- visibility


def test_dm_is_invisible_to_outsiders_and_visible_to_owner(tmp_path):
    a, b, c, _ = _leads(tmp_path)
    r = send.post(tmp_path, a, to=b, text="secret plan", now=T0)
    assert r["status"] == "accepted"
    dm = r["channel_id"]
    assert _texts(fold.channel_view(tmp_path, dm, b)["entries"]) == ["secret plan"]
    outsider = fold.channel_view(tmp_path, dm, c)
    assert outsider["visible"] is False and outsider["entries"] == []
    assert fold.unread(tmp_path, c) == []
    assert _texts(fold.channel_view(tmp_path, dm, "owner")["entries"]) == ["secret plan"]
    # the one predicate other exits (secretary input, case packets) call directly
    ch = fold.fold_channel(tmp_path, dm)
    row = [r for r in ledger.read(tmp_path, fold.channel_file(dm)) if r["type"] == "message/posted"][0]
    assert fold.visible(row, ch, b) and fold.visible(row, ch, "owner") and not fold.visible(row, ch, c)
    # an outsider cannot post into it either
    assert send.post(tmp_path, c, channel_id=dm, text="hi", now=T0 + 1)["reason"] == "not_a_member"


def test_dm_reply_to_a_handle_lands_in_the_same_dm(tmp_path):
    """Inbox items name the sender by handle, so the answer often comes back as to=<handle>."""
    a, b, c, _ = _leads(tmp_path)
    dm = send.post(tmp_path, a, to=b, text="can you parse it?", now=T0)["channel_id"]
    r = send.post(tmp_path, b, to="lead0", text="yes", now=T0 + 1)
    assert r["status"] == "accepted" and r["channel_id"] == dm
    assert send.post(tmp_path, b, to="nobody", text="x", now=T0 + 2)["reason"] == "not_a_lead"


def test_thread_replies_hidden_from_non_participants_stub_shown(tmp_path):
    a, b, c, _ = _leads(tmp_path)
    g = send.open_group(tmp_path, a, "room", [a, b, c])["channel_id"]
    root = send.post(tmp_path, a, channel_id=g, text="root msg", now=T0)
    send.post(tmp_path, b, channel_id=g, text="thread reply", thread="new", root_seq=root["seq"], now=T0 + 1)
    for viewer, expected in ((a, True), (b, True), (c, False), ("owner", True)):
        view = fold.channel_view(tmp_path, g, viewer)
        assert ("thread reply" in _texts(view["entries"])) is expected, viewer
        assert "root msg" in _texts(view["entries"])
    stub = fold.channel_view(tmp_path, g, c)["stubs"]
    assert stub and stub[0]["count"] == 1 and set(stub[0]["participants"]) == {a, b}
    assert "thread reply" not in [i["data"].get("text") for i in fold.unread(tmp_path, c)]
    assert send.post(tmp_path, c, channel_id=g, text="x", thread=f"T-{root['seq']}",
                     now=T0 + 2)["reason"] == "not_a_participant"
    # an @ in the thread pulls c in, after which it sees the history
    send.post(tmp_path, a, channel_id=g, text="@c join", thread=f"T-{root['seq']}", mentions=[c], now=T0 + 3)
    assert "thread reply" in _texts(fold.channel_view(tmp_path, g, c)["entries"])


def test_also_main_reply_reaches_main(tmp_path):
    a, b, c, _ = _leads(tmp_path)
    g = send.open_group(tmp_path, a, "room", [a, b, c])["channel_id"]
    root = send.post(tmp_path, a, channel_id=g, text="root", now=T0)
    send.post(tmp_path, b, channel_id=g, text="conclusion", thread="new", root_seq=root["seq"],
              also_main=True, now=T0 + 1)
    assert "conclusion" in _texts(fold.channel_view(tmp_path, g, c, thread="main")["entries"])


# --------------------------------------------------------------------------- hops


def _pingpong(root, a, b, g, n, t=T0, step=5.0):
    out = []
    for i in range(n):
        who, other = (a, b) if i % 2 == 0 else (b, a)
        # each turn names the other Bot (cc), so each one would wake it
        out.append(send.post(root, who, channel_id=g, text=f"turn {i}", cc=[other], now=t + i * step))
    return out


def test_bots_may_talk_on_with_no_hop_hold_backstop_or_rate(tmp_path):
    """Mingwei 2026-11-30: no hop count. Red if a hop hold, a chain backstop, the sender
    bucket or the channel cool-down comes back: 60 fast turns between two Bots all go out."""
    a, b, c, _ = _leads(tmp_path)
    g = send.open_group(tmp_path, a, "room", [a, b, c])["channel_id"]
    res = _pingpong(tmp_path, a, b, g, 60, step=0.5)
    assert [r["status"] for r in res] == ["accepted"] * 60
    rows = ledger.read(tmp_path, fold.channel_file(g))
    assert not any(r["type"] in ("message/held", "alert/backstop", "channel/cooling") for r in rows)
    assert "turn 59" in _texts(fold.channel_view(tmp_path, g, c)["entries"])


# --------------------------------------------------------------------------- rates and caps


def test_duplicate_text_and_unsolicited_cap(tmp_path):
    a, b, c, d = _leads(tmp_path)
    g = send.open_group(tmp_path, a, "room", [a, b, c, d])["channel_id"]
    q = send.post(tmp_path, "owner", channel_id=g, text="anyone?", now=T0)
    assert send.post(tmp_path, a, channel_id=g, text="me", reply_to=q["seq"], now=T0 + 1)["status"] == "accepted"
    assert send.post(tmp_path, a, channel_id=g, text="me", now=T0 + 2)["reason"] == "duplicate_text"
    assert send.post(tmp_path, b, channel_id=g, text="me too", reply_to=q["seq"], now=T0 + 3)["status"] == "accepted"
    third = send.post(tmp_path, c, channel_id=g, text="and me", reply_to=q["seq"], now=T0 + 4)
    assert third["status"] == "redirected"
    assert "and me" not in _texts(fold.channel_view(tmp_path, g, "owner")["entries"])
    # round4 A-F2: one trace for the owner's card back, written once, waking nobody
    send.post(tmp_path, c, channel_id=g, text="and me again", reply_to=q["seq"], now=T0 + 5)
    traces = [x for x in fold.channel_view(tmp_path, g, "owner")["entries"] if x["type"] == "reply/redirected"]
    assert [(x["data"]["reply_to"], x["data"]["who"], x["data"]["answers_in_main"]) for x in traces] == [(q["seq"], c, 2)]
    assert all(i["type"] != "reply/redirected" for i in fold.unread(tmp_path, d))


def test_mention_cc_everyone_and_assignment_caps(tmp_path):
    leads = _leads(tmp_path, 6)
    a, b = leads[0], leads[1]
    g = send.open_group(tmp_path, a, "room", leads)["channel_id"]
    assert send.post(tmp_path, a, channel_id=g, text="x", mentions=leads[1:5], now=T0)["reason"] == "too_many_mentions"
    assert send.post(tmp_path, b, channel_id=g, text="all", everyone=True, now=T0)["reason"] == "everyone_not_allowed"
    assert send.post(tmp_path, a, channel_id=g, text="all 1", everyone=True, now=T0 + 1)["status"] == "accepted"
    assert send.post(tmp_path, a, channel_id=g, text="all 2", everyone=True, now=T0 + 2)["status"] == "accepted"
    assert send.post(tmp_path, a, channel_id=g, text="all 3", everyone=True, now=T0 + 3)["reason"] == "everyone_rate"
    outsider = identity.register(tmp_path, "chat-x", "outsider")
    assert send.post(tmp_path, a, channel_id=g, text="hey", mentions=[outsider], now=T0 + 4)["reason"] == "not_a_member"
    for i in range(6):
        ledger.append(tmp_path, fold.channel_file(g), "chain/reset", "bar_raiser:C-1", {"thread_id": None})
        assert send.post(tmp_path, a, channel_id=g, text=f"task {i}", mentions=[b], now=T0 + 10 + i * 40)["status"] == "accepted"
    ledger.append(tmp_path, fold.channel_file(g), "chain/reset", "bar_raiser:C-1", {"thread_id": None})
    assert send.post(tmp_path, a, channel_id=g, text="task 7", mentions=[b],
                     now=T0 + 400)["reason"] == "too_many_open_assignments"


def test_bar_raiser_reserved_mention(tmp_path):
    leads = _leads(tmp_path, 4)
    a, b, c, d = leads
    g = send.open_group(tmp_path, a, "room", leads)["channel_id"]
    # needs kind=request
    assert send.post(tmp_path, a, channel_id=g, text="help", mentions=["bar_raiser"],
                     now=T0)["reason"] == "bar_raiser_needs_request"
    # does not take one of the 3 @ slots and opens no assignment for it
    r = send.post(tmp_path, a, channel_id=g, text="stuck", kind="request",
                  mentions=["bar_raiser", b, c, d], now=T0 + 1)
    assert r["status"] == "accepted"
    row = [x for x in ledger.read(tmp_path, fold.channel_file(g)) if x["type"] == "message/posted"][-1]
    assert "bar_raiser" in row["data"]["mentions"]
    assignees = {x["to"] for x in fold.fold_channel(tmp_path, g)["assignments"].values()}
    assert assignees == {b, c, d}
    # other non-lead words are still refused; no bar raiser in a DM
    assert send.post(tmp_path, a, channel_id=g, text="x", kind="request", mentions=["secretary"],
                     now=T0 + 2)["reason"] == "not_a_member"
    assert send.post(tmp_path, a, to=b, text="x", kind="request", mentions=["bar_raiser"],
                     now=T0 + 3)["reason"] == "dm_main_only"


def test_closed_chain_refuses_until_owner_speaks(tmp_path):
    a, b, c, _ = _leads(tmp_path)
    g = send.open_group(tmp_path, a, "room", [a, b, c])["channel_id"]
    root = send.post(tmp_path, a, channel_id=g, text="root", now=T0)
    tid = f"T-{root['seq']}"
    send.post(tmp_path, b, channel_id=g, text="reply", thread="new", root_seq=root["seq"], now=T0 + 1)
    ledger.append(tmp_path, fold.channel_file(g), "chain/closed", "bar_raiser:C-1",
                  {"thread_id": tid, "root_seq": root["seq"], "case_id": "C-1"})
    r = send.post(tmp_path, a, channel_id=g, text="more", thread=tid, now=T0 + 50)
    assert r["status"] == "refused" and r["reason"] == "thread_closed" and "do not retry" in r["advice"]
    # an also_main reply from that thread is refused too; main itself stays open
    assert send.post(tmp_path, b, channel_id=g, text="to main", thread=tid, also_main=True,
                     now=T0 + 51)["reason"] == "thread_closed"
    assert send.post(tmp_path, c, channel_id=g, text="main is fine", now=T0 + 52)["status"] == "accepted"
    # the owner reopens by speaking in the thread
    assert send.post(tmp_path, "owner", channel_id=g, text="go on", thread=tid, now=T0 + 60)["status"] == "accepted"
    assert send.post(tmp_path, a, channel_id=g, text="more", thread=tid, now=T0 + 70)["status"] == "accepted"


def test_closed_main_chain(tmp_path):
    a, b, c, _ = _leads(tmp_path)
    g = send.open_group(tmp_path, a, "room", [a, b, c])["channel_id"]
    send.post(tmp_path, a, channel_id=g, text="x", now=T0)
    ledger.append(tmp_path, fold.channel_file(g), "chain/closed", "bar_raiser:C-1",
                  {"thread_id": None, "root_seq": 0, "case_id": "C-1"})
    assert send.post(tmp_path, b, channel_id=g, text="y", now=T0 + 40)["reason"] == "thread_closed"
    send.post(tmp_path, "owner", channel_id=g, text="new topic", now=T0 + 50)
    assert send.post(tmp_path, b, channel_id=g, text="y", now=T0 + 60)["status"] == "accepted"


def test_secretary_rows_in_member_log_are_not_messages(tmp_path):
    a, b, *_ = _leads(tmp_path, 2)
    mf = fold.member_file(b)
    ledger.append(tmp_path, mf, "secretary/requested", "app",
                  {"brief_id": "B-1", "lead_id": b, "nonce_sha256": "0" * 64, "pointers": [], "expires": T0})
    ledger.append(tmp_path, mf, "secretary/submitted", "secretary:B-1",
                  {"brief_id": "B-1", "brief": {"schema": "secretary.brief.v1", "groups": []},
                   "text": "LOOKS LIKE A MESSAGE"})
    assert fold.unread(tmp_path, b) == []
    assert wake.inbox_read(tmp_path, b)["items"] == []
    m = fold.fold_member(tmp_path, b)
    assert m["dues"] == [] and m["briefs"] == {} and m["acked"] == {}
    chans = {}
    assert wake.next_wake(b, m, [], chans, T0 + 9999) is None


def test_assignment_answer_rules(tmp_path):
    a, b, c, _ = _leads(tmp_path)
    g = send.open_group(tmp_path, a, "room", [a, b, c])["channel_id"]
    send.post(tmp_path, a, channel_id=g, text="@b do it", mentions=[b], now=T0)
    aid = next(iter(fold.fold_channel(tmp_path, g)["assignments"]))
    assert send.post(tmp_path, c, channel_id=g, text="mine", answers=aid, response="take",
                     now=T0 + 1)["reason"] == "not_your_assignment"
    assert send.post(tmp_path, b, channel_id=g, text="no", answers=aid, response="decline",
                     now=T0 + 2)["reason"] == "decline_needs_reason"
    assert send.post(tmp_path, b, channel_id=g, text="taking it", answers=aid, response="take",
                     now=T0 + 3)["status"] == "accepted"
    assert fold.fold_channel(tmp_path, g)["assignments"][aid]["state"] == "taken"
    assert fold.fold_member(tmp_path, b)["todos"][aid]["state"] == "claimed"


# --------------------------------------------------------------------------- budget and stop


def test_global_token_budget_stops(tmp_path, monkeypatch):
    monkeypatch.setattr(limits, "TOTAL_TOKENS_EST", 100_000)
    (a,) = _leads(tmp_path, 1)
    assert limits.charge_wake(tmp_path, a, now=T0) is True        # cold 96k
    assert limits.charge_wake(tmp_path, a, now=T0 + 10) is False  # hot 45k would cross 100k
    assert limits.stopped(tmp_path)
    rows = ledger.read(tmp_path, "control.jsonl")
    assert rows[-1]["data"]["limit"] == "total_tokens_est"


def test_no_hourly_or_per_bot_wake_cap(tmp_path):
    """Red if an hourly message/wake cap or the 12-per-Bot-hour cap comes back."""
    a, b = _leads(tmp_path, 2)
    assert all(limits.charge(tmp_path, "message", now=T0 + i) for i in range(300))
    assert all(limits.charge(tmp_path, "wake", lead_id=a, now=T0 + i) for i in range(40))
    assert not limits.stopped(tmp_path)


def test_staff_runs_charge_the_token_budget(tmp_path, monkeypatch):
    # red if a secretary or bar raiser run is free (the budget is the one spending stop)
    monkeypatch.setattr(limits, "TOTAL_TOKENS_EST", limits.SECRETARY_TOKENS + limits.BAR_RAISER_TOKENS)
    assert limits.charge(tmp_path, "secretary", now=T0)
    assert limits.charge(tmp_path, "bar_raiser", now=T0)
    assert limits.usage(tmp_path, now=T0)["totals"]["tokens"] == limits.SECRETARY_TOKENS + limits.BAR_RAISER_TOKENS
    assert limits.charge(tmp_path, "secretary", now=T0 + 1) is False
    assert limits.stop_reason(tmp_path) == "budget"


def test_budget_reset_clears_counts(tmp_path):
    (a,) = _leads(tmp_path, 1)
    assert limits.charge(tmp_path, "wake", lead_id=a, now=T0)
    limits.resume(tmp_path, reset_budget=True)
    u = limits.usage(tmp_path, now=T0 + 30)
    assert u["per_lead_hour"] == {} and u["hour"]["wake"] == 0 and u["totals"]["tokens"] == 0


def test_stopped_refuses_sends_and_resume_restores(tmp_path):
    a, b, *_ = _leads(tmp_path, 2)
    limits.stop(tmp_path, "owner")
    r = send.post(tmp_path, a, to=b, text="hello", now=T0)
    assert r["status"] == "refused" and r["reason"] == "stopped" and "do not retry" in r["advice"]
    assert limits.charge(tmp_path, "message") is False
    assert not [f for f in ledger.list_files(tmp_path, "channels")]
    limits.resume(tmp_path)
    assert send.post(tmp_path, a, to=b, text="hello", now=T0)["status"] == "accepted"


def test_budget_reset_on_resume(tmp_path, monkeypatch):
    monkeypatch.setattr(limits, "TOTAL_TOKENS_EST", limits.COLD_WAKE_TOKENS)
    (a,) = _leads(tmp_path, 1)
    assert limits.charge_wake(tmp_path, a, now=T0)
    assert not limits.charge_wake(tmp_path, a, now=T0 + 1000)
    limits.resume(tmp_path)
    assert not limits.charge_wake(tmp_path, a, now=T0 + 2000)  # still over the total
    limits.resume(tmp_path, reset_budget=True)
    assert limits.charge_wake(tmp_path, a, now=T0 + 3000)


def test_inbox_read_respects_visibility(tmp_path):
    a, b, c, _ = _leads(tmp_path)
    send.post(tmp_path, a, to=b, text="for b only", now=T0)
    assert wake.inbox_read(tmp_path, c)["items"] == []
    assert len(wake.inbox_read(tmp_path, b)["items"]) == 1
