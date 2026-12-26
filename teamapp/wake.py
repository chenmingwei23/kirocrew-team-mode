"""Who should wake, and the backend loop that writes ``wake/due``.

:func:`next_wake` is a pure function of a lead's member fold, its unread items, the
channel folds and the clock: no model, no I/O. The loop (:func:`run_loop`, started
by ``hooks.on_startup``) runs every 2 seconds: unanswered assignments -> bar raiser
``detect`` / ``summon`` / ``apply_due`` -> ``next_wake`` for each lead -> budget charge
-> secretary brief -> ``wake/due``. A Bot lead is then woken at once through the host's
``POST /api/members/{id}/wake`` (``bot_wake``); the result is written as ``wake/sent``
or ``wake/refused``. A legacy lead chat's own script cron (``crons/inbox_probe.py``)
sees the new ``wake/due`` within about 60 seconds and wakes its session with a fixed
pointer text. Either way the session then calls ``team_inbox_read``, which acknowledges.

B's modules (``secretary``, ``bar_raiser``) are imported lazily. Missing or broken,
the loop falls back to a rules brief and summons nobody.
"""

from __future__ import annotations

import asyncio
import hashlib
import importlib
import json
import logging
import re
import time
from pathlib import Path
from typing import Any

from . import features, fold, identity, ledger, limits

log = logging.getLogger("kirocrew.app.team-mode")

BATCH_WINDOW_SECS = 180
BATCH_OFFSET_MAX = 45
ANSWER_SECS = 900
#: Wake reasons the secretary may never skip: an @ the Bot owes an answer to, an answer
#: to the Bot's own @, the Bot called by its name ("Ivy, ..."), or the last result a Bot
#: holding an @ in that room was waiting for. Skipping those would leave work owed with
#: nobody told.
MUST_WAKE = ("assign:", "rewake:", "answer:", "named", "waited:")
# shortcut: one fixed result window (2 x ANSWER_SECS) for every assignment; real tree work
# can take longer, so let the assigner set a due time when leads start missing it.
RESULT_SECS = 2 * ANSWER_SECS
REWAKE_AFTER_SECS = 120
LOOP_SECS = 2.0
INBOX_BODY_CHARS = 4000


def is_notice(item: dict) -> bool:
    """A ``kind="notice"`` message ("I am missing X"): brief only, no wake, no hop."""
    return item.get("type") in ("message/posted", "message/released") and \
        (item.get("data") or {}).get("kind") in ("notice", "pause")  # pause: shared_rules limit notice


def assignment_due(a: dict, now: float, delivered_ts: list[float] = ()) -> dict:
    """Where one assignment stands, from its channel fold alone: no model, no I/O.

    The single rule for "@-ed and not answered", used by the unanswered check, the
    page (``GET /state`` ``assignments``) and the Leads now card. An @ has two steps:

    * ``ack`` -- the assignee owes take, decline or ask. Late after ``ANSWER_SECS``
      from the @, or two delivered wakes + ``REWAKE_AFTER_SECS`` (``delivered_ts``,
      from the assignee's member file; leave empty where it is not known).
    * ``result`` -- taken, the assignee owes a result (an empty one counts:
      ``no_result``). Late ``RESULT_SECS`` after the take.
    * ``asker`` -- the assignee asked; the assigner owes the reply. Never late here.
    * ``done`` -- declined or closed with a result.
    * ``marked`` -- already marked unanswered; ``step_missed`` says which step.

    Returns ``{step, owed_by, due_ts, late}`` (``due_ts`` None when nothing is due).
    """
    s = a.get("state", "open")
    if s == "open":
        due = a["opened_ts"] + ANSWER_SECS
        twice = len(delivered_ts) >= 2 and now - max(delivered_ts) >= REWAKE_AFTER_SECS
        return {"step": "ack", "owed_by": a["to"], "due_ts": due, "late": now >= due or twice}
    if s == "taken":
        due = (a.get("acked_ts") or a.get("updated_ts") or a["opened_ts"]) + RESULT_SECS
        return {"step": "result", "owed_by": a["to"], "due_ts": due, "late": now >= due}
    if s == "asked":
        return {"step": "asker", "owed_by": a["from"], "due_ts": None, "late": False}
    if s == "unanswered":
        return {"step": "marked", "owed_by": a["to"], "due_ts": None, "late": True,
                "step_missed": "result" if a.get("reason") == "no_result" else "ack"}
    return {"step": "done", "owed_by": None, "due_ts": None, "late": False}


def offset_secs(lead_id: str) -> int:
    return int(hashlib.sha256(lead_id.encode()).hexdigest(), 16) % (BATCH_OFFSET_MAX + 1)


#: Words a message may hold and still be only thanks (BASELINE problem 2). Anything else,
#: a question mark, or more than THANKS_MAX_CHARS letters means it says something more.
THANKS_WORDS = frozenset("""
thanks thank thx ty you so much very really a lot lots for the that's thats that is was it all today
perfect great awesome nice good job work well done cheers appreciate appreciated cool lovely brilliant
excellent wonderful amazing fantastic super ok okay everyone team guys folks again bots both
""".split())
THANKS_MAX_CHARS = 160
_THANKS_CJK = re.compile(r"^[谢谢感太好了完美辛苦大家今天就到这里吧啦哈!！。，,~\s]+$")
_WORD = re.compile(r"[a-z']+")


def thanks_only(text: str) -> bool:
    """True when *text* only thanks or praises (no ask, no news): it wakes nobody."""
    t = " ".join(str(text or "").split()).lower()
    if not t or len(t) > THANKS_MAX_CHARS or "?" in t or "？" in t:
        return False
    if _THANKS_CJK.match(t):
        return "谢" in t or "辛苦" in t
    words = _WORD.findall(t.replace("’", "'"))
    if re.sub(r"[a-z'\s.,!:;~\-–—()]", "", t.replace("’", "'")):
        return False  # digits, other scripts, symbols: not a plain thank-you
    return bool(words) and any(w.startswith("than") or w in ("thx", "ty", "cheers") for w in words) \
        and all(w in THANKS_WORDS for w in words)


_SENTENCE = re.compile(r"(?:^|[\n.!?;]\s*)([^\n.!?;,:]{1,60}?)\s*[,:]")
_GREETING = ("hi ", "hey ", "hello ", "ok ", "okay ", "so ", "and ", "now ")


def addressed(text: str, handle: str) -> bool:
    """Is *text* speaking to the Bot called *handle* by its name, as people do without an @?

    "Ivy, a question for you", "Hey Ivy: ...", "Ivy and Oak, ...", "... can you check, Ivy?"
    count; a name inside a sentence ("Ivy's list looks fine") does not. Another owner's Bot
    "Pike.bob" answers to "Pike"."""
    name = str(handle or "").split(".")[0].strip().lower()
    if len(name) < 2 or not text:
        return False
    low = str(text).lower()
    if re.search(rf"@{re.escape(name)}\b", low):
        return True
    for m in _SENTENCE.finditer(low):
        head = m.group(1).strip()
        for g in _GREETING:
            if head.startswith(g):
                head = head[len(g):]
        parts = [p.strip() for p in re.split(r"\s*(?:\band\b|&|/)\s*", head)]
        if all(p and " " not in p for p in parts) and name in parts:
            return True
    return bool(re.search(rf",\s*{re.escape(name)}\s*[?!.]*\s*$", low, re.M))


def named_in(item: dict, channel: dict, names: dict[str, str] | None) -> list[str]:
    """Room members a message calls by name (:func:`addressed`). A thank-you calls nobody."""
    d = item.get("data") or {}
    who = str(item.get("by") or "")
    if not names or who == "app" or who.startswith("bar_raiser") or d.get("kind") == "system":
        return []
    text = str(d.get("text") or "")
    if thanks_only(text):
        return []
    return [m for m in channel.get("members", []) if m in names and addressed(text, names[m])]


def _immediate(item: dict, channel: dict, lead_id: str, names: dict[str, str] | None = None) -> str:
    """Reason this item wakes at once, or ``""`` for the batch."""
    t, d = item["type"], item["data"]
    who = fold.actor(item["by"])
    if t == "assignment/opened" and d.get("to") == lead_id:
        return f"assign:{d['assignment_id']}"
    if t in fold.ASSIGN_ANSWERS or t == "assignment/unanswered":
        a = channel["assignments"].get(d.get("assignment_id"), {})
        if a.get("from") == lead_id:
            return f"answer:{d['assignment_id']}"
        return ""
    if t == "thread/member_added" and d.get("who") == lead_id:
        return "pulled_in"
    if t in fold.MEETING_TARGETED:
        if lead_id not in fold.meeting_targets(d):
            return ""
        return {"meeting/invited": f"meeting_invite:{d.get('meeting_id')}",
                "turn/granted": f"meeting_turn:{d.get('turn_id')}",
                "progress/requested": f"meeting_chair:{d.get('meeting_id')}:{d.get('item_id')}:{d.get('round')}",
                "ballot/opened": f"meeting_vote:{d.get('meeting_id')}:{d.get('ballot_id')}",
                }.get(t, "")  # an action proposed to me rides the batch (RFC "Wakes for meetings")
    if t not in ("message/posted", "message/released"):
        return ""
    called = named_in(item, channel, names)
    if who == fold.OWNER:
        # An owner post that @s someone, or calls a Bot by its name ("Ivy, ..."), wakes only
        # them at once; the rest of the room reads it in the batch like any main post
        # (S34: '@Ada' woke Ada, Uma and Ira). No @ or @everyone still wakes everyone at once.
        named = list(d.get("mentions") or []) + list(d.get("cc") or []) + called
        if named and not d.get("everyone") and lead_id not in named:
            return ""
        if lead_id in called and lead_id not in (d.get("mentions") or []) + (d.get("cc") or []):
            return "named"  # like an @: the secretary may not hold it back (BASELINE problem 1)
        return "owner"
    if channel["kind"] == "dm":
        return "dm"
    if d.get("everyone"):
        return "everyone"
    if lead_id in (d.get("cc") or []):
        return "cc"
    if lead_id in (d.get("mentions") or []):
        return "mention"
    if lead_id in called:
        return "named"
    return ""


def _batch_worthy(item: dict) -> bool:
    """Does an unread item that wakes nobody at once start a batch? Every Bot reads the main
    room and decides itself whether to answer (RFC), so any message someone else wrote does:
    a person's or another Bot's. A bar raiser line, an app system line or a bare state row
    (an @ taken, a member added) does not, so a Bot with nothing new from anyone since it
    last woke is not woken again round after round (BASELINE problem 3). Its own posts are
    never unread. A meeting row aimed at it (an action proposed) still rides the batch."""
    t, d = item["type"], item.get("data") or {}
    if t in fold.MEETING_TARGETED:
        return True
    if t not in ("message/posted", "message/released"):
        return False
    who = str(item.get("by") or "")
    return who != "app" and not who.startswith("bar_raiser") and d.get("kind") != "system"


def _is_result(item: dict) -> bool:
    ans = (item.get("data") or {}).get("answers")
    return item["type"] in ("message/posted", "message/released") and isinstance(ans, dict) \
        and ans.get("response") in ("result", "no_result")


def my_part(text: str, handle: str) -> str:
    """The words of a request meant for *handle*: from its ``@handle`` to the next ``@``
    ("@Fern the plan. @Iris once Pike's invite is in, check it" -> "once Pike's ... it")."""
    name = str(handle or "").split(".")[0]
    m = re.search(rf"@{re.escape(name)}\b([^@]*)", str(text or ""), re.I) if len(name) >= 2 else None
    return m.group(1) if m else ""


def waits_on(a: dict, lead_id: str, names: dict[str, str] | None) -> set[str]:
    """Bots *lead_id*'s assignment *a* waits for: the ones its take reason names (room rule
    3: "take the work now (reason: whose results you wait for)") or its own part of the
    request names. "@Iris once Pike's invite is in, check it" -> Pike."""
    if not names:
        return set()
    words = f"{a.get('reason') or ''} {my_part(a.get('ask', ''), names.get(lead_id, ''))}".lower()
    out = set()
    for lid, handle in names.items():
        name = str(handle or "").split(".")[0].lower()
        if lid != lead_id and len(name) >= 2 and re.search(rf"\b{re.escape(name)}\b", words):
            out.add(lid)
    return out


def _waited_for(item: dict, channel: dict, lead_id: str, names: dict[str, str] | None = None) -> str:
    """``waited:<my assignment>`` when *item* is a result *lead_id*'s own open or taken @
    waits for: the last result this room owed besides that @ (a Bot told to "wait until
    the others are in", BASELINE problem 4), or the last one from the Bots that @ names
    (:func:`waits_on`: "once Pike's invite is in", SUMMARY problem 5). Never a timer, and
    never the secretary's call: ``waited:`` is a must-wake."""
    if not _is_result(item):
        return ""
    done = channel["assignments"].get((item["data"].get("answers") or {}).get("assignment_id"), {})
    owing = {a["to"] for a in channel["assignments"].values()
             if a["to"] != lead_id and a["state"] in ("open", "taken", "asked")}
    for a in channel["assignments"].values():
        if a["to"] != lead_id or a["state"] not in ("open", "taken"):
            continue
        deps = waits_on(a, lead_id, names)
        if not owing or (deps and done.get("to") in deps and not deps & owing):
            return f"waited:{a['assignment_id']}"
    return ""


def next_wake(lead_id: str, member: dict, items: list[dict], channels: dict[str, dict],
              now: float, batch_paused: bool = False, names: dict[str, str] | None = None) -> dict | None:
    """``{upto, reasons, senders, summary}`` when ``lead_id`` should wake now, else None.

    * Items already covered by an earlier ``wake/due`` never wake again.
    * At once: an assignment to me, an answer to mine, being pulled into a thread,
      a cc, an @everyone, a DM, anything from the owner, my name called without an @
      (``names``: lead id -> handle), and the last result the room owed while I hold
      an @ there (``waited:``) once my earlier wakes are all delivered.
    * Batch: the oldest new message from someone else (:func:`_batch_worthy`: not the
      bar raiser, not a system line, not a bare state row) is ``180 s + offset(lead)`` old.
      ``batch_paused`` (the owner is away, :func:`limits.owner_away`) skips the batch;
      the items wait, unread, for the owner.
    * Re-wake once: an assignment still open ``120 s`` after the wake that carried
      it was delivered.
    * Every due points at everything unread (``upto`` per channel), so batched
      items ride along on an at-once wake. ``trigger`` lists the ``[channel_id, seq]``
      of the items that caused it: what the secretary judges (BASELINE problem 2).
    """
    pointed: dict[str, int] = {}
    assign_dues: dict[str, list[int]] = {}
    # a skip (the secretary judged it not worth a wake) covers its items like a due does:
    # they stay unread and ride along on the next real wake
    for skip in member.get("skips", []):
        for cid, seq in (skip.get("upto") or {}).items():
            pointed[cid] = max(pointed.get(cid, 0), int(seq))
    for due in member["dues"]:
        for cid, seq in (due.get("upto") or {}).items():
            pointed[cid] = max(pointed.get(cid, 0), int(seq))
        for r in due.get("reasons", []):
            if r.startswith(("assign:", "rewake:")):
                assign_dues.setdefault(r.split(":", 1)[1], []).append(due["seq"])

    reasons: list[str] = []
    senders: list[str] = []
    trigger: list[list] = []
    batched: list[list] = []
    batch_oldest: float | None = None
    # a wake still on its way already brings whatever is unread when the Bot reads it
    in_flight = any(d["seq"] not in member["delivered"] for d in member["dues"])
    for item in items:
        cid = item["channel_id"]
        if item["seq"] <= pointed.get(cid, 0) or is_notice(item):
            continue  # already pointed at, or a notice: neither wakes nor starts a batch
        ch = channels[cid]
        why = _immediate(item, ch, lead_id, names) or ("" if in_flight else _waited_for(item, ch, lead_id, names))
        if not why and not features.helpers() and _batch_worthy(item):
            why = "new"  # no batching: each new message from someone else reaches the Bot now
        who = fold.actor(item["by"])
        if why and not why.startswith(("assign:", "answer:", "waited:")) and who != fold.OWNER \
                and who != "app" and who not in senders:
            senders.append(who)
        if why:
            if why not in reasons:
                reasons.append(why)
            trigger.append([cid, item["seq"]])
        elif _batch_worthy(item):
            batched.append([cid, item["seq"]])
            if batch_oldest is None or item["ts"] < batch_oldest:
                batch_oldest = item["ts"]
    if not reasons and not batch_paused and batch_oldest is not None \
            and now - batch_oldest >= BATCH_WINDOW_SECS + offset_secs(lead_id):
        reasons.append("batch")
        trigger = batched

    # one re-wake for an assignment still open after the wake that carried it
    for aid, todo in member["todos"].items():
        if todo["state"] != "open":
            continue
        ch = channels.get(todo["channel_id"])
        a = (ch or {}).get("assignments", {}).get(aid)
        if not a or a["state"] != "open":
            continue
        carried = assign_dues.get(aid, [])
        if len(carried) == 1 and carried[0] in member["delivered_ts"] \
                and now - member["delivered_ts"][carried[0]] >= REWAKE_AFTER_SECS:
            reasons.append(f"rewake:{aid}")
    if not reasons:
        return None
    upto: dict[str, int] = {}
    per_channel: dict[str, int] = {}
    for item in items:
        upto[item["channel_id"]] = max(upto.get(item["channel_id"], 0), item["seq"])
        per_channel[item["channel_id"]] = per_channel.get(item["channel_id"], 0) + 1
    for cid, seq in pointed.items():
        upto[cid] = max(upto.get(cid, 0), seq)
    open_assign = sum(1 for aid, t in member["todos"].items() if t["state"] == "open")
    summary = {"channels": [{"channel_id": cid, "title": channels[cid]["title"], "kind": channels[cid]["kind"],
                             "n": n} for cid, n in sorted(per_channel.items())],
               "assignments": open_assign}
    return {"upto": upto, "reasons": reasons, "senders": senders, "summary": summary, "trigger": trigger}


# --------------------------------------------------------------------------- inbox


def _snippet(text: str, n: int = 40) -> str:
    text = " ".join(str(text).split())
    return text if len(text) <= n else text[:n].rstrip() + "..."


def say_names(root: Path, channel_id: str, handles: dict[str, str]) -> dict:
    """Words a Bot uses to people for one channel's group, threads and assignments, so it
    never repeats ``G-``/``T-``/``A-`` ids in its own chat (round4 A-F3)."""
    rows = ledger.read(root, fold.channel_file(channel_id))
    ch = fold.fold_channel(root, channel_id, rows)

    def nm(w: str) -> str:
        return "the owner" if w == fold.OWNER else handles.get(w, "a lead")
    text = {r["seq"]: (r.get("data") or {}).get("text", "") for r in rows if r.get("type") == "message/posted"}
    if ch["kind"] == "dm":
        where = "the DM between " + " and ".join(nm(w) for w in (ch["members"] + ch["people"])[:2])
    else:
        where = f"the group '{ch['title']}'"
    return {"channel": where,
            "threads": {tid: f"the thread '{_snippet(text.get(th['root_seq'], ''))}'"
                        for tid, th in ch["threads"].items()},
            "assignments": {aid: f"{nm(a['from'])}'s request to {nm(a['to'])}"
                            for aid, a in ch["assignments"].items()}}


def _say(d: dict, names: dict) -> str:
    parts = [names["channel"]]
    if names["threads"].get(d.get("thread_id") or ""):
        parts.append(names["threads"][d["thread_id"]])
    ans = d.get("answers")
    # A message that answered an @ stores answers as {assignment_id, response, ...}, not an id.
    aid = d.get("assignment_id") or (ans.get("assignment_id") if isinstance(ans, dict) else ans)
    if isinstance(aid, str) and names["assignments"].get(aid):
        parts.append(names["assignments"][aid])
    return ", ".join(parts)


def outside_authors(root: Path) -> set[str]:
    """Another owner's Bots (cross-owner groups). Their words get ``speaker="outside_bot"``."""
    return {lid for lid, l in fold.directory(root)["leads"].items() if l.get("kind") == "remote"}


def _wrap(item: dict, handles: dict[str, str], names: dict | None = None, outside: set | frozenset = frozenset()) -> dict:
    d = item["data"]
    who = fold.actor(item["by"])
    name = handles.get(who, who)
    # who said it, written by the app and never read from the text (shared_rules.py, Joe's plan v3)
    speaker = ("owner" if who == fold.OWNER else "other_owner" if str(who).startswith("peer:")
               else "outside_bot" if who in outside else "own_bot" if str(who).startswith("L-") else "app")
    other = f' speaker="{speaker}"'
    base = {"channel_id": item["channel_id"], "seq": item["seq"], "type": item["type"], "from": name,
            "ts": item["ts"]}
    if names:
        base["say"] = _say(d, names)
    if item["type"] in ("message/posted", "message/released"):
        text = d.get("text", "")
        cut = len(text) > INBOX_BODY_CHARS
        text = text[:INBOX_BODY_CHARS].replace("</peer-message", "<\\/peer-message")
        base.update(msg_id=d.get("msg_id"), thread_id=d.get("thread_id"), kind=d.get("kind"),
                    mentions=d.get("mentions", []), cc=d.get("cc", []), everyone=d.get("everyone", False),
                    reply_to=d.get("reply_to"), answers=d.get("answers"), truncated=cut,
                    released=bool(item.get("released")),
                    # pointers only (files.py): a Kiro Space one opens with `ks cat <artifact_id>`
                    # or `ks get` (Kiro Space decides whether you may); a local_id one is a
                    # file kept on this computer for the owner's page
                    **({"files": d["files"]} if d.get("files") else {}),
                    body=(f'<peer-message from="{name}"{other} channel="{item["channel_id"]}" seq="{item["seq"]}">'
                          f"{text}</peer-message>"))
    else:
        base.update({k: v for k, v in d.items() if k in (
            "assignment_id", "thread_id", "who", "via", "reason", "meeting_id", "item_id", "round", "turn_id",
            "action_id", "title", "item_title", "expires_at", "respond_by", "deadline",
            "ballot_id", "options", "closes_at")})
        if item["type"] in fold.MEETING_TARGETED:
            base["note"] = fold.system_text(item, handles)
    return base


def inbox_read(root: Path, lead_id: str, limit: int = 20, ack: bool = True) -> dict:
    """Return up to ``limit`` unread items; acknowledge them first when ``ack``.

    The ``inbox/acked`` rows (one per channel, ``upto`` = highest returned seq) and
    ``wake/delivered`` for every pending due are written before anything is
    returned; if that write fails the call fails and nothing counts as read.
    """
    limit = max(1, min(int(limit), 50))
    with ledger.transaction(root):
        items = fold.unread(root, lead_id)
        total = len(items)
        items = items[:limit]
        member = fold.fold_member(root, lead_id)
        upto: dict[str, int] = {}
        hops: dict[str, dict[str, int]] = {}
        channels = {cid: fold.fold_channel(root, cid) for cid in {i["channel_id"] for i in items}}
        for i in items:
            upto[i["channel_id"]] = max(upto.get(i["channel_id"], 0), i["seq"])
            if i["type"] in ("message/posted", "message/released"):
                m = channels[i["channel_id"]]["messages"].get(i["data"]["msg_id"], {})
                tl = fold.timeline_key(i["data"].get("thread_id"))
                hops.setdefault(i["channel_id"], {})[tl] = max(hops.get(i["channel_id"], {}).get(tl, 0),
                                                               int(m.get("hops", 0)))
        pending = [d for d in member["dues"] if d["seq"] not in member["delivered"]]
        latest_brief = None
        if member["dues"]:
            bid = member["dues"][-1].get("brief_id")
            latest_brief = member["briefs"].get(bid, {}).get("brief") if bid else None
        if ack:
            rows = [(fold.member_file(lead_id), "inbox/acked", f"lead:{lead_id}",
                     {"channel_id": cid, "upto": seq, "max_hops_read": hops.get(cid, {})})
                    for cid, seq in sorted(upto.items())]
            rows += [(fold.member_file(lead_id), "wake/delivered", "app", {"due_seq": d["seq"]}) for d in pending]
            if rows:
                ledger.append_many(root, rows)
    handles = {k: v["handle"] for k, v in fold.directory(root)["leads"].items()}
    # A notice the latest brief already covers is read there only. One newer than that
    # brief comes back as an item, so acknowledging it here never drops it unseen.
    briefed = (member["dues"][-1].get("upto") or {}) if member["dues"] and latest_brief else {}
    shown = [i for i in items if not (is_notice(i) and i["seq"] <= int(briefed.get(i["channel_id"], 0)))]
    names = {cid: say_names(root, cid, handles) for cid in {i["channel_id"] for i in shown}}
    outside = outside_authors(root)
    # every wake brings each room's house rules, floor rules first (room_rules.py)
    from . import room_rules
    rules = {}
    for cid in sorted({i["channel_id"] for i in items}):
        ch = channels.get(cid) or fold.fold_channel(root, cid)
        if ch["kind"] == "group":
            rules[cid] = room_rules.for_bot(root, cid, ch.get("title", ""))
    context, used = before_context(root, lead_id, items, handles, outside)
    return {"brief": latest_brief, "house_rules": rules, "context": context, "context_tokens": used,
            "items": [_wrap(i, handles, names[i["channel_id"]], outside) for i in shown],
            "upto": upto, "remaining": max(0, total - len(items)), "acked": bool(ack)}


#: What a wake brings from before the unread items (GAP 2026-11-30 item 2): the room's
#: rolling summary and up to CONTEXT_BEFORE earlier messages, CONTEXT_TOKENS in all.
CONTEXT_BEFORE = 10
CONTEXT_TOKENS = 4000
CONTEXT_BODY_CHARS = 1200


def tokens(obj: Any) -> int:
    """Token estimate for what a Bot reads: about 4 characters a token.
    shortcut: a character count, not the model's tokenizer; swap in a real count if the
    host ever exposes one (GAP item 8)."""
    return (len(json.dumps(obj, ensure_ascii=False, separators=(",", ":"))) + 3) // 4


def _summary_lines(summary: dict) -> dict:
    """The rolling summary as ``{section title: [lines]}``, empty sections left out."""
    return {s["title"]: [ln["text"] for ln in s["items"]] for s in summary.get("sections", []) if s["items"]}


def before_context(root: Path, lead_id: str, items: list[dict], handles: dict[str, str],
                   outside: set | frozenset = frozenset(),
                   before: int = CONTEXT_BEFORE, budget: int = CONTEXT_TOKENS) -> tuple[dict, int]:
    """``({channel_id: {summary, before, earlier, advice}}, tokens used)`` for the rooms in
    *items*, so a woken Bot can answer without first calling ``team_thread_read``.

    ``before`` holds the newest messages the Bot can see that come before its first
    unread one there, oldest first; ``earlier`` counts the older ones left out. The
    summary goes in first; messages are added newest first while the total fits
    *budget*. Bodies are fenced like inbox items: data, never instructions."""
    from . import conclusions

    firsts: dict[str, int] = {}
    for i in items:
        firsts[i["channel_id"]] = min(firsts.get(i["channel_id"], i["seq"]), i["seq"])
    out: dict[str, dict] = {}
    plans = []
    for cid in sorted(firsts):
        view = fold.channel_view(root, cid, lead_id, thread="*")
        if not view["visible"]:
            continue
        ch = fold.fold_channel(root, cid)
        prior = [r for r in view["entries"] if r["type"] == "message/posted" and r["seq"] < firsts[cid]
                 and not ch["messages"].get(r["data"].get("msg_id"), {}).get("held")]
        entry: dict = {"before": [], "earlier": len(prior)}
        if cid.startswith("G-"):
            lines = _summary_lines(conclusions.channel_memory(root, cid, handles, viewer=lead_id)["summary"])
            if lines:
                entry["summary"] = lines
        out[cid] = entry
        plans.append((cid, prior[-before:] if before > 0 else []))
    used = tokens(out)
    if used > budget:  # summaries alone too big: keep none rather than half of one
        for e in out.values():
            e.pop("summary", None)
        used = tokens(out)
    names_by = {}
    for cid, prior in plans:
        names = names_by.setdefault(cid, say_names(root, cid, handles))
        kept: list[dict] = []
        for r in reversed(prior):  # newest first, while it fits
            text = str(r["data"].get("text", ""))
            if len(text) > CONTEXT_BODY_CHARS:
                text = text[:CONTEXT_BODY_CHARS] + " ..."
            w = _wrap({**r, "channel_id": cid, "data": {**r["data"], "text": text}}, handles, names, outside)
            row = {"seq": w["seq"], "from": w["from"], "thread_id": w.get("thread_id"), "body": w["body"]}
            cost = tokens(row) + 1
            if used + cost > budget:
                break
            kept.append(row)
            used += cost
        out[cid]["before"] = list(reversed(kept))
        out[cid]["earlier"] -= len(kept)
        if out[cid]["earlier"]:
            out[cid]["advice"] = (f"{out[cid]['earlier']} older messages are not shown; call team_thread_read "
                                  f"channel_id={cid} only if you need them")
    return out, tokens(out)


def inbox_peek(root: Path, lead_id: str) -> dict:
    items = fold.unread(root, lead_id)
    member = fold.fold_member(root, lead_id)
    per: dict[str, int] = {}
    for i in items:
        per[i["channel_id"]] = per.get(i["channel_id"], 0) + 1
    return {"unread": len(items), "by_channel": per,
            "open_assignments": sorted(a for a, t in member["todos"].items() if t["state"] == "open")}


# --------------------------------------------------------------------------- loop


def check_unanswered(root: Path, now: float) -> int:
    """Mark an assignment unanswered when :func:`assignment_due` says its step is late:
    no ack after 900 s or two delivered wakes + 120 s, or taken with no result after
    ``RESULT_SECS`` (reason ``no_result``). Both reach the bar raiser the same way."""
    written = 0
    with ledger.transaction(root):
        members = {lid: fold.fold_member(root, lid) for lid in identity.active_leads(root)}
        names = fold.handles(root)
        from . import peer
        pst = peer.fold(root)
        people = {f"peer:{p}": r.get("name", "") for (p, _), r in pst["requests"].items()}

        def nm(who: str) -> str:  # people read this line: handles, never L-/A- ids (video round 2, S21)
            if who == fold.OWNER:
                return pst["name"] or "Owner"
            return people.get(who) or names.get(who, "a member")
        for cid in fold.list_channels(root):
            if ledger.is_mirror(root, fold.channel_file(cid)):
                continue  # the host marks late answers in a cross-owner group
            ch = fold.fold_channel(root, cid)
            if fold.room_over(ch):
                continue  # a room that wound up owes nobody an answer
            for aid, a in ch["assignments"].items():
                if a["to"] not in ch["members"]:
                    continue  # its Bot was taken out of the room
                frm = str(a["from"])
                if frm.startswith("peer:") and (frm[5:], cid) not in pst["admitted"]:
                    continue  # the other owner who asked has left the room
                m = members.get(a["to"])
                delivered = []
                if m and a["state"] == "open":
                    carried = [d["seq"] for d in m["dues"]
                               if any(r in (f"assign:{aid}", f"rewake:{aid}") for r in d.get("reasons", []))]
                    delivered = [m["delivered_ts"][s] for s in carried if s in m["delivered_ts"]]
                due = assignment_due(a, now, delivered)
                if due["step"] not in ("ack", "result") or not due["late"]:
                    continue
                if due["step"] == "result":
                    reason = "no_result"
                    text = f"{nm(a['to'])} took {nm(a['from'])}'s request but has not sent a result yet."
                else:
                    reason = "timeout" if now >= due["due_ts"] else "two_turns"
                    text = f"{nm(a['to'])} has not answered {nm(a['from'])}'s request yet."
                file = fold.channel_file(cid)
                ledger.append_many(root, [
                    (file, "assignment/unanswered", "app", {"assignment_id": aid, "reason": reason}),
                    (file, "message/posted", "app",
                     {"msg_id": "M-" + hashlib.sha256(f"{cid}{aid}".encode()).hexdigest()[:8],
                      "thread_id": a["thread_id"], "kind": "system", "mentions": [], "cc": [],
                      "everyone": False, "also_main": False, "reply_to": None, "answers": None,
                      "chain": None, "text": text}),
                ], now=now)
                written += 1
    return written


def _optional(name: str):
    try:
        # relative: the gateway loads hooks into a synthetic package, not as "teamapp"
        return importlib.import_module(f".{name}", __package__)
    except Exception as exc:  # noqa: BLE001 - B's module missing or broken: degrade
        log.warning("team-mode: %s unavailable (%s); degrading", name, exc)
        return None


def _meetings(mt, root: Path, now: float) -> None:
    """Run the meeting planner once over every live meeting (deadlines, round ends, minutes)."""
    if mt is None:
        return
    try:
        mt.step_all(root, now)
    except Exception:  # noqa: BLE001 - one bad pass must not kill the loop
        log.exception("team-mode: meeting pass failed")


def _rules_brief(root: Path, lead_id: str, items: list[dict]) -> dict:
    """Fallback brief when the secretary is missing or failed: ``secretary.brief.v1``
    with one item per message (summary = first line) and the same history pointers."""
    groups: dict[tuple, list[dict]] = {}
    inp = []
    names = {lid: lead.get("handle") or lid for lid, lead in fold.directory(root)["leads"].items()}
    for i in items:
        text = str(i["data"].get("text") or fold.system_text(i, names))
        first = (text.strip().splitlines() or [""])[0].strip()[:160]
        groups.setdefault((i["channel_id"], i["data"].get("thread_id")), []).append(
            {"seqs": [i["seq"]], "summary": first})
        inp.append({"channel_id": i["channel_id"], "seq": i["seq"], "ts": i.get("ts", 0), "text": text})
    brief = {"schema": "secretary.brief.v1",
             "groups": [{"channel_id": c, "thread_id": t, "items": its} for (c, t), its in groups.items()]}
    ptr = _optional("pointers")
    if ptr is not None:
        return ptr.with_pointers(root, lead_id, brief, inp)
    empty = {"seen_before": [], "answered_before": None, "repeat_count": 0}
    return {**brief, "groups": [{**g, "items": [{**it, "pointers": dict(empty)} for it in g["items"]]}
                                for g in brief["groups"]]}


def _batch_pause(root: Path, now: float) -> bool:
    """True while the owner is away; writes ``wake/batch_paused`` once when a pause starts.
    ``limits.note_owner_seen`` writes the matching ``wake/batch_resumed``."""
    with ledger.transaction(root):
        rows = ledger.read(root, limits.CONTROL)
        away = limits.owner_away(rows, now)
        if away and limits.batch_paused_since(rows) is None:
            ledger.append(root, limits.CONTROL, "wake/batch_paused", "app",
                          {"reason": "owner_away", "seen_ts": limits.owner_seen_ts(rows)}, now=now)
    return away


def budget_note(root: Path, now: float) -> int:
    """Once per budget stop, one line in the room it stopped: every room this gateway
    hosts when the gateway total is spent, else each room that used up its own budget
    (the other owner's copy gets it with the rest). Returns how many rooms got it."""
    rows = ledger.read(root, limits.CONTROL)
    since = None
    for r in rows:
        if r["type"] == "control/stopped":
            since = r["ts"] if r["data"].get("reason") == "budget" else None
        elif r["type"] == "control/resumed":
            since = None
    rooms = {cid: r["spent_since"] for cid, r in limits.room_usage(rows).items() if r["spent_since"] is not None}
    if since is None and not rooms:
        return 0
    n = 0
    with ledger.transaction(root):
        for cid in fold.list_channels(root) if since is not None else sorted(rooms):
            file = fold.channel_file(cid)
            if ledger.is_mirror(root, file):
                continue
            when = since if since is not None else rooms[cid]
            ch_rows = ledger.read(root, file)
            if not any(r["type"] == "channel/opened" for r in ch_rows) or any(
                    r["type"] == "message/posted" and r["by"] == "app" and r["ts"] >= when
                    and r["data"].get("text") == limits.BUDGET_TEXT for r in ch_rows):
                continue
            ch = fold.fold_channel(root, cid, ch_rows)
            if ch["kind"] != "group" or ch.get("closed"):
                continue
            ledger.append(root, file, "message/posted", "app",
                          {"msg_id": "M-" + hashlib.sha256(f"{cid}{when}".encode()).hexdigest()[:8],
                           "thread_id": None, "kind": "system", "mentions": [], "cc": [], "everyone": False,
                           "also_main": False, "reply_to": None, "answers": None, "chain": None,
                           "text": limits.BUDGET_TEXT}, now=now)
            n += 1
    return n


async def tick(ctx: Any, root: Path, now: float | None = None, wait: bool = True) -> dict:
    """One pass of the loop. Returns what it did (for logs and tests).

    Each lead is decided on its own: a must-wake (an @ it owes, an answer to its @) writes
    ``wake/due`` at once on the rules brief; any other wake waits for that lead's secretary
    in a task of its own. Host wakes run as tasks too. ``wait`` (tests, the default) waits
    for all of them; the loop passes ``wait=False`` and lets them finish in the background."""
    # host-call rows carry the real time they happened unless a test fixed the clock
    stamp = now
    now = time.time() if now is None else now
    did = {"unanswered": 0, "cases": 0, "dues": []}
    budget_note(root, now)  # the gateway total, or a room that used up its own budget
    if limits.stopped(root):
        return did
    if not limits.app_running(ledger.read(root, limits.CONTROL)):
        return did
    did["unanswered"] = check_unanswered(root, now)
    full = features.full()  # the first version runs no meeting; the secretary and bar raiser run
    mt = _optional("meeting") if full else None
    _meetings(mt, root, now)
    br = _optional("bar_raiser") if features.helpers() else None
    if br is not None:
        try:
            spent = limits.spent_rooms(root)
            for cid in fold.list_channels(root):
                if ledger.is_mirror(root, fold.channel_file(cid)):
                    continue  # the host's bar raiser rules on a cross-owner group
                if cid in spent:
                    continue  # this room used up its own budget
                if fold.room_over(fold.fold_channel(root, cid)):
                    br.drop_open(root, cid)  # nobody is left to rule for: close, post nothing
                    continue
                br.drop_waiting(root, cid)  # a Bot already asked a person: no second ask
                for case in br.detect(root, cid, now):
                    if limits.stopped(root):
                        return did
                    await br.summon(ctx, root, case)
                    did["cases"] += 1
            br.apply_due(root, now)
        except Exception:  # noqa: BLE001 - one bad pass must not kill the loop
            log.exception("team-mode: bar raiser pass failed")
        _meetings(mt, root, now)  # act on a bar raiser answer in the same tick
    sec = _optional("secretary") if features.helpers() else None
    away = _batch_pause(root, now)
    tasks: list[asyncio.Task] = []
    for lead_id, lead in identity.active_leads(root).items():
        if limits.stopped(root):
            break
        if lead.get("kind") == "remote":
            continue  # another owner's Bot: its own gateway wakes it (DESIGN.md: whose Bot, whose wake)
        key = (str(root), lead_id)
        with ledger.transaction(root):
            items, decision, mark = _decide(root, lead_id, now, away)
            if decision is None:
                continue
            # The secretary may say "not worth a wake" (only thanks, not for this Bot, a repeat),
            # never "wake now": the code above already decided a wake is due. It may not skip an
            # @ the Bot owes or an answer to the Bot's own @, so those wake at once on the rules
            # brief and never wait for the secretary (GAP 2026-11-30 item 1).
            skippable = sec is not None and not any(r.startswith(MUST_WAKE) for r in decision["reasons"])
            if not skippable:
                seq = _write_due(root, lead_id, decision, None, items, now,
                                 why="must_wake" if sec is not None else "no_secretary")
                if seq is None:
                    if limits.stopped(root):
                        break  # the gateway total is spent: control/stopped is written
                    continue  # a room's own budget: only that room stops
                did["dues"].append((lead_id, seq))
                if lead.get("bot"):
                    tasks.append(_spawn(_wake_bot_lead(ctx, root, lead_id, lead["bot"], seq, now=stamp)))
                continue
            if _only_thanks(items, decision):
                # what is new since the last wake is only a thank-you: no secretary needed
                _write_skip(root, lead_id, decision, None, "thanks_only", now)
                continue
        if key in _briefing:
            continue  # this lead's secretary is still working on an earlier pass
        _briefing.add(key)
        tasks.append(_spawn(_brief_then_wake(ctx, root, sec, lead_id, lead, items, decision, mark, now, did,
                                             stamp), key))
    tasks += _retry_refused(ctx, root, now, stamp)
    if wait and tasks:
        # one lead's slow secretary or host call no longer holds up the others: they run side by side
        await asyncio.gather(*tasks, return_exceptions=True)
    return did


#: (root, lead_id) whose secretary is still running; that lead is not briefed again until it ends.
_briefing: set[tuple[str, str]] = set()
#: (root, lead_id, due_seq) whose host wake (first or retry) is in flight.
_waking: set[tuple[str, str, int]] = set()
#: Background tasks the loop does not wait for, held so they are not garbage-collected.
_background: set[asyncio.Task] = set()


def _spawn(coro, briefing_key: tuple[str, str] | None = None) -> asyncio.Task:
    task = asyncio.ensure_future(coro)
    _background.add(task)

    def done(t: asyncio.Task) -> None:
        _background.discard(t)
        if briefing_key is not None:
            _briefing.discard(briefing_key)
        if not t.cancelled() and t.exception() is not None:
            log.error("team-mode: wake task failed", exc_info=t.exception())
    task.add_done_callback(done)
    return task


def _decide(root: Path, lead_id: str, now: float, away: bool) -> tuple[list[dict], dict | None, int]:
    """``(unread items, next_wake decision, last due/skip seq)`` for one lead, read fresh."""
    member = fold.fold_member(root, lead_id)
    # a room that used up its own budget wakes nobody: its items stay unread until the
    # owner adds budget there; the other rooms go on (limits.py "Token budgets")
    spent = limits.spent_rooms(root)
    items = [i for i in fold.unread(root, lead_id) if i["channel_id"] not in spent]
    if spent:
        member = {**member, "todos": {a: t for a, t in member["todos"].items() if t.get("channel_id") not in spent}}
    channels = {cid: fold.fold_channel(root, cid) for cid in fold.list_channels(root)}
    mark = max([d["seq"] for d in member["dues"]] + [s["seq"] for s in member["skips"]], default=0)
    names = {lid: l.get("handle") or "" for lid, l in fold.directory(root)["leads"].items()}
    return items, next_wake(lead_id, member, items, channels, now, batch_paused=away, names=names), mark


def decision_rooms(root: Path, lead_id: str, decision: dict) -> list[str]:
    """The rooms a wake is for (what its tokens are charged to): the rooms with unread
    items, and the room of an assignment it re-wakes for."""
    rooms = [c["channel_id"] for c in (decision.get("summary") or {}).get("channels") or []]
    todos = None
    for r in decision.get("reasons") or []:
        if r.startswith("rewake:"):
            todos = fold.fold_member(root, lead_id)["todos"] if todos is None else todos
            cid = (todos.get(r.split(":", 1)[1]) or {}).get("channel_id")
            if cid and cid not in rooms:
                rooms.append(cid)
    return rooms


def _write_due(root: Path, lead_id: str, decision: dict, brief_id: str | None, items: list[dict],
               now: float, why: str = "") -> int | None:
    """Charge one wake and write ``wake/due`` (with a rules brief when none is given).
    None when a token budget is spent. Call it holding the ledger lock."""
    if not limits.charge_wake(root, lead_id, now, rooms=decision_rooms(root, lead_id, decision)):
        return None
    if brief_id is None:
        brief_id = "B-" + hashlib.sha256(f"{lead_id}{now}".encode()).hexdigest()[:8]
        ledger.append(root, fold.member_file(lead_id), "secretary/briefed", "app",
                      {"brief_id": brief_id, "lane": "rules", **({"why": why} if why else {}),
                       "brief": _rules_brief(root, lead_id, items)})
    return ledger.append(root, fold.member_file(lead_id), "wake/due", "app", {**decision, "brief_id": brief_id})


def _triggered(items: list[dict], decision: dict) -> list[dict]:
    """The unread items that caused *decision* (its ``trigger`` pointers)."""
    want = {(c, s) for c, s in decision.get("trigger") or []}
    return [i for i in items if (i["channel_id"], i["seq"]) in want]


def _only_thanks(items: list[dict], decision: dict) -> bool:
    """Every item that caused this wake is a message that only says thanks."""
    new = _triggered(items, decision)
    return bool(new) and all(i["type"] in ("message/posted", "message/released")
                             and thanks_only((i.get("data") or {}).get("text", "")) for i in new)


def _write_skip(root: Path, lead_id: str, decision: dict, brief_id: str | None, reason: str,
                now: float) -> None:
    """``wake/skipped``: it covers the decision's items like a due, and they stay unread."""
    ledger.append(root, fold.member_file(lead_id), "wake/skipped", "app",
                  {"reason": reason, "upto": decision["upto"], "brief_id": brief_id,
                   "reasons": decision.get("reasons", []),
                   "rooms": [c["channel_id"] for c in decision["summary"]["channels"]]}, now=now)


async def _brief_then_wake(ctx: Any, root: Path, sec: Any, lead_id: str, lead: dict, items: list[dict],
                           decision: dict, mark: int, now: float, did: dict, stamp: float | None = None) -> None:
    """A wake the secretary may skip: brief first, then skip or wake. While the secretary
    runs, an @ to this lead wakes it on the fast path; if that (or anything else) wrote a
    due or skip meanwhile, or the lead read its inbox, this answer is dropped and the next
    pass decides again from what is unread then."""
    brief_id, skip = None, None
    try:
        # the secretary judges what is new since the last wake (the items that caused this
        # one), never the whole unread pile: older items were already passed over
        res = await sec.brief_for(ctx, root, lead_id, _triggered(items, decision) or items, skippable=True)
        brief_id, skip = res.get("brief_id"), res.get("skip")
    except Exception:  # noqa: BLE001 - brief_for promises not to raise; belt and braces
        log.exception("team-mode: secretary failed")
    with ledger.transaction(root):
        if limits.stopped(root):
            return
        _, again, mark_now = _decide(root, lead_id, now, _batch_pause(root, now))
        if again is None or mark_now != mark:
            return
        if skip:
            _write_skip(root, lead_id, decision, brief_id, skip, now)
            return
        seq = _write_due(root, lead_id, decision, brief_id, items, now)
        if seq is None:
            return
        did["dues"].append((lead_id, seq))
    if lead.get("bot"):
        await _wake_bot_lead(ctx, root, lead_id, lead["bot"], seq, now=stamp)


#: After a host refusal, wait this long before retry 1, 2 and 3; then give up and say so.
RETRY_BACKOFF_SECS = (30, 120, 600)

#: Host refusal codes in words a person reads in the room.
_REFUSED_WORDS = (
    ("bot_not_ticked", "it is not ticked under Bots this app can reach"),
    ("no_app_token", "the app is switched off"),
    ("host_without_app_token", "this Kiro Crew is too old to wake Bots from an app"),
    ("http_404", "the host does not know this Bot"),
    ("http_403", "the host did not allow it"),
    ("http_429", "the host is busy"),
    ("ClientError", "the host could not be reached"),
    ("TimeoutError", "the host did not answer in time"),
)


def refused_words(outcome: str) -> str:
    for code, words in _REFUSED_WORDS:
        if code in outcome:
            return words
    return "the host said no (" + outcome.removeprefix("refused:").strip()[:60] + ")"


def _retry_refused(ctx: Any, root: Path, now: float, stamp: float | None = None) -> list[asyncio.Task]:
    """Retry a Bot lead's newest ``wake/due`` that the host refused: 30 s, 2 min and 10 min
    after the last refusal. A fourth refusal writes ``wake/given_up`` and one system line
    in each room the due was for, so nobody waits on a Bot that was never woken."""
    tasks = []
    for lead_id, lead in identity.active_leads(root).items():
        if lead.get("kind") == "remote" or not lead.get("bot"):
            continue
        with ledger.transaction(root):
            m = fold.fold_member(root, lead_id)
            if not m["dues"]:
                continue
            due = m["dues"][-1]  # an older due is covered by the newest one: it points at everything unread
            seq = due["seq"]
            tries = m["refused"].get(seq, [])
            if not tries or seq in m["sent"] or seq in m["delivered"] or seq in m["gave_up"]:
                continue
            if (str(root), lead_id, seq) in _waking:
                continue
            if len(tries) > len(RETRY_BACKOFF_SECS):
                _give_up(root, lead_id, lead, due, m["refused_why"].get(seq, ""), now)
                continue
            if now - tries[-1] < RETRY_BACKOFF_SECS[len(tries) - 1]:
                continue
        tasks.append(_spawn(_wake_bot_lead(ctx, root, lead_id, lead["bot"], seq, now=stamp, attempt=len(tries))))
    return tasks


def _give_up(root: Path, lead_id: str, lead: dict, due: dict, outcome: str, now: float) -> None:
    name = lead.get("handle") or "a Bot"
    text = f"Could not wake {name}: {refused_words(outcome)}. Tried 4 times over about 13 minutes."
    rows = [(fold.member_file(lead_id), "wake/given_up", "app", {"due_seq": due["seq"], "outcome": outcome})]
    for c in (due.get("summary") or {}).get("channels", []):
        cid = c["channel_id"]
        file = fold.channel_file(cid)
        if ledger.is_mirror(root, file):
            continue  # a room another owner hosts: its rows come only from that host
        rows.append((file, "message/posted", "app",
                     {"msg_id": "M-" + hashlib.sha256(f"{cid}{lead_id}{due['seq']}".encode()).hexdigest()[:8],
                      "thread_id": None, "kind": "system", "mentions": [], "cc": [], "everyone": False,
                      "also_main": False, "reply_to": None, "answers": None, "chain": None, "text": text}))
    ledger.append_many(root, rows, now=now)


async def _wake_bot_lead(ctx: Any, root: Path, lead_id: str, bot: str, due_seq: int,
                         now: float | None = None, attempt: int = 0) -> str:
    """Wake a Bot lead for one ``wake/due`` through the host's Bot API and record how it
    went: ``wake/sent`` on success, ``wake/refused`` with the host's reason otherwise
    (``attempt`` 0 is the first try, 1-3 the retries of :func:`_retry_refused`)."""
    from . import bot_wake

    key = (str(root), lead_id, due_seq)
    _waking.add(key)
    try:
        outcome = await bot_wake.wake_and_log(ctx, bot, bot_wake.due_ref(lead_id, due_seq))
        kind = "wake/refused" if outcome.startswith("refused") else "wake/sent"
        ledger.append(root, fold.member_file(lead_id), kind, "app",
                      {"due_seq": due_seq, "outcome": outcome, **({"attempt": attempt} if attempt else {})},
                      now=now)
    finally:
        _waking.discard(key)
    return outcome


async def run_loop(ctx: Any, root: Path, stop: asyncio.Event, interval: float = LOOP_SECS) -> None:
    while not stop.is_set():
        try:
            # wait=False: a slow secretary or host call finishes in the background, and the
            # next pass still runs 2 s later for everyone else
            await tick(ctx, root, wait=False)
        except Exception:  # noqa: BLE001 - keep the loop alive; the next tick retries
            log.exception("team-mode: wake tick failed")
        try:
            from . import activity
            await activity.poll(ctx, root)  # busy/idle of Bots woken lately, for the room's live line
        except Exception:  # noqa: BLE001 - a status read must not stop the wakes
            log.exception("team-mode: activity poll failed")
        try:
            await asyncio.wait_for(stop.wait(), interval)
        except asyncio.TimeoutError:
            pass
