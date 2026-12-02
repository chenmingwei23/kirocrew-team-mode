"""BASELINE.md problems 1-6 and the "Taking it." flood, one test each (eval of 2026-12-02)."""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path

import pytest

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

from teamapp import bar_raiser as br  # noqa: E402
from teamapp import fold, identity, ledger, send, wake  # noqa: E402

T0 = 1_000_000.0


class _Ctx:
    spawn = None
    data_dir = None


def _room(root, names=("Fern", "Moss", "Reed")):
    leads = [identity.register(root, f"chat-{n}", n) for n in names]
    g = send.open_group(root, leads[0], "room", leads, now=T0)["channel_id"]
    return leads, g


def _decide(root, lead, now):
    chans = {cid: fold.fold_channel(root, cid) for cid in fold.list_channels(root)}
    names = {lid: l["handle"] for lid, l in fold.directory(root)["leads"].items()}
    return wake.next_wake(lead, fold.fold_member(root, lead), fold.unread(root, lead), chans, now, names=names)


def _wake_and_read(root, lead, now):
    """Write the due next_wake decides and have the lead read its inbox (delivered)."""
    d = _decide(root, lead, now)
    ledger.append(root, fold.member_file(lead), "wake/due", "app", {**d, "brief_id": None}, now=now)
    wake.inbox_read(root, lead)
    return d


def _aid(root, g, to):
    return next(a for a, x in fold.fold_channel(root, g)["assignments"].items() if x["to"] == to)


# ------------------------------------------------------------------ 1: called by name


def test_a_bot_called_by_name_wakes_like_an_at_and_the_others_do_not():
    for text, want in [("Ivy, a policy question for you: ...", True), ("Hey Ivy: one thing", True),
                       ("Ivy and Oak, please check", True), ("Can you check this, Ivy?", True),
                       ("Ivy's list looks fine to me.", False), ("Today, Ivy said no.", False)]:
        assert wake.addressed(text, "Ivy") is want, text
    assert wake.addressed("Pike, write the poster", "Pike.bob")  # another owner's Bot


def test_named_owner_post_is_a_must_wake(tmp_path):
    (oak, ivy), g = _room(tmp_path, ("Oak", "Ivy"))
    send.post(tmp_path, "owner", channel_id=g, text="Ivy, can someone expense a first-class ticket?", now=T0)
    d = _decide(tmp_path, ivy, T0 + 1)
    assert d["reasons"] == ["named"] and any(r.startswith(wake.MUST_WAKE) for r in d["reasons"])
    assert _decide(tmp_path, oak, T0 + 1) is None  # Oak reads it later, in its batch


# ------------------------------------------------------------------ 2: only thanks


def test_thanks_only_words():
    assert wake.thanks_only("Thanks, that's perfect. That's all for today!")
    assert wake.thanks_only("谢谢大家，辛苦了！")
    assert not wake.thanks_only("Thanks! Can you also add the van?")
    assert not wake.thanks_only("Thanks, now book the van for 9:00.")


def test_a_thank_you_after_others_work_is_held_without_a_secretary_call(tmp_path):
    """s03: Ivy's unread held the @ to Oak and Oak's result too; only the thank-you is new."""
    (oak, ivy), g = _room(tmp_path, ("Oak", "Ivy"))
    send.post(tmp_path, "owner", channel_id=g, text="@Oak list the tasks", mentions=[oak], now=T0)
    _wake_and_read(tmp_path, oak, T0 + 1)
    aid = _aid(tmp_path, g, oak)
    send.post(tmp_path, oak, channel_id=g, text="Dana: chairs", answers=aid, response="result", now=T0 + 10)
    send.post(tmp_path, "owner", channel_id=g, text="Thanks, that's perfect. That's all for today!", now=T0 + 80)
    d = _decide(tmp_path, ivy, T0 + 81)
    assert d["reasons"] == ["owner"] and len(d["trigger"]) == 1  # what is new: the thank-you alone
    ledger.append(tmp_path, "control.jsonl", "app/started", "app", {}, now=T0)
    did = asyncio.run(wake.tick(_Ctx(), tmp_path, now=T0 + 82))
    assert did["dues"] == []
    skips = fold.fold_member(tmp_path, ivy)["skips"]
    assert [s["reason"] for s in skips] == ["thanks_only"]


# ------------------------------------------------------------------ 3: no batch after the work


def test_nothing_new_from_anyone_since_the_last_wake_starts_no_batch(tmp_path):
    (fern, moss), g = _room(tmp_path, ("Fern", "Moss"))
    send.post(tmp_path, "owner", channel_id=g, text="@Fern a", mentions=[fern], now=T0)
    _wake_and_read(tmp_path, fern, T0 + 1)
    aid = _aid(tmp_path, g, fern)
    send.post(tmp_path, fern, channel_id=g, text="Taking it.", answers=aid, response="take", now=T0 + 5)
    send.post(tmp_path, fern, channel_id=g, text="part a", answers=aid, response="result", now=T0 + 20)
    ledger.append(tmp_path, fold.channel_file(g), "message/posted", "bar_raiser:C-1",
                  {"msg_id": "M-br", "thread_id": None, "kind": "system", "text": "Bar raiser: go on.",
                   "mentions": [], "cc": [], "everyone": False, "also_main": False, "reply_to": None,
                   "answers": None, "chain": None}, now=T0 + 30)
    # only its own posts, a bar raiser line and state rows since Fern woke: no batch, ever
    assert _decide(tmp_path, fern, T0 + 5000) is None


def test_a_person_message_without_an_at_still_batch_wakes_every_bot(tmp_path):
    """RFC: every Bot reads the main room and decides itself whether to answer."""
    (fern, moss), g = _room(tmp_path, ("Fern", "Moss"))
    send.post(tmp_path, "owner", channel_id=g, text="@Fern a", mentions=[fern], now=T0)
    assert _decide(tmp_path, moss, T0 + 1) is None  # not at once: the @ is Fern's
    d = _decide(tmp_path, moss, T0 + wake.BATCH_WINDOW_SECS + wake.BATCH_OFFSET_MAX)
    assert d["reasons"] == ["batch"]
    send.post(tmp_path, fern, channel_id=g, text="Moss, any idea on numbers?", now=T0 + 1)  # named: at once
    assert _decide(tmp_path, moss, T0 + 2)["reasons"] == ["named"]


# ------------------------------------------------------------------ 4: wake the waiter at once


def test_the_bot_waiting_for_the_others_wakes_with_the_last_result(tmp_path):
    (fern, moss, reed), g = _room(tmp_path)
    send.post(tmp_path, "owner", channel_id=g, text="@Fern a @Moss b @Reed review once both are in",
              mentions=[fern, moss, reed], now=T0)
    for lead in (fern, moss, reed):
        _wake_and_read(tmp_path, lead, T0 + 1)
    send.post(tmp_path, fern, channel_id=g, text="part a", answers=_aid(tmp_path, g, fern),
              response="result", now=T0 + 20)
    assert _decide(tmp_path, reed, T0 + 21) is None  # Moss still owes a part
    send.post(tmp_path, moss, channel_id=g, text="part b", answers=_aid(tmp_path, g, moss),
              response="result", now=T0 + 40)
    d = _decide(tmp_path, reed, T0 + 41)
    assert d["reasons"] == [f"waited:{_aid(tmp_path, g, reed)}"]


@pytest.mark.parametrize("reason", ["Waiting for Pike's invite.", ""])
def test_the_bot_waiting_on_one_named_bot_wakes_with_its_result_past_the_secretary(tmp_path, reason):
    """SUMMARY problem 5: Iris took "once Pike's invite is in, check it"; Pike's invite came
    while Sage still owed a part, the batch went to the secretary, it said not_for_me and
    Iris never woke. Its take reason, or its own part of the request, names Pike."""
    (fern, pike, iris, sage), g = _room(tmp_path, ("Fern", "Pike", "Iris", "Sage"))
    send.post(tmp_path, "owner", channel_id=g, mentions=[fern, pike], now=T0,
              text="@Fern the time plan. @Pike the invite.")
    send.post(tmp_path, "owner", channel_id=g, mentions=[iris, sage], now=T0,
              text="@Iris once Pike's invite is in, check it. @Sage wait until the other parts are in, then sum up.")
    for lead in (fern, pike, iris, sage):
        _wake_and_read(tmp_path, lead, T0 + 1)
    send.post(tmp_path, iris, channel_id=g, text="Taking it.", answers=_aid(tmp_path, g, iris),
              response="take", reason=reason, now=T0 + 5)
    send.post(tmp_path, sage, channel_id=g, text="Taking it.", answers=_aid(tmp_path, g, sage),
              response="take", reason="Waiting on Fern, Iris and Pike.", now=T0 + 5)
    send.post(tmp_path, fern, channel_id=g, text="plan", answers=_aid(tmp_path, g, fern),
              response="result", now=T0 + 20)
    assert _decide(tmp_path, iris, T0 + 21) is None  # Fern's part is not what Iris waits for
    send.post(tmp_path, pike, channel_id=g, text="invite", answers=_aid(tmp_path, g, pike),
              response="result", now=T0 + 40)
    d = _decide(tmp_path, iris, T0 + 41)
    assert d["reasons"] == [f"waited:{_aid(tmp_path, g, iris)}"]
    assert any(r.startswith(wake.MUST_WAKE) for r in d["reasons"])  # the secretary may not skip it
    assert _decide(tmp_path, sage, T0 + 41) is None  # Sage still waits on Iris


def test_no_waiter_wake_while_its_last_wake_is_still_on_the_way(tmp_path):
    (fern, reed), g = _room(tmp_path, ("Fern", "Reed"))
    send.post(tmp_path, "owner", channel_id=g, text="@Fern a @Reed review", mentions=[fern, reed], now=T0)
    _wake_and_read(tmp_path, fern, T0 + 1)
    d = _decide(tmp_path, reed, T0 + 1)
    ledger.append(tmp_path, fold.member_file(reed), "wake/due", "app", {**d, "brief_id": None}, now=T0 + 1)
    send.post(tmp_path, fern, channel_id=g, text="part a", answers=_aid(tmp_path, g, fern),
              response="result", now=T0 + 20)
    assert _decide(tmp_path, reed, T0 + 21) is None  # the pending wake reads it anyway


# ------------------------------------------------------------------ "Taking it."


def test_a_take_moves_the_card_and_posts_nothing(tmp_path):
    (fern, moss), g = _room(tmp_path, ("Fern", "Moss"))
    send.post(tmp_path, "owner", channel_id=g, text="@Fern a", mentions=[fern], now=T0)
    aid = _aid(tmp_path, g, fern)
    before = len(fold.fold_channel(tmp_path, g)["messages"])
    res = send.post(tmp_path, fern, channel_id=g, text="Taking it.", answers=aid, response="take",
                    client_id="c1", now=T0 + 5)
    assert res["status"] == "accepted" and res["taken"]
    ch = fold.fold_channel(tmp_path, g)
    assert len(ch["messages"]) == before and ch["assignments"][aid]["state"] == "taken"
    assert fold.fold_member(tmp_path, fern)["todos"][aid]["state"] == "claimed"
    again = send.post(tmp_path, fern, channel_id=g, text="Taking it.", answers=aid, response="take",
                      client_id="c1", now=T0 + 6)
    assert again["duplicate"] and again["taken"]  # a resend after a lost reply is not refused
    assert send.post(tmp_path, fern, channel_id=g, text="done", answers=aid, response="result",
                     now=T0 + 7)["status"] == "accepted"


# ------------------------------------------------------------------ 5: a room that wound up


def test_a_room_with_no_bots_marks_nothing_late_and_its_open_case_is_closed_quietly(tmp_path):
    (fern, moss), g = _room(tmp_path, ("Fern", "Moss"))
    send.post(tmp_path, "owner", channel_id=g, text="@Fern a", mentions=[fern], now=T0)
    send.change_members(tmp_path, g, [], [fern, moss])
    assert wake.check_unanswered(tmp_path, T0 + wake.ANSWER_SECS + 5) == 0
    ledger.append(tmp_path, br.CASES, "bar_raiser/summoned", "app", {
        "case_id": "C-1", "channel_id": g, "thread_id": None, "root_seq": 0, "triggers": [{"key": "k"}],
        "since_human_seq": 0, "continues_left": 1, "exhausted": False, "deadline": T0 + 600})
    assert br.drop_open(tmp_path, g) == 1
    br.apply_due(tmp_path, T0 + 10_000)
    case = br.cases_state(tmp_path, g)["C-1"]
    assert case["defaulted"]["reason"] == "room_over" and case["applied"]
    assert not [r for r in ledger.read(tmp_path, fold.channel_file(g)) if str(r["by"]).startswith("bar_raiser")]


# ------------------------------------------------------------------ 6: six Bots at work


def test_six_bots_doing_their_parts_open_no_case(tmp_path):
    leads, g = _room(tmp_path, ("Fern", "Moss", "Reed", "Pike", "Sage", "Wren"))
    for n in range(3):
        send.post(tmp_path, "owner", channel_id=g, text=f"parts {n}", mentions=leads[2 * n:2 * n + 2], now=T0 + n)
    for i, lead in enumerate(leads):
        aid = _aid(tmp_path, g, lead)
        send.post(tmp_path, lead, channel_id=g, text="Taking it.", answers=aid, response="take", now=T0 + 2 + i)
        send.post(tmp_path, lead, channel_id=g, text=["Tables first.", "Is 10:00 firm?", "Using the hall map.",
                                                       "Budget is tight.", "Two volunteers per stand.",
                                                       "Poster goes up Monday."][i], now=T0 + 10 + i)
        send.post(tmp_path, lead, channel_id=g, text=f"result {i}", answers=aid, response="result", now=T0 + 20 + i)
    assert br.detect(tmp_path, g, T0 + 60) == []
    assert br.round_bar(6, 0) == 12 and br.round_bar(2, 0) == br.ROUND_BOT_MESSAGES


# ------------------------------------------------------------------ prompt worker asks


def test_the_secretary_input_names_the_bot_it_works_for(tmp_path):
    """A secretary that sees "Ivy, a question" must know whether it works for Ivy."""
    from teamapp import secretary

    (oak, ivy), g = _room(tmp_path, ("Oak", "Ivy"))
    seq = send.post(tmp_path, "owner", channel_id=g, text="Ivy, a question", now=T0)["seq"]
    inp = secretary.build_input(tmp_path, ivy, [[g, seq]])
    assert inp["me"] == {"name": "Ivy", "aliases": []}
    remote = identity.register(tmp_path, "chat-x", "Pike.bob")
    assert secretary.build_input(tmp_path, remote, [])["me"] == {"name": "Pike.bob", "aliases": ["Pike"]}


def test_a_continue_ruling_posts_nothing_in_the_room(tmp_path):
    (fern, moss), g = _room(tmp_path, ("Fern", "Moss"))
    ledger.append(tmp_path, br.CASES, "bar_raiser/summoned", "app", {
        "case_id": "C-2", "channel_id": g, "thread_id": None, "root_seq": 0, "triggers": [{"key": "k"}],
        "since_human_seq": 0, "continues_left": 1, "exhausted": False, "deadline": T0 + 600})
    ledger.append(tmp_path, br.CASES, "bar_raiser/acted", "bar_raiser:C-2",
                  {"case_id": "C-2", "action": "continue", "args": {}})
    before = len(fold.fold_channel(tmp_path, g)["messages"])
    br.apply_due(tmp_path, T0 + 1)
    rows = ledger.read(tmp_path, fold.channel_file(g))
    assert rows[-1]["type"] == "chain/reset" and len(fold.fold_channel(tmp_path, g)["messages"]) == before
    assert br.cases_state(tmp_path, g)["C-2"]["applied"]
