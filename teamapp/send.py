"""Admission for every write a lead or the owner makes: messages, groups, relay notes.

One function per action. Each holds ``ledger.transaction(root)`` across its checks
and its writes, so a limit is checked and charged in the same critical section.

Results are ``{status: accepted|held|refused|redirected, ...}``. ``held`` and
``refused`` always carry ``advice = "do not retry; end this turn"``. A refused send
writes nothing and spends nothing; a redirected one spends nothing and writes only a
``reply/redirected`` trace (once per message and lead) for the owner's card back.
"""

from __future__ import annotations

import hashlib
import re
import secrets
import time
from pathlib import Path

from . import decisions, fold, identity, ledger, limits, shared_rules
from . import files as attach

OWNER = fold.OWNER
CONTROL = limits.CONTROL
BAR_RAISER = "bar_raiser"
#: A sender's own key for one message, so a resend after a network error is not a second
#: message: the same (sender, client_id) in one channel is admitted once (pi's requestId).
CLIENT_ID_RE = re.compile(r"^[A-Za-z0-9_.:-]{1,64}$")


def _sent_before(rows: list[dict], by: str, client_id: str | None) -> dict | None:
    """The ``message/posted`` (or, for a take, ``assignment/taken``) row ``by`` already
    wrote with this ``client_id``, if any."""
    if client_id is None:
        return None
    return next((r for r in rows if r["type"] in ("message/posted", "assignment/taken") and r["by"] == by
                 and (r.get("data") or {}).get("client_id") == client_id), None)


def _closed(rows: list[dict], timeline: str) -> bool:
    """A ``chain/closed`` in ``timeline`` with no person's message there after it."""
    closed = reopened = 0
    for row in rows:
        d = row["data"]
        if row["type"] == "chain/closed" and fold.timeline_key(d.get("thread_id")) == timeline:
            closed = row["seq"]
        elif row["type"] == "message/posted" and limits.is_person(row["by"]) and (
                fold.timeline_key(d.get("thread_id")) == timeline
                or (timeline == "main" and d.get("also_main"))):
            reopened = row["seq"]
    return closed > reopened


def take_binding(ch: dict, a: dict) -> dict:
    """What an ``@`` take is bound to (the same shape as an approval): the assignment
    message's seq, a hash of what was asked, and which ask of this pair in this
    timeline it is. Messages are append-only, so a changed ask is a new assignment
    with a new id and ``attempt + 1``; a take answers one assignment once."""
    from . import approval

    msg = next((m for m in ch["messages"].values() if m["seq"] == a["msg_seq"]), {})
    attempt = sum(1 for x in ch["assignments"].values()
                  if x["from"] == a["from"] and x["to"] == a["to"] and x["thread_id"] == a["thread_id"]
                  and x["msg_seq"] <= a["msg_seq"])
    content = {"from": a["from"], "to": a["to"], "thread_id": a["thread_id"], "text_sha16": msg.get("digest")}
    return approval.bind(a["msg_seq"], content, attempt)


def _refused(reason: str, **extra) -> dict:
    return {"status": "refused", "reason": reason, "advice": limits.ADVICE_STOP, **extra}


def _new_id(prefix: str) -> str:
    return f"{prefix}-{secrets.token_hex(4)}"


def _by(sender: str) -> str:
    return OWNER if sender == OWNER else f"lead:{sender}"


def _ids(value, field: str) -> list[str]:
    if value is None:
        return []
    if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
        raise ValueError(field)
    return list(dict.fromkeys(value))


# --------------------------------------------------------------------------- channels


def _find_dm(root: Path, a: str, b: str) -> str | None:
    want = sorted([a, b])
    for cid in fold.list_channels(root):
        if not cid.startswith("D-"):
            continue
        ch = fold.fold_channel(root, cid)
        parties = sorted(ch["members"] + ch["people"])
        if parties == want:
            return cid
    return None


def _assignment_home(root: Path, assignment_id: str) -> tuple[str, str | None] | None:
    """(channel_id, thread_id) of the channel that holds ``assignment_id``, or None."""
    for cid in fold.list_channels(root):
        a = fold.fold_channel(root, cid)["assignments"].get(assignment_id)
        if a is not None:
            return cid, a["thread_id"]
    return None


def _open_dm(root: Path, sender: str, to: str, now: float) -> tuple[str | None, dict | None]:
    leads = identity.active_leads(root)
    if to != OWNER and to not in leads:
        # Inbox items name the sender by handle (wake._wrap "from"), so a lead answering a DM
        # naturally passes to=<handle>; map an active lead's handle to its lead_id.
        to = next((lid for lid, l in leads.items() if l.get("handle") == to), to)
    if to != OWNER and to not in leads:
        return None, _refused("not_a_lead")
    if sender != OWNER and sender not in leads:
        return None, _refused("not_a_lead")
    if "remote" in (leads.get(to, {}).get("kind"), leads.get(sender, {}).get("kind")):
        return None, _refused("remote_dm", advice="DMs across owners are not in phase 1; write in the shared group")
    if to == sender:
        return None, _refused("dm_self")
    cid = _find_dm(root, sender, to)
    if cid:
        return cid, None
    cid = _new_id("D")
    members = [p for p in (sender, to) if p != OWNER]
    people = [OWNER] if OWNER in (sender, to) else []
    ledger.append(root, fold.channel_file(cid), "channel/opened", _by(sender),
                  {"kind": "dm", "title": "", "members": members, "people": people,
                   "creator": sender, "managers": [], "bar_raiser": "default"}, now=now)
    return cid, None


def open_group(root: Path, creator: str, title: str, members: list[str],
               managers: list[str] | None = None, now: float | None = None) -> dict:
    """``creator`` is a lead id or ``"owner"``. A lead creator is always a member."""
    now = time.time() if now is None else now
    if not isinstance(title, str) or not (1 <= len(title.strip()) <= 80):
        return _refused("bad_title")
    try:
        members = _ids(members, "members")
        managers = _ids(managers, "managers")
    except ValueError as exc:
        return _refused(f"bad_{exc}")
    with ledger.transaction(root):
        if limits.stopped(root):
            return _refused("stopped")
        leads = identity.active_leads(root)
        if creator != OWNER:
            if creator not in leads:
                return _refused("not_a_lead")
            if creator not in members:
                members.insert(0, creator)
        if any(m not in leads for m in members) or any(m not in members for m in managers):
            return _refused("not_a_lead")
        if any(leads[m].get("kind") == "remote" for m in members):
            return _refused("remote_lead_needs_invite")
        # the owner is in the room too, so the owner may open one before picking Bots (simple.py)
        low = 0 if creator == OWNER else limits.GROUP_MIN
        if not (low <= len(members) <= limits.GROUP_MAX):
            return _refused("group_size", limit=f"{limits.GROUP_MIN}-{limits.GROUP_MAX} leads")
        # Opening the same group twice reuses it (agent-org-chart PROTOCOL.md "created vs reused").
        same = reusable_group(root, title, members)
        if same:
            return {"status": "accepted", "channel_id": same, "created": [], "reused": [same]}
        cid = _new_id("G")
        # Opening a group writes no inbox row, so it wakes nobody; the first message does.
        ledger.append(root, fold.channel_file(cid), "channel/opened", _by(creator),
                      {"kind": "group", "title": title.strip(), "members": members, "people": [OWNER],
                       "creator": creator, "managers": managers, "bar_raiser": "default"}, now=now)
        return {"status": "accepted", "channel_id": cid, "created": [cid], "reused": []}


def reusable_group(root: Path, title: str, members: list[str]) -> str | None:
    """An open group with the same title (case and spaces ignored) and the same members."""
    want = (" ".join(title.split()).casefold(), sorted(members))
    for cid in fold.list_channels(root):
        if not cid.startswith("G-"):
            continue
        ch = fold.fold_channel(root, cid)
        if not ch.get("closed") and (" ".join(ch["title"].split()).casefold(), sorted(ch["members"])) == want:
            return cid
    return None


def change_members(root: Path, channel_id: str, add: list[str], remove: list[str],
                   by: str = OWNER) -> dict:
    """Owner (or a manager lead) adds or removes group members."""
    try:
        add, remove = _ids(add, "add"), _ids(remove, "remove")
    except ValueError as exc:
        return _refused(f"bad_{exc}")
    if not isinstance(channel_id, str) or not channel_id.startswith("G-"):
        return _refused("not_a_group")
    with ledger.transaction(root):
        try:
            ch = fold.fold_channel(root, channel_id)
        except ledger.LedgerError:
            return _refused("no_such_channel")
        if not ch["kind"]:
            return _refused("no_such_channel")
        if ch.get("closed"):
            return _refused("group_closed")
        if by != OWNER and by not in ch["managers"]:
            return _refused("not_allowed")
        if ledger.is_mirror(root, fold.channel_file(channel_id)):
            return _refused("remote_group", advice="another owner hosts this group")
        leads = identity.active_leads(root)
        final = [m for m in ch["members"] if m not in remove] + [a for a in add if a not in ch["members"]]
        if any(a not in leads for a in add):
            return _refused("not_a_lead")
        if any(leads[a].get("kind") == "remote" for a in add):
            return _refused("remote_lead_needs_invite")
        if not ((0 if by == OWNER else limits.GROUP_MIN) <= len(final) <= limits.GROUP_MAX):
            return _refused("group_size", limit=f"{limits.GROUP_MIN}-{limits.GROUP_MAX} leads")
        rows = [(fold.channel_file(channel_id), "member/added", _by(by), {"who": a, "by": by})
                for a in add if a not in ch["members"]]
        rows += [(fold.channel_file(channel_id), "member/left", _by(by), {"who": r, "by": by})
                 for r in remove if r in ch["members"]]
        if rows:
            ledger.append_many(root, rows)  # member/added is no inbox row: adding wakes nobody
        return {"status": "accepted", "members": final,
                # created/reused name the group only; members are existing leads, never created here
                "added": [a for a in add if a not in ch["members"]],
                "already_members": [a for a in add if a in ch["members"]]}


# --------------------------------------------------------------------------- send


def _segment_root(rows: list[dict], channel: dict, thread_id: str | None) -> int:
    """Seq where the current chain segment of a timeline starts (B keys cases on it)."""
    tl = fold.timeline_key(thread_id)
    start = channel["threads"][thread_id]["root_seq"] if thread_id else 0
    return max(start, limits._reset_seq(rows, channel, tl))


def post(root: Path, sender: str, *, text: str, channel_id: str | None = None, to: str | None = None,
         thread: str | None = "main", root_seq: int | None = None, also_main: bool = False,
         mentions: list[str] | None = None, cc: list[str] | None = None, everyone: bool = False,
         answers: str | None = None, response: str | None = None, reason: str | None = None,
         reply_to: int | None = None, kind: str = "message", now: float | None = None,
         client_id: str | None = None, files: list[dict] | None = None) -> dict:
    """Admit one message from ``sender`` (a lead id, or ``"owner"``).

    ``client_id`` (optional, the sender's own key) makes a resend safe: the same sender
    and ``client_id`` in one channel is admitted once, checked under the same lock as
    the write, and the resend gets the first message back with ``duplicate=True``.

    ``files`` are Kiro Space pointers (``files.py``), already uploaded: checked here,
    stored on the message, never fetched."""
    now = time.time() if now is None else now
    is_owner = sender == OWNER
    if client_id is not None and not (isinstance(client_id, str) and CLIENT_ID_RE.match(client_id)):
        return _refused("bad_client_id", advice="client_id is 1-64 letters, digits or . _ : -; "
                                                "fix the arguments and call again")
    try:
        files = attach.check_pointers(files)
    except attach.FileError as exc:
        return _refused(exc.code, **exc.extra)
    if files and (kind == "notice" or response in ("take", "decline", "ask", "no_result")):
        return _refused("files_need_result", advice="attach files to a result or a plain message; "
                                                    "fix the arguments and call again")
    if not isinstance(text, str) or not text.strip():
        return _refused("empty_text")
    if len(text) > limits.MAX_TEXT:
        return _refused("text_too_long", limit=limits.MAX_TEXT)
    if kind not in ("message", "request", "reply", "notice"):
        return _refused("bad_kind")
    # a notice ("I am missing X") goes to briefs only: it names nobody and answers nothing
    if kind == "notice" and (mentions or cc or everyone or answers is not None):
        return _refused("notice_names_nobody",
                        advice="a notice cannot @, cc, @everyone or answer; @ someone with a normal message "
                               "to ask them; fix the arguments and call again")
    try:
        mentions, cc = _ids(mentions, "mentions"), _ids(cc, "cc")
    except ValueError as exc:
        return _refused(f"bad_{exc}")
    # Inbox and directory name leads by handle, so a lead naturally @s "Uma"; map an active
    # lead's handle to its lead_id, as _open_dm does for to=<handle>.
    by_handle = {l.get("handle"): lid for lid, l in identity.active_leads(root).items() if l.get("handle")}
    mentions = [by_handle.get(m, m) for m in mentions]
    cc = [by_handle.get(m, m) for m in cc]
    # "bar_raiser" is a reserved word, not a lead: it asks for the room's bar raiser
    # (B's `requested` trigger reads it), opens no assignment and takes no @ slot.
    summon_br = BAR_RAISER in mentions
    mentions = [m for m in mentions if m != BAR_RAISER]
    if summon_br and kind != "request":
        return _refused("bar_raiser_needs_request")
    if len(mentions) > limits.MAX_MENTIONS:
        return _refused("too_many_mentions", limit=limits.MAX_MENTIONS)
    if len(cc) > limits.MAX_CC:
        return _refused("too_many_cc", limit=limits.MAX_CC)
    if sender in mentions or sender in cc:
        return _refused("self_mention")
    if (channel_id is None) == (to is None):
        return _refused("need_channel_or_to")
    if isinstance(channel_id, str) and channel_id.startswith("G-") \
            and ledger.is_mirror(root, fold.channel_file(channel_id)):
        return _post_to_hub(root, sender, channel_id, text=text, thread=thread, root_seq=root_seq,
                            also_main=also_main, mentions=mentions, cc=cc, everyone=everyone, answers=answers,
                            response=response, reason=reason, reply_to=reply_to, kind=kind, summon_br=summon_br,
                            client_id=client_id, files=files)

    with ledger.transaction(root):
        if limits.stopped(root):
            return _refused("stopped")
        if not is_owner and sender not in identity.active_leads(root):
            return _refused("not_a_lead")
        if to is not None and isinstance(answers, str):
            # an answer to an @ belongs where the @ is, even when the lead sends it as a DM
            home = _assignment_home(root, answers)
            if home is not None:
                channel_id, to, thread = home[0], None, home[1] or "main"
        if to is not None:
            if thread not in (None, "main") or mentions or cc or everyone or summon_br:
                return _refused("dm_main_only")
            channel_id, err = _open_dm(root, sender, to, now)
            if err:
                return err
        file = fold.channel_file(channel_id)
        try:
            rows = ledger.read(root, file)
        except ledger.LedgerError:
            return _refused("no_such_channel")
        ch = fold.fold_channel(root, channel_id, rows)
        if not ch["kind"]:
            return _refused("no_such_channel")
        prev = _sent_before(rows, _by(sender), client_id)
        if prev is not None and prev["type"] == "assignment/taken":
            return {"status": "accepted", "duplicate": True, "taken": True, "seq": prev["seq"],
                    "channel_id": channel_id, "assignment_id": prev["data"]["assignment_id"]}
        if prev is not None:  # a resend: same answer as the first time, nothing written or spent
            return {"status": "accepted", "duplicate": True, "msg_id": prev["data"]["msg_id"],
                    "seq": prev["seq"], "channel_id": channel_id, "thread_id": prev["data"].get("thread_id")}
        if ch.get("closed"):
            return _refused("group_closed")
        if not is_owner and sender not in ch["members"]:
            return _refused("not_a_member")
        # a group another owner shares (shared_rules.py, after Joe's plan v3)
        ask_human = False
        if ch.get("shared"):
            mark = "" if is_owner else shared_rules.marker(text)
            if mark == "pass":
                return {"status": "accepted", "passed": True, "advice": "nothing was posted; end this turn"}
            if not is_owner:
                # an answer to an @ (take / result) is not held back: the @ itself was counted
                tl = thread if isinstance(thread, str) and thread.startswith("T-") else None
                why = "" if answers is not None else shared_rules.refusal(rows, now, tl)
                if why:
                    return _refused(why, advice="a person must speak in this group first; end this turn")
            text = shared_rules.clean(text)
            if not text:
                return _refused("empty_text")
            if mark == "ask_human":
                ask_human = True
                text += f"\n\nWaiting for {_asker_name(root, ch, sender, answers)}."
        if ch["kind"] == "dm" and (thread not in (None, "main") or mentions or cc or everyone or summon_br):
            return _refused("dm_main_only")
        out_rows: list[tuple[str, str, str, dict]] = []
        by = _by(sender)

        # --- timeline
        thread_id: str | None = None
        if thread == "new":
            if not isinstance(root_seq, int):
                return _refused("root_seq_required")
            root_msg = next((m for m in ch["messages"].values() if m["seq"] == root_seq), None)
            if root_msg is None or root_msg["thread_id"] is not None:
                return _refused("bad_root_seq")
            thread_id = f"T-{root_seq}"
            if thread_id not in ch["threads"]:
                out_rows.append((file, "thread/opened", by,
                                 {"thread_id": thread_id, "root_seq": root_seq, "opener": sender}))
                out_rows.append((file, "thread/member_added", "app",
                                 {"thread_id": thread_id, "who": root_msg["by"], "via": "root"}))
                if sender != root_msg["by"]:
                    out_rows.append((file, "thread/member_added", "app",
                                     {"thread_id": thread_id, "who": sender, "via": "post"}))
            elif not is_owner and sender not in ch["threads"][thread_id]["participants"]:
                return _refused("not_a_participant")
        elif thread not in (None, "main"):
            if thread not in ch["threads"]:
                return _refused("no_such_thread")
            thread_id = thread
            if sender not in ch["threads"][thread_id]["participants"]:
                if not is_owner:
                    return _refused("not_a_participant")
                out_rows.append((file, "thread/member_added", "app",
                                 {"thread_id": thread_id, "who": OWNER, "via": "post"}))
        # a meeting thread has a floor: leads speak there only with a granted turn
        if not is_owner and thread_id in ch["threads"] and ch["threads"][thread_id].get("mode") == "meeting":
            return _refused("meeting_thread", advice="speak in a meeting only with team_meeting_speak and your "
                                                     "turn_id; end this turn")
        if also_main and thread_id is None:
            also_main = False
        participants = set(ch["threads"][thread_id]["participants"]) if thread_id in ch["threads"] else set()
        if thread_id and thread_id not in ch["threads"]:
            participants |= {sender, next(m["by"] for m in ch["messages"].values() if m["seq"] == root_seq)}

        # --- mentions, cc
        for who in mentions + cc:
            if who == OWNER:
                return _refused("cannot_assign_person")
            if who not in ch["members"]:
                return _refused("not_a_member", who=who)
        if not is_owner:
            for who in mentions:
                open_pair = sum(1 for a in ch["assignments"].values()
                                if a["from"] == sender and a["to"] == who and a["state"] in ("open", "asked"))
                if open_pair >= limits.MAX_OPEN_ASSIGN_PAIR:
                    return _refused("too_many_open_assignments", limit=limits.MAX_OPEN_ASSIGN_PAIR,
                                    advice="wait for answers")

        # --- @everyone
        if everyone:
            if thread_id is not None:
                return _refused("everyone_main_only")
            if not is_owner and sender != ch["creator"] and sender not in ch["managers"]:
                return _refused("everyone_not_allowed")
            hour = [m for m in ch["messages"].values() if m["everyone"] and now - m["ts"] < 3600]
            if len(hour) >= limits.EVERYONE_PER_GROUP_HOUR:
                return _refused("everyone_rate", limit=limits.EVERYONE_PER_GROUP_HOUR)
            if not is_owner and sum(1 for m in hour if m["by"] == sender) >= limits.EVERYONE_PER_SENDER_HOUR:
                return _refused("everyone_rate", limit=limits.EVERYONE_PER_SENDER_HOUR)

        # --- answers
        answer = None
        if answers is not None:
            a = ch["assignments"].get(answers)
            if a is None:
                return _refused("no_such_assignment")
            if a["to"] != sender:
                return _refused("not_your_assignment")
            if response not in ("take", "decline", "ask", "result", "no_result"):
                return _refused("bad_response")
            # ack step (take/decline/ask) while open or asked; result step also after a take
            allowed = ("open", "asked", "taken") if response in ("result", "no_result") else ("open", "asked")
            if a["state"] not in allowed:
                return _refused("assignment_taken" if a["state"] == "taken" else "assignment_closed",
                                **({"advice": "you already took it; send response result or no_result "
                                              "when done; fix the arguments and call again"}
                                   if a["state"] == "taken" else {}))
            if response == "decline" and (not isinstance(reason, str) or len(reason.strip()) < 8):
                return _refused("decline_needs_reason")
            answer = {"assignment_id": answers, "response": response, "reason": reason or ""}
            if response == "take":
                answer["binding"] = take_binding(ch, a)
                # A take only turns the task card to "In progress": it posts no message, so the
                # room keeps only words with content (BASELINE: half the Bot posts were
                # "Taking it."). The assigner still reads the assignment/taken row.
                if not is_owner and _closed(rows, fold.timeline_key(a["thread_id"])):
                    return _refused("thread_closed")
                row = {"assignment_id": answers, "reason": answer["reason"], "binding": answer["binding"],
                       **({"client_id": client_id} if client_id is not None else {})}
                seqs = ledger.append_many(root, [
                    (file, "assignment/taken", _by(sender), row),
                    (fold.member_file(sender), "todo/updated", "app", {"assignment_id": answers, "state": "claimed"}),
                ], now=now)
                return {"status": "accepted", "taken": True, "seq": seqs[0], "channel_id": channel_id,
                        "assignment_id": answers,
                        "advice": "taken: the task card shows it, nothing was posted; do the work, then send "
                                  "response result (or no_result) with answers set to this assignment"}

        # --- reply_to
        reply_msg = None
        if reply_to is not None:
            reply_msg = next((m for m in ch["messages"].values() if m["seq"] == reply_to), None)
            if reply_msg is None:
                return _refused("bad_reply_to")

        digest = hashlib.sha256(text.encode()).hexdigest()[:16]
        hold_reason = ""
        timelines = [fold.timeline_key(thread_id)] + (["main"] if also_main else [])
        hops = 0  # kept in the row for older readers; nothing counts hops any more
        br_resets = sum(1 for r in rows if r["type"] == "chain/reset"
                        and (r["data"].get("thread_id") or "main") == timelines[0])
        if not is_owner:
            # a chain the bar raiser closed stays closed until the owner speaks there
            if any(_closed(rows, tl) for tl in timelines):
                return _refused("thread_closed")
            # unsolicited replies in main
            if reply_msg is not None and thread_id is None and reply_msg["thread_id"] is None \
                    and sender not in reply_msg["mentions"]:
                unsolicited = sum(1 for m in ch["messages"].values()
                                  if m["reply_to"] == reply_to and m["thread_id"] is None
                                  and m["by"].startswith("L-") and m["by"] not in reply_msg["mentions"]
                                  and not m["held"])
                if unsolicited >= limits.UNSOLICITED_MAIN_REPLIES:
                    # round4 A-F2: one trace per (message, lead) so the owner's card back can
                    # say who was held back; it wakes nobody and is not a post or a hop.
                    if not any(r["type"] == "reply/redirected" and r["data"].get("reply_to") == reply_to
                               and r["data"].get("who") == sender for r in rows):
                        ledger.append(root, fold.channel_file(ch["id"]), "reply/redirected", "app",
                                      {"reply_to": reply_to, "who": sender, "reason": "unsolicited_reply_cap",
                                       "answers_in_main": unsolicited}, now=now)
                    return {"status": "redirected", "reason": "unsolicited_reply_cap",
                            "advice": "two members already answered in main; reply in a thread or stay quiet"}
            # the same words again within 30 s are not sent. There is no hop count, chain
            # backstop or post rate: the bar raiser watches for a stuck room and the
            # token budget is the one spending stop (limits.py).
            if any(m["by"] == sender and m["digest"] == digest and now - m["ts"] < limits.DUP_TEXT_SECS
                   for m in ch["messages"].values()):
                return _refused("duplicate_text")
        if not limits.charge(root, "message", now=now):
            return _refused("stopped", limit="budget")

        msg_id = _new_id("M")
        new_seq_base = len(rows) + sum(1 for r in out_rows if r[0] == file)
        msg_seq = new_seq_base + 1
        if thread_id is not None and thread_id not in ch["threads"]:
            segment = root_seq  # the thread opens in this very write
        else:
            segment = _segment_root(rows, ch, thread_id)
        chain = {"thread_id": thread_id, "root_seq": segment, "hops": hops, "br_resets": br_resets}
        out_rows.append((file, "message/posted", by, {
            "msg_id": msg_id, "thread_id": thread_id, "text": text, "kind": kind,
            "mentions": mentions + ([BAR_RAISER] if summon_br else []),
            "cc": cc, "everyone": bool(everyone), "also_main": bool(also_main), "reply_to": reply_to,
            "answers": answer, "chain": chain, **({"ask_human": True} if ask_human else {}),
            **({"client_id": client_id} if client_id is not None else {}),
            **({"files": files} if files else {})}))
        if hold_reason:
            out_rows.append((file, "message/held", "app", {"msg_id": msg_id, "reason": hold_reason}))
        else:
            if thread_id and sender not in participants and not is_owner:
                out_rows.append((file, "thread/member_added", "app",
                                 {"thread_id": thread_id, "who": sender, "via": "post"}))
            in_meeting = thread_id in ch["threads"] and ch["threads"][thread_id].get("mode") == "meeting"
            for who in mentions:
                if in_meeting:
                    continue  # the owner's @ in a meeting names the next speakers (meeting.py rule 2), no assignment
                if thread_id and who not in participants:
                    out_rows.append((file, "thread/member_added", "app",
                                     {"thread_id": thread_id, "who": who, "via": "mention"}))
                    participants.add(who)
                aid = _new_id("A")
                out_rows.append((file, "assignment/opened", "app",
                                 {"assignment_id": aid, "from": sender, "to": who, "msg_seq": msg_seq,
                                  "thread_id": thread_id}))
                out_rows.append((fold.member_file(who), "todo/assigned", "app",
                                 {"assignment_id": aid, "channel_id": channel_id}))
            for who in cc:
                if thread_id and who not in participants:
                    out_rows.append((file, "thread/member_added", "app",
                                     {"thread_id": thread_id, "who": who, "via": "cc"}))
                    participants.add(who)
            if answer:
                state = {"take": "taken", "decline": "declined", "ask": "asked",
                         "result": "closed", "no_result": "closed"}[answer["response"]]
                row = {"assignment_id": answers, "reason": answer["reason"]}
                if state == "closed":
                    row["empty"] = answer["response"] == "no_result"
                if "binding" in answer:
                    row["binding"] = answer["binding"]
                out_rows.append((file, f"assignment/{state}", by, row))
                out_rows.append((fold.member_file(sender), "todo/updated", "app",
                                 {"assignment_id": answers,
                                  "state": {"taken": "claimed", "declined": "declined", "asked": "asked",
                                            "closed": "done"}[state]}))
                if state == "asked" and ch["assignments"][answers]["from"] == OWNER:
                    out_rows.append(decisions.opened_row(decisions.ask_key(channel_id, answers), "ask",
                                                         channel_id=channel_id, assignment_id=answers,
                                                         msg_id=msg_id))
            # a lead's DM to the owner waits on the owner (decisions.dm_asks) until the owner posts there
            if ch["kind"] == "dm" and OWNER in ch["people"] and not is_owner and kind != "notice" \
                    and not any(s["open"] for s in decisions.dm_asks(channel_id, ch, rows, {})):
                out_rows.append(decisions.opened_row(decisions.dm_key(channel_id, msg_seq), "ask",
                                                     channel_id=channel_id, msg_id=msg_id, via="dm"))
        seqs = ledger.append_many(root, out_rows, now=now)
        seq = seqs[[r[1] for r in out_rows].index("message/posted")]
        result = {"status": "held" if hold_reason else "accepted", "msg_id": msg_id, "seq": seq,
                  "channel_id": channel_id, "thread_id": thread_id}
        if hold_reason:
            result.update(reason=hold_reason, advice=limits.ADVICE_STOP)
        return result


def _owner_name(root: Path, lead_id: str) -> str:
    """The short name of the owner whose Bot ``lead_id`` is (for "Waiting for <name>.")."""
    from . import peer

    st = peer.fold(root)
    lead = identity.active_leads(root).get(lead_id, {})
    name = st["name"]
    if lead.get("kind") == "remote":
        name = next((req.get("name") for (p, _room), req in st["requests"].items() if p == lead.get("peer")), "")
        if not name:
            return "the other owner"
    return (name[:1].upper() + name[1:]) if name else "the owner"  # a person's name, as people write it


def _asker_name(root: Path, ch: dict, sender: str, answers: object) -> str:
    """Who an [ASK HUMAN] waits on: whoever gave the @ it is about (the one it answers, else
    the sender's newest @ still open here), as a name; the sender's own owner when there is
    no such @. In s10 Alice gave Bob's Sage the @, and the line said "Waiting for Bob"."""
    from . import peer

    a = ch["assignments"].get(answers) if isinstance(answers, str) else None
    if a is None:
        mine = [x for x in ch["assignments"].values()
                if x["to"] == sender and x["state"] in ("open", "taken", "asked")]
        a = max(mine, key=lambda x: x["opened_ts"], default=None)
    who = (a or {}).get("from")
    if not who:
        return _owner_name(root, sender)
    st = peer.fold(root)
    if who == OWNER:
        name = st["name"]
    elif str(who).startswith("peer:"):
        name = next((r.get("name") for (p, _room), r in st["requests"].items() if p == who[5:]), "")
    else:
        name = identity.active_leads(root).get(who, {}).get("handle", "")
    if not name:
        return _owner_name(root, sender)
    return name[:1].upper() + name[1:]


def _post_to_hub(root: Path, sender: str, channel_id: str, *, text: str, thread, root_seq, also_main, mentions,
                 cc, everyone, answers, response, reason, reply_to, kind, summon_br, client_id=None,
                 files=None) -> dict:
    """A post in a group another owner hosts (``peer.py``). Only the host's ``post``
    admits it, so here it is only checked enough to fail fast, then queued for the
    pipe loop. Nothing is written to the mirror: the host's signed copy comes back.
    A resend with the same ``client_id`` gets the first queued envelope back."""
    from . import peer

    if everyone or summon_br:
        return _refused("remote_group_limits", advice="@everyone and the bar raiser stay with the host's owner")
    if sender != OWNER and shared_rules.marker(text) == "pass":
        return {"status": "accepted", "passed": True, "advice": "nothing was posted; end this turn"}
    with ledger.transaction(root):
        st = peer.fold(root)
        if client_id is not None:
            who = "owner" if sender == OWNER else sender
            prev = next((o for o in st["outbox"].values() if o["room"] == channel_id
                         and o["data"].get("client_id") == client_id
                         and o["data"].get("lead", "owner") == who), None)
            if prev is not None:
                return {"status": "accepted", "queued": True, "duplicate": True, "out_id": prev["out_id"],
                        "channel_id": channel_id}
        if limits.stopped(root):
            return _refused("stopped")
        if not peer.mirror_open(st, channel_id):
            return _refused("group_closed", advice="you are no longer in this group; end this turn")
        cid = {"client_id": client_id} if client_id is not None else {}
        rows = ledger.read(root, fold.channel_file(channel_id))
        if sender == OWNER:
            # the other owner is a person here: text only, it resets the Bot post count on both sides
            members = fold.fold_channel(root, channel_id, rows)["members"]
            named = [m for m in mentions if m in members]
            out_id = peer.queue(root, channel_id, "say", {"text": text, **({"mentions": named} if named else {}),
                                                          **cid})
            return {"status": "accepted", "queued": True, "out_id": out_id, "channel_id": channel_id}
        ch = fold.fold_channel(root, channel_id, rows)
        if sender not in ch["members"]:
            return _refused("not_a_member")
        for who in mentions + cc:
            if who not in ch["members"]:
                return _refused("not_a_member", who=who)
        why = "" if answers is not None else shared_rules.refusal(rows, time.time())
        if why:
            return _refused(why, advice="a person must speak in this group first; end this turn")
        out_id = peer.queue(root, channel_id, "post", {
            "lead": sender, "text": text, "thread": thread, "root_seq": root_seq, "also_main": bool(also_main),
            "mentions": mentions, "cc": cc, "answers": answers, "response": response, "reason": reason,
            "reply_to": reply_to, "kind": kind, **cid, **({"files": files} if files else {})})
    return {"status": "accepted", "queued": True, "out_id": out_id, "channel_id": channel_id,
            "advice": "sent to the gateway of the owner who hosts this group; it shows in the group once that "
                      "host admits it. Do not resend; end this turn."}


def relay_note(root: Path, sender: str, channel_id: str, from_session: str, via_session: str,
               to_session: str, summary: str) -> dict:
    """Record a hop of word passed inside one tree (display only), in a channel I am in."""
    for v in (from_session, via_session, to_session):
        if not isinstance(v, str) or not (1 <= len(v) <= 200):
            return _refused("bad_session")
    if not isinstance(summary, str) or not (1 <= len(summary) <= 500):
        return _refused("bad_summary")
    with ledger.transaction(root):
        if limits.stopped(root):
            return _refused("stopped")
        try:
            ch = fold.fold_channel(root, channel_id)
        except (ledger.LedgerError, TypeError):
            return _refused("no_such_channel")
        if not ch["kind"]:
            return _refused("no_such_channel")
        if sender != OWNER and sender not in ch["members"]:
            return _refused("not_a_member")
        seq = ledger.append(root, fold.channel_file(channel_id), "relay/noted", _by(sender),
                            {"from_session": from_session, "via_session": via_session,
                             "to_session": to_session, "summary": summary})
        return {"status": "accepted", "seq": seq}
