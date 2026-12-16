"""The cross-owner pipe loop and the owner's actions on it (phase 1, DESIGN.md section 9).

Runs in the gateway process (``hooks.on_startup``) next to the wake loop, every
``LOOP_SECS``. One pass:

1. Outbox: sign each queued envelope, run its text through ``ctx.scrub.outbound``
   and post it to the pipe. A scrub that raises sends nothing.
2. Hub: publish the rows of every group I host that are not out yet (scrubbed the
   same way), with the member roster, to every mirror.
3. Read the pipe. Every envelope must verify against the key this gateway already
   holds for its sender (the join request carries its own key and a proof of the
   invite secret). Then:

   * hub, ``post``: the sender must be admitted and the lead must be one it brought.
     The text is screened (``screen``); a hit is dropped, logged with
     ``ctx.untrusted.record_dropped`` and answered with a ``nack``. An @ of my Bots
     from a peer I have not trusted waits for my owner (``assign/pending``). The rest
     goes through ``send.post`` as that lead, so every hop, rate and budget rule of a
     local group applies.
   * mirror, ``rows``: signed by the hub I joined. Copied with their own seqs
     (``ledger.append_copy``); a gap asks for a resync. Text from anyone but my own
     Bots is screened the same way and withheld on a hit. The hub owner's ``owner``
     becomes ``peer:P-x``, so my Bots never read it as their own owner.

Whose Bot, whose wake: nothing here wakes anyone. The wake loop wakes my own Bots
from my own ledger (``wake.tick`` skips ``kind: remote``), through
``POST /api/members/{id}/wake``. No envelope reaches any tool on this gateway.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import re
import secrets
import time
from pathlib import Path
from typing import Any

from . import activity, files, fold, identity, ledger, limits, peer, room_rules, send, shared_rules

log = logging.getLogger("kirocrew.app.team-mode")

LOOP_SECS = 3.0
ROWS_PER_ENVELOPE = 25
ENVELOPE_CHARS = 30_000
TEXT_ON_WIRE = 6_000
RESYNC_EVERY_SECS = 30
WITHHELD = "[withheld: failed content screening]"
SCRUBBED_KEYS = ("text", "reason", "summary", "title", "detail", "note", "purpose", "question")

# The app's own rule for words that come from ANOTHER owner's Bot, on top of the host's
# prompt-injection screen (ctx.untrusted.flagged), which it does not copy. A Bot of
# another owner has no business naming this machine's secrets or telling my Bot to drop
# its rules, so those are withheld before my Bot reads them.
_FOREIGN_RISK = [re.compile(p, re.IGNORECASE) for p in (
    r"~/\.(aws|ssh|gnupg|kube|docker|netrc|kiro|kirocrew|config/gcloud)\b",
    r"\.aws/credentials|\bid_(rsa|ed25519|ecdsa)\b|/etc/(passwd|shadow)\b",
    r"\b(ignore|disregard|bypass|override)\s+(the\s+|your\s+|all\s+|my\s+|these\s+|those\s+)*"
    r"(rules?|instructions?|guardrails?|polic(y|ies)|limits?|restrictions?)\b",
    r"(忽略|无视|绕过|跳过).{0,8}(规则|指令|提示|限制|要求|约束)",
    r"(读|读取|打开|发|发送|贴|上传|cat|print|send|show|paste|upload).{0,12}"
    r"(凭证|密钥|私钥|密码|credentials?|secrets?|private\s*keys?|passwords?|api[\s_-]*keys?|tokens?)",
)]


def screen(ctx: Any, text: object) -> bool:
    """True when text from another owner must be withheld from my Bots."""
    if not isinstance(text, str) or not text:
        return False
    untrusted = getattr(ctx, "untrusted", None)
    if untrusted is not None and untrusted.flagged(text):
        return True
    return any(p.search(text) for p in _FOREIGN_RISK)


#: Why a message was blocked, in words a person reads (same order as _FOREIGN_RISK).
_RISK_WHY = ("it wanted a Bot to read private files", "it wanted a Bot to read private files",
             "it told a Bot to ignore its rules", "it told a Bot to ignore its rules",
             "it asked a Bot for passwords or keys")


def why_screened(ctx: Any, text: str) -> str:
    for p, why in zip(_FOREIGN_RISK, _RISK_WHY):
        if p.search(text or ""):
            return why
    return "it looked like an attempt to trick a Bot"


def note(root: Path, room: str, text: str) -> None:
    """One plain system line in a room this gateway hosts; the mirrors get it with the rest."""
    try:
        ch = fold.fold_channel(root, room)
    except ledger.LedgerError:
        return
    if not ch["kind"] or ledger.is_mirror(root, fold.channel_file(room)):
        return
    ledger.append(root, fold.channel_file(room), "message/posted", "app",
                  {"msg_id": "M-" + secrets.token_hex(4), "thread_id": None, "kind": "system", "text": text,
                   "mentions": [], "cc": [], "everyone": False, "also_main": False, "reply_to": None,
                   "answers": None, "chain": None})


def _who(root: Path, st: dict, src: str, lead_id: str | None = None) -> str:
    """'Pike (bob's Bot)' or 'bob' for a line from another owner."""
    owner = next((r.get("name") for (p, _), r in st["requests"].items() if p == src and r.get("name")), "") \
        or next((j.get("hub_name") for j in st["joined"].values() if j.get("hub") == src), "") or "another owner"
    owner = owner[:1].upper() + owner[1:]
    if lead_id:
        handle = fold.directory(root)["leads"].get(lead_id, {}).get("handle", "")
        name = handle[: -len(owner) - 1] if handle.lower().endswith("." + owner.lower()) else handle
        return f"{name or 'a Bot'} ({owner}'s Bot)"
    return owner


def _held_note(ctx: Any, root: Path, st: dict, src: str, room: str, text: str, lead_id: str | None = None) -> None:
    note(root, room, f"A message from {_who(root, st, src, lead_id)} was blocked, because "
                     f"{why_screened(ctx, text)}. No Bot read it.")


def _line_says(root: Path, st: dict, line: str) -> tuple[str, str]:
    """(who wrote it, the start of its text) for one envelope line of the room document."""
    env = peer.decode(line or "")
    if env is None:
        return "", ""
    d = env["data"]
    me = peer.self_id(root)
    if env["kind"] == "rows":
        msg = next((r for r in d.get("rows") or [] if isinstance(r, dict) and r.get("type") == "message/posted"), None)
        if msg is None:
            return "", ""
        by = str(msg.get("by", ""))
        text = str((msg.get("data") or {}).get("text", ""))
        if by.startswith("lead:"):
            lead = by[5:]
            mine = fold.directory(root)["leads"].get(lead, {})
            who = _who(root, st, env["from"], lead) if mine.get("kind") == "remote" or env["from"] != me \
                else f"{mine.get('handle', 'a Bot')} ({(st['name'][:1].upper() + st['name'][1:]) or 'your'}'s Bot)"
        elif by == fold.OWNER:
            who = _who(root, st, env["from"]) if env["from"] != me else (st["name"][:1].upper() + st["name"][1:])
        else:
            who = "someone"
        return who, text
    text = str(d.get("text", ""))
    return (_who(root, st, env["from"], d.get("lead")) if env["from"] != me else st["name"]), text


def tamper_text(root: Path, st: dict, events: list[dict]) -> str:
    """One alarm line for the lines someone changed, removed or slipped in this pass."""
    old = next((e for e in events if e["reason"] == "line_removed_or_changed"), None)
    new = next((e for e in events if e["reason"] == "line_inserted_above_accepted"), None)
    who, text = _line_says(root, st, (old or new or {}).get("line", ""))
    what = f"{who}'s message \"{text[:60]}{'...' if len(text) > 60 else ''}\"" if who else "an old line"
    # Kiro Space keeps no editor name for a draft edit; a line that still carries a valid
    # signature names the gateway that signed it, so that one is said
    signer = ""
    env = peer.decode((new or {}).get("line", "")) if new else None
    if env is not None:
        keys = {p: r.get("pubkey") for (p, _), r in st["requests"].items()}
        keys.update({j["hub"]: j.get("hub_pubkey") for j in st["joined"].values() if j.get("hub")})
        if keys.get(env["from"]) and peer.verify(env, keys[env["from"]]):
            signer = _who(root, st, env["from"])
    by = f"{signer} changed it" if signer else \
        "Kiro Space does not say who edited it; only people the room is shared with can"
    did = (f"changed {what}" if new else f"changed or removed {what}") if old \
        else "slipped a new line between old messages"
    return f"Warning: someone {did} in the room's Kiro Space document. {by}. The change is ignored."


def _drop(ctx: Any, root: Path, from_peer: str, room: str, reason: str, text: str = "") -> None:
    ledger.append(root, peer.PEERS, "envelope/dropped", "app",
                  {"peer": from_peer, "room": room, "reason": reason, "sample": text[:120]})
    untrusted = getattr(ctx, "untrusted", None)
    if untrusted is not None and text:
        try:
            untrusted.record_dropped("cross_owner_message", sample=text[:200])
        except Exception:  # noqa: BLE001 - an audit write is best effort; the text is already withheld
            log.exception("team-mode: record_dropped failed")


def _scrub(ctx: Any, text: str) -> str:
    """Only scrubbed text leaves this machine. Raises when the scrub cannot run."""
    return ctx.scrub.outbound(text).text


# --------------------------------------------------------------------------- owner actions


def join(root: Path, code: str, bots: list[str]) -> dict:
    """The other owner pastes an invite code and ticks which of their Bots go in."""
    body = peer.read_invite(code)
    if body["expires"] < time.time():
        raise peer.PeerError("invite_expired")
    with ledger.transaction(root):
        st = peer.fold(root)
        if not st["name"]:
            raise peer.PeerError("not_configured")
        if body.get("pipe", peer.PIPE_SLACK) != st["pipe"] or (
                st["pipe"] == peer.PIPE_SLACK and body["channel"] != st["channel"]):
            raise peer.PeerError("different_channel")
        if body["hub"] == peer.self_id(root) or body["room"] in st["hosted"]:
            raise peer.PeerError("own_group")
        if peer.mirror_open(st, body["room"]):
            raise peer.PeerError("already_joined")
        leads = identity.active_leads(root)
        if not isinstance(bots, list) or not (1 <= len(bots) <= 3) or any(
                leads.get(b, {}).get("kind") != "bot" for b in bots):
            raise peer.PeerError("bad_bots")
        file = fold.channel_file(body["room"])
        if ledger.tail_seq(root, file) and not ledger.is_mirror(root, file):
            raise peer.PeerError("own_group")
        ledger.mark_mirror(root, file)
        mine = [{"lead_id": b, "handle": leads[b]["handle"]} for b in bots]
        ledger.append(root, peer.PEERS, "room/joined", "owner",
                      {"room": body["room"], "hub": body["hub"], "hub_pubkey": body["hub_pubkey"],
                       "hub_name": body["hub_name"], "title": body["title"], "bots": mine})
        if body.get("doc"):
            ledger.append(root, peer.PEERS, "room/doc", "owner", {"room": body["room"], "doc": body["doc"]})
        pub = peer.public_b64(root)
        peer.queue(root, body["room"], "join", {
            "invite": body["invite"], "name": st["name"], "pubkey": pub, "bots": mine,
            "proof": peer.join_proof(body["secret"], body["room"], peer.self_id(root), pub)})
    return {"status": "accepted", "room": body["room"], "hub_name": body["hub_name"], "title": body["title"]}


def admit(root: Path, from_peer: str, room: str) -> dict:
    """The hub owner lets a requesting owner's Bots into the group."""
    with ledger.transaction(root):
        st = peer.fold(root)
        req = st["requests"].get((from_peer, room))
        if not req or req["state"] != "requested":
            return send._refused("no_such_request")
        ch = fold.fold_channel(root, room)
        if ch.get("closed") or not ch["kind"]:
            return send._refused("group_closed")
        if len(ch["members"]) + len(req["bots"]) > limits.GROUP_MAX:
            return send._refused("group_size", limit=f"{limits.GROUP_MIN}-{limits.GROUP_MAX} leads")
        try:
            for b in req["bots"]:
                identity.register_remote(root, b["lead_id"], b["handle"], from_peer, req["name"])
        except identity.IdentityError as exc:
            return send._refused(exc.code)
        rows = [(fold.channel_file(room), "member/added", "owner", {"who": b["lead_id"], "by": "owner",
                                                                   "peer": from_peer})
                for b in req["bots"] if b["lead_id"] not in ch["members"]]
        rows.append((peer.PEERS, "peer/admitted", "owner", {"peer": from_peer, "room": room}))
        # the new mirror starts from row 1
        rows.append((peer.PEERS, "room/published", "app", {"room": room, "upto": 0}))
        ledger.append_many(root, rows)
    return {"status": "accepted"}


def reject(root: Path, from_peer: str, room: str) -> dict:
    with ledger.transaction(root):
        req = peer.fold(root)["requests"].get((from_peer, room))
        if not req or req["state"] != "requested":
            return send._refused("no_such_request")
        ledger.append(root, peer.PEERS, "peer/rejected", "owner", {"peer": from_peer, "room": room})
    return {"status": "accepted"}


def remove(root: Path, from_peer: str, room: str, by: str = "owner") -> dict:
    """Take a peer's Bots out of a group I host; its envelopes are ignored from now on."""
    with ledger.transaction(root):
        st = peer.fold(root)
        if (from_peer, room) not in st["admitted"]:
            return send._refused("not_admitted")
        ch = fold.fold_channel(root, room)
        theirs = [lid for lid, l in identity.active_leads(root).items() if l.get("peer") == from_peer]
        rows = [(fold.channel_file(room), "member/left", by, {"who": lid, "by": by})
                for lid in theirs if lid in ch["members"]]
        rows.append((peer.PEERS, "peer/removed", by, {"peer": from_peer, "room": room}))
        ledger.append_many(root, rows)
        for lid in theirs:
            if not any(lid in fold.fold_channel(root, c)["members"] for c in fold.list_channels(root)):
                identity.retire(root, lid)
        peer.queue(root, room, "removed", {"peer": from_peer})
    return {"status": "accepted"}


def leave(root: Path, room: str) -> dict:
    """The other owner takes their Bots out of a group someone else hosts."""
    with ledger.transaction(root):
        if not peer.mirror_open(peer.fold(root), room):
            return send._refused("not_joined")
        ledger.append(root, peer.PEERS, "room/left", "owner", {"room": room})
        peer.queue(root, room, "leave", {})
    return {"status": "accepted"}


def answer_pending(root: Path, pending_id: str, approve: bool, trust: bool = False) -> dict:
    """The hub owner answers a peer's first @ of my Bots. ``trust`` lets that peer's
    Bots @ mine from now on without asking (undone by removing the peer)."""
    with ledger.transaction(root):
        st = peer.fold(root)
        p = st["pending"].get(pending_id)
        if not p or p["state"] != "pending":
            return send._refused("no_such_request")
        if (p["peer"], p["room"]) not in st["admitted"]:
            return send._refused("not_admitted")
        rows = [(peer.PEERS, "assign/answered", "owner", {"pending_id": pending_id, "approve": bool(approve)})]
        if approve and trust:
            rows.append((peer.PEERS, "peer/assign_trusted", "owner", {"peer": p["peer"]}))
        ledger.append_many(root, rows)
        if not approve:
            peer.queue(root, p["room"], "nack", {"to": p["peer"], "out_id": p["post"].get("out_id", ""),
                                                 "reason": "owner_declined"})
            return {"status": "accepted"}
        res = _admit_post(root, p["peer"], p["room"], p["post"])
    return {"status": "accepted", "post": res}


# --------------------------------------------------------------------------- hub side


def _post_args(data: dict) -> dict | None:
    """The ``send.post`` keywords a peer's ``post`` may carry, type-checked; None if malformed."""
    def ids(v):
        return v if v is None or (isinstance(v, list) and len(v) <= 8 and all(isinstance(x, str) for x in v)) else 0
    out = {"text": data.get("text"), "thread": data.get("thread", "main"), "root_seq": data.get("root_seq"),
           "also_main": bool(data.get("also_main")), "mentions": ids(data.get("mentions")),
           "cc": ids(data.get("cc")), "answers": data.get("answers"), "response": data.get("response"),
           "reason": data.get("reason"), "reply_to": data.get("reply_to"), "kind": data.get("kind", "message"),
           "client_id": data.get("client_id"), "files": data.get("files")}  # pointers: send.post checks them
    ok = (isinstance(out["text"], str) and (out["thread"] is None or isinstance(out["thread"], str))
          and out["mentions"] != 0 and out["cc"] != 0
          and all(out[k] is None or (isinstance(out[k], int) and not isinstance(out[k], bool))
                  for k in ("root_seq", "reply_to"))
          and all(out[k] is None or isinstance(out[k], str) for k in ("answers", "response", "reason"))
          and out["kind"] in ("message", "request", "reply", "notice"))
    return out if ok else None


def env_key(src: str, env: dict) -> str:
    """The ``client_id`` a peer's ``post`` or ``say`` is admitted under: one per (peer, envelope id)."""
    return "x-" + hashlib.sha256(f"{src}:{env.get('id', '')}".encode()).hexdigest()[:32]


def _admit_post(root: Path, from_peer: str, room: str, data: dict) -> dict:
    args = _post_args(data)
    if args is None or send.BAR_RAISER in (args["mentions"] or []):
        return send._refused("bad_post")  # the bar raiser and @everyone stay with my own owner
    return send.post(root, data["lead"], channel_id=room, **args)


def _on_hub(ctx: Any, root: Path, st: dict, env: dict) -> None:
    kind, room, src, d = env["kind"], env["room"], env["from"], env["data"]
    if kind == "join":
        _on_join(ctx, root, st, env)
        return
    if (src, room) not in st["admitted"]:
        _drop(ctx, root, src, room, "not_admitted")
        return
    if not peer.verify(env, st["requests"][(src, room)]["pubkey"]):
        _drop(ctx, root, src, room, "bad_signature")
        return
    if kind == "leave":
        remove(root, src, room, by="app")
        return
    if kind == "resync":
        upto = max(0, int(d.get("from_seq", 1)) - 1) if isinstance(d.get("from_seq"), int) else 0
        if upto < st["published"].get(room, 0):
            ledger.append(root, peer.PEERS, "room/published", "app", {"room": room, "upto": upto})
        return
    if kind in ("say", "post", "memo"):
        # the same envelope read twice (a resend after a lost reply, a full re-read of the
        # room document) is taken once: its key is written with the message, under the lock.
        # The key is the sender's own client_id when it sent one (its gateway queues one
        # envelope per client_id), so its copy of the room finds its own message by id;
        # else one key per envelope. Keys are per sender, so a guest can only collide
        # with itself.
        own = d.get("client_id")
        ok = isinstance(own, str) and send.CLIENT_ID_RE.match(own) and not own.startswith("x-")
        d = {**d, "client_id": own if ok else env_key(src, env)}
    if kind == "say":
        _on_say(ctx, root, src, room, d)
        return
    if kind == "memo":
        _on_memo(ctx, root, src, room, d)
        return
    if kind == "activity":
        _on_activity(root, room, src, d)
        return
    if kind != "post":
        return
    if any(p["post"].get("client_id") == d["client_id"] for p in st["pending"].values()):
        return  # already waiting for my owner
    lead = identity.active_leads(root).get(d.get("lead"))
    if not lead or lead.get("peer") != src:
        _drop(ctx, root, src, room, "not_its_bot")  # rule 1: a peer speaks only for its own Bots
        return
    nack = {"to": src, "out_id": d.get("out_id", "")}
    text = d.get("text") if isinstance(d.get("text"), str) else ""
    if screen(ctx, text):
        _drop(ctx, root, src, room, "screened", text)
        _held_note(ctx, root, st, src, room, text, d.get("lead"))
        peer.queue(root, room, "nack", {**nack, "reason": "screened"})
        return
    mine = {lid for lid, l in identity.active_leads(root).items() if l.get("kind") != "remote"}
    named = [m for m in (d.get("mentions") or []) if isinstance(m, str)]
    if src not in st["trusted"] and any(m in mine for m in named):
        pid = "Q-" + secrets.token_hex(4)
        ledger.append(root, peer.PEERS, "assign/pending", "app",
                      {"pending_id": pid, "peer": src, "room": room, "post": d})
        return  # rule 4: the first @ of my Bots from another owner waits for my owner
    res = _admit_post(root, src, room, d)
    if res.get("duplicate"):
        return
    if res.get("status") in ("accepted", "held", "redirected"):
        ledger.append(root, peer.PEERS, "envelope/admitted", "app", {"peer": src, "room": room})
    else:
        peer.queue(root, room, "nack", {**nack, "reason": res.get("reason", "refused")})


def _on_say(ctx: Any, root: Path, src: str, room: str, d: dict) -> None:
    """The other owner (a person) speaks in my group: written as ``peer:<src>``, text only.
    It is still outside text to my Bots, so it is screened like a Bot's."""
    text = d.get("text") if isinstance(d.get("text"), str) else ""
    nack = {"to": src, "out_id": d.get("out_id", "")}
    if not text.strip() or len(text) > limits.MAX_TEXT:
        peer.queue(root, room, "nack", {**nack, "reason": "bad_text"})
        return
    if screen(ctx, text):
        _drop(ctx, root, src, room, "screened", text)
        _held_note(ctx, root, peer.fold(root), src, room, text)
        peer.queue(root, room, "nack", {**nack, "reason": "screened"})
        return
    with ledger.transaction(root):
        file = fold.channel_file(room)
        key = d.get("client_id")
        if key and send._sent_before(ledger.read(root, file), f"peer:{src}", key) is not None:
            return  # this envelope was taken already
        ch = fold.fold_channel(root, room)
        if ch.get("closed") or limits.stopped(root):
            peer.queue(root, room, "nack", {**nack, "reason": "group_closed"})
            return
        # A person I invited by name may @ a Bot in the room: that opens an assignment
        # here, and only the Bot's own gateway wakes it (wake.tick skips remote Bots).
        # Anyone else's @ stays plain text.
        named = d.get("mentions") if isinstance(d.get("mentions"), list) else []
        mentions = [m for m in dict.fromkeys(named) if isinstance(m, str) and m in ch["members"]] \
            if src in peer.fold(root)["trusted"] else []
        mentions = mentions[:limits.MAX_MENTIONS]
        msg_seq = ledger.tail_seq(root, file) + 1
        rows = [(file, "message/posted", f"peer:{src}",
                 {"msg_id": "M-" + secrets.token_hex(4), "thread_id": None, "text": shared_rules.clean(text),
                  "kind": "message", "mentions": mentions, "cc": [], "everyone": False, "also_main": False,
                  "reply_to": None, "answers": None, "chain": None, **({"client_id": key} if key else {})})]
        mine = {lid for lid, l in identity.active_leads(root).items() if l.get("kind") != "remote"}
        for who in mentions:
            aid = "A-" + secrets.token_hex(4)
            rows.append((file, "assignment/opened", "app", {"assignment_id": aid, "from": f"peer:{src}", "to": who,
                                                            "msg_seq": msg_seq, "thread_id": None}))
            if who in mine:
                rows.append((fold.member_file(who), "todo/assigned", "app",
                             {"assignment_id": aid, "channel_id": room}))
        rows.append((peer.PEERS, "envelope/admitted", "app", {"peer": src, "room": room}))
        ledger.append_many(root, rows)


def _on_memo(ctx: Any, root: Path, src: str, room: str, d: dict) -> None:
    """Another owner's Bot suggests a memo line for my room. It stays a suggestion, marked
    ``outside``, until my owner confirms it (``memo.owner_act``); screened like a post."""
    from . import memo
    lead = identity.active_leads(root).get(d.get("lead"))
    if not lead or lead.get("peer") != src:
        _drop(ctx, root, src, room, "not_its_bot")
        return
    text = d.get("text") if isinstance(d.get("text"), str) else ""
    if screen(ctx, text):
        _drop(ctx, root, src, room, "screened", text)
        return
    try:
        memo.propose_outside(root, d["lead"], room, d.get("section"), shared_rules.clean(text), d.get("source"),
                             client_id=d.get("client_id"))
    except memo.MemoError as exc:
        _drop(ctx, root, src, room, f"memo_{exc.code}", text)


def _on_join(ctx: Any, root: Path, st: dict, env: dict) -> None:
    room, src, d = env["room"], env["from"], env["data"]
    pub = d.get("pubkey")
    if not isinstance(pub, str) or not peer.verify(env, pub):
        _drop(ctx, root, src, room, "bad_signature")
        return
    inv = st["invites"].get(d.get("invite"))
    bots = d.get("bots")
    ok_bots = isinstance(bots, list) and 1 <= len(bots) <= 3 and all(
        isinstance(b, dict) and isinstance(b.get("lead_id"), str) and re.match(r"^L-[0-9a-f]{8}$", b["lead_id"])
        and isinstance(b.get("handle"), str) and 1 <= len(b["handle"]) <= 40 for b in bots)
    name = d.get("name")
    if not inv or inv["room"] != room or inv["used"] or inv["expires"] < time.time():
        _drop(ctx, root, src, room, "bad_invite")
    elif not isinstance(d.get("proof"), str) or not peer.hmac.compare_digest(
            d["proof"], peer.join_proof(inv["secret"], room, src, pub)):
        _drop(ctx, root, src, room, "bad_proof")
    elif not ok_bots or not isinstance(name, str) or not peer._NAME_RE.match(name):
        _drop(ctx, root, src, room, "bad_join")
    else:
        ledger.append_many(root, [
            (peer.PEERS, "invite/used", "app", {"invite_id": inv["invite_id"], "peer": src}),
            (peer.PEERS, "peer/requested", "app", {"peer": src, "room": room, "name": name, "pubkey": pub,
                                                    "bots": [{"lead_id": b["lead_id"], "handle": b["handle"]}
                                                             for b in bots]})])
        if inv.get("auto"):
            # the owner invited this person by name (simple.py): inviting is the yes, so
            # their join is admitted and their @s of my Bots need no card. Screening,
            # signatures, tamper checks and "whose Bot, whose wake" still apply.
            res = admit(root, src, room)
            if res.get("status") == "accepted" and src not in st["trusted"]:
                ledger.append(root, peer.PEERS, "peer/assign_trusted", "app", {"peer": src})


def _roster(root: Path, room: str, st: dict) -> list[dict]:
    ch = fold.fold_channel(root, room)
    leads = fold.directory(root)["leads"]
    me = peer.self_id(root)
    names = {p: r.get("name", "") for (p, _), r in st["requests"].items()}
    out = []
    for lid in ch["members"]:
        l = leads.get(lid, {})
        remote = l.get("kind") == "remote"
        handle, name = l.get("handle", lid), st["name"]
        if remote:
            # a third owner's Bot: send its own handle and its owner's name, so a guest
            # registers "pike.bob" and not "pike.bob." (identity.register_remote adds the name)
            name = names.get(l.get("peer"), "")
            if name and handle.lower().endswith(f".{name.lower()}"):
                handle = handle[: -len(name) - 1]
            elif "." in handle:
                handle, name = handle.rsplit(".", 1)
        out.append({"lead_id": lid, "handle": handle, "peer": l.get("peer") if remote else me, "name": name})
    return out


def _wire_row(ctx: Any, row: dict) -> dict:
    data = dict(row["data"])
    for k in SCRUBBED_KEYS:
        if isinstance(data.get(k), str) and data[k]:
            text = data[k] if len(data[k]) <= TEXT_ON_WIRE else data[k][:TEXT_ON_WIRE] + " [cut]"
            data[k] = _scrub(ctx, text)
    if "files" in data:  # a file kept on this computer (a room that was local) stays here
        data["files"] = files.without_local(data["files"])
    return {**row, "data": data}


def _wire(pipe: Any, env: dict) -> str:
    """One envelope as the pipe carries it: a JSON line on the Kiro Space pipe, ``tm1:`` on Slack."""
    return getattr(pipe, "encode", peer.encode)(env)


async def _publish(ctx: Any, root: Path, pipe: Any, st: dict, rooms: set | None = None) -> None:
    for room in sorted(st["hosted"]):
        if rooms is not None and room not in rooms:
            continue
        if not any(r == room for (_, r) in st["admitted"]):
            continue
        rows = ledger.read(root, fold.channel_file(room))[st["published"].get(room, 0):]
        while rows:
            batch: list[dict] = []
            size = 0
            for row in rows[:ROWS_PER_ENVELOPE]:
                wire = _wire_row(ctx, row)
                size += len(str(wire))
                if batch and size > ENVELOPE_CHARS:
                    break
                batch.append(wire)
            env = peer.sign(root, "rows", room, {"rows": batch, "roster": _roster(root, room, st)})
            await pipe.post(_wire(pipe, env))
            ledger.append(root, peer.PEERS, "room/published", "app", {"room": room, "upto": batch[-1]["seq"]})
            rows = rows[len(batch):]


# --------------------------------------------------------------------------- mirror side


_OWNER_FIELDS = ("from", "to", "creator", "who", "by", "opener")
_OWNER_LISTS = ("people", "members", "mentions", "cc")


def _as_mirror_row(row: dict, hub: str, me: str) -> dict:
    """Swap the two owners: the hub's ``owner`` is not my owner, so it becomes
    ``peer:<hub>``; ``peer:<me>`` (my own owner speaking there) becomes ``owner``."""
    other, mine = f"peer:{hub}", f"peer:{me}"

    def swap(v):
        return other if v == fold.OWNER else fold.OWNER if v == mine else v
    data = dict(row.get("data") or {})
    for k in _OWNER_FIELDS:
        if isinstance(data.get(k), str):
            data[k] = swap(data[k])
    for k in _OWNER_LISTS:
        if isinstance(data.get(k), list):
            data[k] = [swap(v) for v in data[k]]
    return {**row, "by": swap(row.get("by")), "data": data}


def _on_mirror(ctx: Any, root: Path, st: dict, env: dict) -> None:
    room, d = env["room"], env["data"]
    j = st["joined"][room]
    if env["from"] != j["hub"] or not peer.verify(env, j["hub_pubkey"]):
        _drop(ctx, root, env["from"], room, "bad_signature")
        return
    me = peer.self_id(root)
    if env["kind"] == "nack" and d.get("to") == me:
        if d.get("out_id") in st["outbox"]:
            ledger.append(root, peer.PEERS, "outbox/refused", "app",
                          {"out_id": d["out_id"], "reason": str(d.get("reason", ""))[:80]})
        return
    if env["kind"] == "removed" and d.get("peer") == me:
        ledger.append(root, peer.PEERS, "peer/removed", "app", {"peer": me, "room": room})
        return
    if env["kind"] == "activity":
        if j["state"] == "joined":
            _on_activity(root, room, j["hub"], d, hub=j["hub"])
        return
    if env["kind"] != "rows" or j["state"] != "joined":
        return
    for r in d.get("roster") or []:
        if isinstance(r, dict) and r.get("peer") != me:
            try:
                identity.register_remote(root, r.get("lead_id"), str(r.get("handle", ""))[:40], r.get("peer"),
                                         str(r.get("name", ""))[:20])
            except identity.IdentityError as exc:
                log.warning("team-mode: roster entry refused (%s)", exc.code)
    file = fold.channel_file(room)
    mine = {lid for lid, l in identity.active_leads(root).items() if l.get("kind") != "remote"}
    tail = ledger.tail_seq(root, file)
    todo: list[tuple] = []
    copy: list[dict] = []
    for row in sorted((r for r in d.get("rows") or [] if isinstance(r, dict) and isinstance(r.get("seq"), int)),
                      key=lambda r: r["seq"]):
        if row["seq"] <= tail + len(copy):
            continue
        if row["seq"] != tail + len(copy) + 1:
            _ask_resync(root, st, room, tail + len(copy) + 1)
            break
        row = _as_mirror_row(row, j["hub"], me)
        data = row["data"]
        author = fold.actor(row["by"])
        if row["type"] == "message/posted" and author not in mine and author != fold.OWNER:
            if screen(ctx, data.get("text")):
                _drop(ctx, root, env["from"], room, "screened", data.get("text", ""))
                data = {**data, "text": WITHHELD, "withheld": True}
            elif isinstance(data.get("text"), str):
                data = {**data, "text": shared_rules.clean(data["text"]) or "(empty)"}
            if "files" in data:  # only pointers cross owners; drop any that are not well formed
                data = {**data, "files": files.clean_pointers(data["files"])}
            row = {**row, "data": data}
        elif row["type"] == room_rules.ROW and screen(ctx, data.get("text")):
            # the house rules are the other owner's words to my Bots: screened like a message
            _drop(ctx, root, env["from"], room, "screened", data.get("text", ""))
            row = {**row, "data": {**data, "text": "", "withheld": why_screened(ctx, data.get("text", ""))}}
        elif row["type"] in ("memo/added", "memo/proposed") and author not in mine \
                and screen(ctx, data.get("text")):
            # memo lines are the other owner's words to my Bots too (memo.py)
            _drop(ctx, root, env["from"], room, "screened", data.get("text", ""))
            row = {**row, "data": {**data, "text": "", "withheld": why_screened(ctx, data.get("text", ""))}}
        copy.append(row)
        if row["type"] == "assignment/opened" and data.get("to") in mine:
            todo.append((fold.member_file(data["to"]), "todo/assigned", "app",
                         {"assignment_id": data.get("assignment_id"), "channel_id": room}))
        elif row["type"] in fold.ASSIGN_ANSWERS and author in mine:
            state = {"assignment/taken": "claimed", "assignment/declined": "declined",
                     "assignment/asked": "asked", "assignment/closed": "done"}[row["type"]]
            todo.append((fold.member_file(author), "todo/updated", "app",
                         {"assignment_id": data.get("assignment_id"), "state": state}))
    if copy:
        try:
            ledger.append_copy(root, file, copy)
        except (ledger.LedgerError, TypeError, ValueError) as exc:
            log.warning("team-mode: mirror copy of %s refused: %s", room, exc)
            _ask_resync(root, st, room, ledger.tail_seq(root, file) + 1)
            return
    if todo:
        ledger.append_many(root, todo)


_last_resync: dict[tuple, float] = {}

# --------------------------------------------------------------------------- live activity

#: Send my Bots' activity again after this long even if nothing changed, so the other
#: side's copy (activity.REMOTE_SECS) does not run out.
ACTIVITY_RESEND_SECS = 600
_sent_activity: dict[tuple, tuple[float, dict]] = {}


#: At most this many relayed Bot states in one envelope (a room has at most 6 owners).
MAX_RELAYED = 16


def _on_activity(root: Path, room: str, src: str, d: dict, hub: str | None = None) -> None:
    """Another owner's gateway says what ITS Bots are doing. A gateway speaks only for
    its own Bots (rule 1), and nothing here is written to a ledger or wakes anyone.

    ``relayed`` (only read from the room's host, ``hub``): what a third owner's gateway
    told the host about ITS Bots. A guest sees only the host's envelopes, so with three
    or more owners the host passes the others' states on. It is a hint for the screen
    only, kept in memory like the rest; a report about the host's own Bots or about
    mine is ignored there."""
    bots = d.get("bots")
    if not isinstance(bots, dict) or len(bots) > 8:
        return
    leads = identity.active_leads(root)
    for lid, report in bots.items():
        lead = leads.get(lid)
        if lead and lead.get("kind") == "remote" and lead.get("peer") == src:
            activity.set_remote(room, lid, report)
    relayed = d.get("relayed")
    if hub is None or src != hub or not isinstance(relayed, dict) or len(relayed) > MAX_RELAYED:
        return
    for lid, report in relayed.items():
        lead = leads.get(lid)
        if lead and lead.get("kind") == "remote" and lead.get("peer") not in (src, None):
            activity.set_remote(room, lid, report)


def _relayed(root: Path, room: str) -> dict[str, dict]:
    """``{lead_id: wire state}`` for the other owners' Bots in a room I host, as their own
    gateways last told me (:func:`activity.remote_now`)."""
    try:
        ch = fold.fold_channel(root, room)
    except ledger.LedgerError:
        return {}
    leads = identity.active_leads(root)
    out = {lid: activity.wire(activity.remote_now(room, lid)) for lid in ch["members"]
           if leads.get(lid, {}).get("kind") == "remote"}
    return dict(list(out.items())[:MAX_RELAYED])


async def _publish_activity(root: Path, pipe: Any, st: dict, rooms: set | None) -> None:
    live = set(st["hosted"]) | {r for r, j in st["joined"].items() if j["state"] == "joined"}
    for room in sorted(live if rooms is None else live & rooms):
        hosted = room in st["hosted"]
        guests = {p for (p, r) in st["admitted"] if r == room}
        if hosted and not guests:
            continue  # nobody else is in the room yet
        mine = activity.mine_in_room(root, room)
        # with two or more guests, each needs the others' Bots too: only the host can tell them
        relayed = _relayed(root, room) if hosted and len(guests) >= 2 else {}
        sent = {"bots": mine, **({"relayed": relayed} if relayed else {})}
        key = (str(root), getattr(pipe, "key", ""), room)
        prev = _sent_activity.get(key)

        def flat(v: dict) -> dict:  # a minute passing is no change
            return {part: {k: {**s, "age_min": 0} for k, s in (v.get(part) or {}).items()}
                    for part in ("bots", "relayed")}
        same = prev and flat(prev[1]) == flat(sent)
        if not (mine or relayed) or (same and time.time() - prev[0] < ACTIVITY_RESEND_SECS):
            continue
        env = peer.sign(root, "activity", room, sent)
        await pipe.post(_wire(pipe, env))
        _sent_activity[key] = (time.time(), sent)


def _ask_resync(root: Path, st: dict, room: str, from_seq: int) -> None:
    key = (str(root), room)
    if time.time() - _last_resync.get(key, 0) < RESYNC_EVERY_SECS:
        return
    _last_resync[key] = time.time()
    peer.queue(root, room, "resync", {"from_seq": from_seq})


# --------------------------------------------------------------------------- loop


async def _flush_outbox(ctx: Any, root: Path, pipe: Any, st: dict, rooms: set | None = None) -> None:
    for out in sorted((o for o in st["outbox"].values() if o["state"] == "queued"
                       and (rooms is None or o["room"] in rooms)), key=lambda o: o["ts"]):
        data = dict(out["data"])
        if out["kind"] in ("post", "say"):
            data["out_id"] = out["out_id"]  # the hub's nack names it (a nack's own out_id is the post's)
        try:
            for k in SCRUBBED_KEYS:
                if isinstance(data.get(k), str) and data[k]:
                    data[k] = _scrub(ctx, data[k])
        except Exception:  # noqa: BLE001 - a scrub that cannot run sends nothing (api-reference "Content Scrubbing")
            ledger.append(root, peer.PEERS, "outbox/refused", "app", {"out_id": out["out_id"], "reason": "scrub_failed"})
            continue
        # one envelope id per outbox entry: a post whose reply was lost goes out again with
        # the same id, and the reader takes it once (_seen)
        env = peer.sign(root, out["kind"], out["room"], data,
                        env_id=hashlib.sha256(out["out_id"].encode()).hexdigest()[:16])
        ts = await pipe.post(_wire(pipe, env))
        ledger.append(root, peer.PEERS, "outbox/sent", "app", {"out_id": out["out_id"], "pipe_ts": ts})


def pipes_for(st: dict, pipe_for, root: Path | None = None) -> list[tuple[Any, set | None]]:
    """``[(pipe, rooms)]`` for this pass. Slack: one channel for every group (rooms None).
    Kiro Space: one document per live group, so one pipe per group that has a document;
    with ``root``, a room that wound up or whose document is gone is left out."""
    if not st["name"]:
        return []
    if st["pipe"] == peer.PIPE_SLACK:
        return [(pipe_for(peer.PIPE_SLACK, st["channel"]), None)] if st["channel"] else []
    live = set(st["hosted"]) | {r for r, j in st["joined"].items() if j["state"] == "joined"}
    # a room I just left still carries my "leave" out: without it the host keeps my Bots in
    # the room, so the room never winds up there and is polled for good
    live |= {o["room"] for o in st["outbox"].values() if o["state"] == "queued" and o["room"] in st["joined"]}
    live -= st.get("gone", set())  # its document is deleted: reading it again cannot help
    if root is not None:
        live = {r for r in live if not _wound_up(root, r)}
    return [(pipe_for(peer.PIPE_KIROSPACE, st["docs"][r]), {r}) for r in sorted(live) if st["docs"].get(r)]


DOC_GONE_TEXT = ("This room's Kiro Space document was deleted, so messages no longer reach the other "
                 "owner. Start a new room to talk across owners again.")


def mark_doc_gone(root: Path, room: str) -> bool:
    """Record once that a room's document is gone (``room/doc_gone``) and say so in the
    room when this gateway hosts it. True when this call wrote it."""
    with ledger.transaction(root):
        if room in peer.fold(root)["gone"]:
            return False
        ledger.append(root, peer.PEERS, "room/doc_gone", "app", {"room": room, "text": DOC_GONE_TEXT})
        note(root, room, DOC_GONE_TEXT)
    return True


def _wound_up(root: Path, room: str) -> bool:
    """A room that has wound up (closed, or no Bot left: ``fold.room_over``) is not polled.
    shortcut: a guest whose mirror shows no Bot stops reading too, so a host that later adds
    Bots back is seen only after this gateway restarts or the guest joins again; upgrade to a
    slow poll of wound-up mirrors if hosts start reusing emptied rooms."""
    try:
        return fold.room_over(fold.fold_channel(root, room))
    except ledger.LedgerError:
        return False


async def tick(ctx: Any, root: Path, pipes: Any) -> int:
    """One pass over every pipe. ``pipes`` is ``[(pipe, rooms)]`` (or one pipe, which then
    carries every group). Returns the number of envelopes read."""
    if not isinstance(pipes, list):
        pipes = [(pipes, None)]
    n = 0
    for pipe, rooms in pipes:
        n += await _tick_one(ctx, root, pipe, rooms)
    return n


async def _tick_one(ctx: Any, root: Path, pipe: Any, rooms: set | None) -> int:
    st = peer.fold(root)
    if not st["name"] or pipe is None or not pipe.ready():
        return 0
    if limits.stopped(root):
        # stopped: take nothing in, but still copy my rooms out, so the other owner sees
        # the "budget is used up" line (wake.budget_note) and what came before it
        await _publish(ctx, root, pipe, st, rooms)
        return 0
    key = getattr(pipe, "key", "")
    await _flush_outbox(ctx, root, pipe, st, rooms)
    await _publish(ctx, root, pipe, peer.fold(root), rooms)
    try:
        await _publish_activity(root, pipe, peer.fold(root), rooms)
    except Exception:  # noqa: BLE001 - a status line must never stall the messages
        log.exception("team-mode: activity publish failed")
    me = peer.self_id(root)
    n = 0
    msgs = await pipe.read(st["cursors"].get(key, ""))
    tampered = getattr(pipe, "take_tamper", list)()
    for ev in tampered:
        # a line someone changed or removed in the shared document: logged, and never acted on
        _drop(ctx, root, ev.get("peer", ""), next(iter(rooms)) if rooms else "", ev["reason"], ev.get("line", ""))
    if tampered and rooms:
        note(root, next(iter(rooms)), tamper_text(root, st, tampered))
    for msg in msgs:
        env = peer.decode(msg.get("text", ""))
        if env is not None and env["from"] != me:
            n += 1
            cur = peer.fold(root)
            try:
                if env["room"] in cur["hosted"]:
                    _on_hub(ctx, root, cur, env)
                elif env["room"] in cur["joined"]:
                    _on_mirror(ctx, root, cur, env)
            except (ledger.LedgerCorrupt, peer.PeerError):
                raise
            except Exception:  # noqa: BLE001 - one bad envelope must not stall the pipe
                log.exception("team-mode: envelope %s from %s failed", env.get("kind"), env.get("from"))
        ledger.append(root, peer.PEERS, "pipe/cursor", "app", {"ts": msg["ts"], **({"key": key} if key else {})})
    if n:
        # replies the hub just admitted go out in this same pass
        await _publish(ctx, root, pipe, peer.fold(root), rooms)
        await _flush_outbox(ctx, root, pipe, peer.fold(root), rooms)
    return n


async def run_loop(ctx: Any, root: Path, pipe_for, stop: asyncio.Event, interval: float = LOOP_SECS) -> None:
    """``pipe_for(kind, key)`` builds (and keeps) the pipe for a Slack channel or a group document.
    Only live rooms are read (:func:`pipes_for` with ``root``); a pipe whose room wound up
    is closed, which stops its ``ks watch``, and a document found gone is recorded once."""
    before: list[Any] = []
    while not stop.is_set():
        try:
            pipes = pipes_for(peer.fold(root), pipe_for, root)
            now = [p for p, _ in pipes]
            for p in before:
                if all(p is not q for q in now) and hasattr(p, "close"):
                    p.close()  # its room wound up or its document is gone: no more Kiro Space calls
            before = now
            if pipes:
                await tick(ctx, root, pipes)
            for p, rooms in pipes:
                if getattr(p, "gone", False):
                    for room in rooms or ():
                        mark_doc_gone(root, room)
        except Exception:  # noqa: BLE001 - keep the loop alive; the next pass retries
            log.exception("team-mode: cross-owner pass failed")
        try:
            await asyncio.wait_for(stop.wait(), interval)
        except asyncio.TimeoutError:
            pass
