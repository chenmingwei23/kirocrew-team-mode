"""The first version's page: make a room, invite a person, pick your Bots, talk, give
work, take someone out (``features.py`` says what is switched off).

A room is local by default: it lives in this app's ledger on this computer and never
calls Kiro Space (``room_mode``). Made shared (at once, or on the first invite once the
owner agrees), one private Kiro Space document carries it (``pipe_kirofiles.py``) and
this gateway hosts it. Inviting a person writes a
one-time invite for them into that document (``peer.make_invite(for_person=...)``).
Once the owner has shared the document with that person in Kiro Space, the person's
own Team Mode finds the invite in ``/.shared`` and shows a Join button; their join is
admitted at once because the owner already said yes by inviting them by name.

Kiro Space sharing needs a person's own yes (``ks share`` refuses an agent's
``--yes``), so the app never shares by itself: the page opens the document in Kiro
Space for the owner to press Share. When both owners are the same Kiro Space user the
document needs no share.
"""

from __future__ import annotations

import json
import threading
import time
from datetime import datetime
from pathlib import Path
from typing import Any

from . import activity, crossowner, files, fold, identity, ledger, limits, memo, peer, pipe_kirofiles, room_rules, send

SCAN_SECS = 10.0
#: At most this many room documents read per invite scan (``ks cat`` each), newest first.
SCAN_READS = 5
INVITE = "invite"

_scan_lock = threading.Lock()
_scan: dict[str, Any] = {"at": 0.0, "running": False, "whoami": "", "docs": {}}


class SimpleError(ValueError):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


# --------------------------------------------------------------------------- invites in Kiro Space


def _parse(text: str) -> dict:
    """The header and the invite lines of one room document (envelopes are skipped)."""
    head, invites = {}, []
    for line in text.splitlines():
        if '"team_mode"' not in line:
            continue
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if not isinstance(row, dict):
            continue
        if row.get("team_mode") == "group" and not head:
            head = row
        elif row.get("team_mode") == INVITE and isinstance(row.get("code"), str):
            invites.append(row)
    return {"head": head, "invites": invites}


def _same_person(a: str, b: str) -> bool:
    return bool(a and b) and a.split("@")[0].casefold() == b.split("@")[0].casefold()


def _run_scan(known: set[str]) -> None:
    try:
        me = pipe_kirofiles.whoami()
        _scan["web"] = _scan.get("web") or files.web_base()  # where file cards link to (files.py)
        docs = dict(_scan["docs"])
        seen = _scan.setdefault("seen", {})
        reads = 0
        # newest first, at most SCAN_READS documents a scan: a new invite is found at once,
        # and an account with hundreds of old room documents catches up slowly, not in a burst
        for d in sorted(pipe_kirofiles.room_docs(), key=lambda x: x.get("updated", ""), reverse=True):
            if reads >= SCAN_READS:
                break
            if d["id"] in known or not _may_hold_invite(d, seen):
                continue
            reads += 1
            try:
                docs[d["id"]] = _parse(pipe_kirofiles.read_text(d["id"]))
            except Exception:  # noqa: BLE001 - one unreadable document hides only itself
                continue
        _scan.update(whoami=me, docs=docs)
    finally:
        _scan.update(at=time.monotonic(), running=False)


#: A room document read for invites and unchanged since is read again after this long,
#: then twice as long each time, up to RESCAN_MAX_SECS (a changed ``updatedAt`` reads it now).
#: shortcut: Kiro Space does not move ``updatedAt`` on an append (checked 2026-12-02), so an
#: invite added to an old document is found within RESCAN_MAX_SECS, not at once; upgrade to
#: a per-person invite inbox if owners start inviting into rooms long after making them.
RESCAN_SECS, RESCAN_MAX_SECS = 60.0, 600.0


def _may_hold_invite(d: dict, seen: dict[str, dict], now: float | None = None) -> bool:
    """Should this scan ``ks cat`` a room document to look for invites? Yes when it is new
    or its ``updatedAt`` changed; an unchanged one waits, longer each time; never when it
    was last written longer ago than an invite lives. Every 10 s scan used to read every
    room document again, which hit Kiro Space's 600-calls-a-minute limit (2026-12-02)."""
    now = time.time() if now is None else now
    updated = d.get("updated", "")
    if not updated:
        return True  # a listing with no updatedAt says nothing: read it, as before
    try:
        ts = datetime.fromisoformat(updated.replace("Z", "+00:00")).timestamp() if updated else None
    except ValueError:
        ts = None
    if ts is not None and now - ts > peer.INVITE_SECS:
        return False
    s = seen.get(d["id"])
    if s is None or s["updated"] != updated:
        seen[d["id"]] = {"updated": updated, "at": now, "every": RESCAN_SECS}
        return True
    if now - s["at"] < s["every"]:
        return False
    s.update(at=now, every=min(RESCAN_MAX_SECS, s["every"] * 2))
    return True


def _kick_scan(known: set[str]) -> None:
    """Read Kiro Space for invites in the background, at most every ``SCAN_SECS``."""
    with _scan_lock:
        if _scan["running"] or time.monotonic() - _scan["at"] < SCAN_SECS:
            return
        _scan["running"] = True
    threading.Thread(target=_run_scan, args=(known,), daemon=True, name="team-mode-invite-scan").start()


def invites_for_me(root: Path, st: dict) -> list[dict]:
    """Invites another owner wrote for me into a room document I can open."""
    me_id = peer.self_id(root) if st["name"] else ""
    # taken out, or put away with "Not now" (kept in peers.jsonl: a new browser or a restart
    # shows it no more)
    taken = {r["data"].get("invite") for r in ledger.read(root, peer.PEERS)
             if r["type"] in ("invite/taken", "invite/hidden")}
    out = {}
    for doc, parsed in _scan["docs"].items():
        for inv in parsed["invites"]:
            try:
                body = peer.read_invite(inv["code"])
            except peer.PeerError:
                continue
            if body["hub"] == me_id or body["room"] in st["hosted"] or peer.mirror_open(st, body["room"]):
                continue
            if body["expires"] < time.time() or not _same_person(body.get("for", ""), _scan["whoami"]) \
                    or body["invite"] in taken:
                continue
            out[body["room"]] = {"room": body["room"], "title": body["title"], "from": body["hub_name"],
                                 "doc": doc, "code": inv["code"], "invite": body["invite"]}
    return list(out.values())


# --------------------------------------------------------------------------- the page's view


def _names(st: dict) -> dict[str, str]:
    names = {p: r.get("name", "") for (p, _), r in st["requests"].items()}
    names.update({j["hub"]: j.get("hub_name", "") for j in st["joined"].values() if j.get("hub")})
    return names


def _bot_name(lead: dict, owner: str) -> str:
    handle = lead.get("handle", "")
    # the handle carries the owner's name as typed at setup ("pike.bob"), the page may
    # show it capitalised ("Bob"): compare without case, or "@Pike" is no mention (#9)
    if lead.get("kind") == "remote" and owner and handle.lower().endswith(f".{owner.lower()}"):
        return handle[: -len(owner) - 1]
    return handle


def _not_woken(root: Path, lead_id: str, room: str, n: int = 3) -> list[dict]:
    """The newest times the secretary chose not to wake this Bot for ``room``: ``[{ts, why}]``."""
    from . import secretary
    rows = [r for r in ledger.read(root, fold.member_file(lead_id))
            if r["type"] == secretary.SKIPPED and room in (r["data"].get("rooms") or r["data"].get("upto") or {})]
    return [{"ts": r["ts"], "why": secretary.SKIP_WHY.get(r["data"].get("reason"), "nothing new for it")}
            for r in rows[-n:]][::-1]


def set_rules(root: Path, room: str, text: Any) -> dict:
    try:
        return room_rules.set_rules(root, room, text)
    except room_rules.RulesError as exc:
        raise SimpleError(exc.code) from exc


def memo_act(root: Path, room: str, body: dict) -> dict:
    try:
        return memo.owner_act(root, room, body.get("action"), proposal_id=body.get("proposal_id"),
                              item_id=body.get("item_id"), section=body.get("section"), text=body.get("text"))
    except memo.MemoError as exc:
        raise SimpleError(exc.code) from exc


def view(root: Path) -> dict:
    st = peer.fold(root)
    leads = fold.directory(root)["leads"]
    names = _names(st)
    for lead in leads.values():
        # a third owner I never met (another guest in a room someone else hosts): their
        # Bot's handle names them ("pike.bob"), so their words do not show as "Guest"
        if lead.get("kind") == "remote" and lead.get("peer") and not names.get(lead["peer"]) \
                and "." in lead.get("handle", ""):
            names[lead["peer"]] = lead["handle"].rsplit(".", 1)[1]
    me_name = st["name"]
    control = limits._control(root)
    room_codes = {r["data"]["room"]: r["data"] for r in ledger.read(root, peer.PEERS) if r["type"] == "room/coded"}
    rooms = []
    for cid in fold.list_channels(root):
        try:
            ch = fold.fold_channel(root, cid)
        except ledger.LedgerError:
            continue
        if ch["kind"] != "group":
            continue
        joined = st["joined"].get(cid)
        is_host = not ledger.is_mirror(root, fold.channel_file(cid))
        if joined:
            state = "joined" if joined["state"] == "joined" else joined["state"]
            if state == "joined" and not ledger.tail_seq(root, fold.channel_file(cid)):
                state = "joining"
        else:
            state = "closed" if ch.get("closed") else "open"
        people = [{"id": fold.OWNER, "name": me_name or "You", "you": True, "host": is_host}]
        if is_host:
            people += [{"id": f"peer:{p}", "name": names.get(p, "") or "Guest", "you": False, "host": False}
                       for (p, r) in st["admitted"] if r == cid]
        elif joined:
            people.append({"id": f"peer:{joined['hub']}", "name": joined.get("hub_name", ""), "you": False,
                           "host": True})
        bots = []
        ch_rows = ledger.read(root, fold.channel_file(cid))
        for lid in ch["members"]:
            lead = leads.get(lid)
            if not lead or not lead.get("active", True):
                continue
            remote = lead.get("kind") == "remote"
            owner = names.get(lead.get("peer", ""), "") if remote else me_name
            bots.append({"lead_id": lid, "name": _bot_name(lead, owner),
                         "owner": owner or ("Guest" if remote else "You"),
                         "owner_id": f"peer:{lead['peer']}" if remote else fold.OWNER, "mine": not remote,
                         "not_woken": [] if remote else _not_woken(root, lid, cid),
                         "now": activity.remote_now(cid, lid) if remote
                         else activity.bot_now(root, lid, cid, channel_rows=ch_rows)})
        invited = []
        if is_host:
            for inv in st["invites"].values():
                if inv.get("room") == cid and inv.get("for"):
                    invited.append({"person": inv["for"], "joined": bool(inv["used"])})
        doc = st["docs"].get(cid, "")
        coded = room_codes.get(cid, {})
        rooms.append({"id": cid, "title": ch["title"], "host": is_host, "state": state, "doc": doc,
                      "code": coded.get("code", ""), "friend": coded.get("for", ""),
                      "doc_url": pipe_kirofiles.doc_url(doc) if doc else "",
                      "share_command": f"kiro-files share {doc} {coded['for']} --role editor"
                      if is_host and doc and coded.get("for") else "",
                      "mode": room_mode(st, cid),
                      "budget": limits.room_budget(root, cid, control),
                      "host_name": me_name if is_host else (joined or {}).get("hub_name", ""),
                      "people": people, "bots": bots, "invited": invited, "rules": room_rules.view(root, cid),
                      "memo": memo.view(root, cid)})
    ks_ready = pipe_kirofiles.find_ks() is not None
    if ks_ready:  # without ks there is no Kiro Space to look in: local rooms only
        # rooms I am in need no invite scan; a room I was taken out of does (a new invite)
        _kick_scan({d for r, d in st["docs"].items() if r in st["hosted"] or peer.mirror_open(st, r)})
    return {"name": me_name, "ks_ready": ks_ready,
            "ks_user": _scan["whoami"], "ks_web": _scan.get("web", ""), "rooms": rooms, "invites": invites_for_me(root, st),
            "people": {f"peer:{p}": n for p, n in names.items()}, "budget": budget_today(root),
            "stopped": limits.stopped(root, control), "wake_filter_ready": False,
            "now": time.time()}


def _midnight(now: float) -> float:
    lt = time.localtime(now)
    return time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday, 0, 0, 0, 0, 0, -1))


def budget_today(root: Path, now: float | None = None) -> dict:
    """Tokens this gateway's Bots spent since local midnight, and what the gateway total
    (the backstop over every room) has left: ``{today, used, cap, left, stopped}``
    (estimates, the same ones ``limits`` stops on)."""
    now = time.time() if now is None else now
    midnight = _midnight(now)
    rows = limits._control(root)
    today = sum(int(r["data"].get("n", 0)) for r in rows if r["type"] == "budget/charged"
                and r["data"].get("kind") == "tokens" and r["ts"] >= midnight)
    u = limits.usage(root, now, rows)
    cap = u["caps"]["total_tokens_est"]
    used = u["totals"]["tokens"]
    return {"today": today, "used": used, "cap": cap, "left": max(0, cap - used),
            "stopped": limits.stopped(root, rows) and limits.stop_reason(root) == "budget"}


def add_budget(root: Path, room: str) -> dict:
    """The owner's "Add budget" in a room: one more room budget there."""
    try:
        ch = fold.fold_channel(root, room)
    except ledger.LedgerError as exc:
        raise SimpleError("no_such_room") from exc
    if ch["kind"] != "group":
        raise SimpleError("no_such_room")
    return limits.add_room_budget(root, room)


# --------------------------------------------------------------------------- actions


def _name(root: Path, name: str | None) -> None:
    st = peer.fold(root)
    name = (name or "").strip()
    if name and name != st["name"]:
        peer.configure(root, name)
    elif not st["name"]:
        raise SimpleError("need_name")


LOCAL, SHARED = "local", "shared"


def room_mode(st: dict, room: str) -> str:
    """``shared`` once a room has a Kiro Space document (this gateway hosts it, or joined
    one); every other room is ``local``: on this computer only, Kiro Space never called."""
    return SHARED if room in st["hosted"] or room in st["joined"] else LOCAL


def create_room(root: Path, title: str, name: str | None, mode: str = LOCAL) -> dict:
    """``mode`` local (the default) touches no Kiro Space; shared makes the room's
    document at once, so people can be invited."""
    if not isinstance(title, str) or not title.strip():
        raise SimpleError("need_title")
    if mode not in (LOCAL, SHARED):
        raise SimpleError("bad_mode")
    if mode == SHARED and pipe_kirofiles.find_ks() is None:
        raise SimpleError("kirospace_unavailable")
    _name(root, name)
    res = send.open_group(root, fold.OWNER, title.strip(), [])
    if res.get("status") != "accepted":
        raise SimpleError(res.get("reason", "refused"))
    room = res["channel_id"]
    ledger.append(root, fold.channel_file(room), room_rules.ROW, fold.OWNER, {"text": room_rules.DEFAULT})
    if mode == LOCAL:
        return {"status": "accepted", "room": room, "doc": "", "mode": LOCAL}
    return {"status": "accepted", "room": room, "doc": share(root, room), "mode": SHARED}


def share(root: Path, room: str) -> str:
    """Make a local room of mine shared: its Kiro Space document, and this gateway its
    hub. Nothing goes out yet; the room's rows are copied into the document once a guest
    is admitted (``crossowner._publish``), earlier messages included."""
    st = peer.fold(root)
    if room in st["joined"]:
        raise SimpleError("not_your_room")
    try:
        ch = fold.fold_channel(root, room)
    except ledger.LedgerError as exc:
        raise SimpleError("no_such_room") from exc
    if ch["kind"] != "group":
        raise SimpleError("no_such_room")
    doc = st["docs"].get(room, "")
    if not doc:
        if pipe_kirofiles.find_ks() is None:
            raise SimpleError("kirospace_unavailable")
        try:
            # the document starts with the room's house rules (room_rules.py says how edits travel)
            doc = pipe_kirofiles.create_doc(ch["title"], room, {
                "team_mode": "group", "room": room, "title": ch["title"], "hub": peer.self_id(root),
                "hub_name": st["name"], "house_rules": room_rules.view(root, room)["text"] or room_rules.DEFAULT})
        except Exception as exc:  # noqa: BLE001 - ks missing, signed out or refused
            raise SimpleError("kirospace_unavailable") from exc
    peer.host(root, room, doc)
    return doc


def invite(root: Path, room: str, person: str, share_room: bool = False) -> dict:
    """Invite a person. A local room is shared first, and only when the page says the
    owner agreed (``share_room``): until then it is refused ``room_is_local``."""
    person = (person or "").strip()
    st = peer.fold(root)
    if room not in st["hosted"]:
        if room in st["joined"]:
            raise SimpleError("not_your_room")
        if not share_room:
            raise SimpleError("room_is_local")
        if not person:
            raise SimpleError("bad_person")
        share(root, room)
        st = peer.fold(root)
    doc = st["docs"].get(room, "")
    title = fold.fold_channel(root, room)["title"]
    code = peer.make_invite(root, room, title, doc=doc, for_person=person)
    try:
        pipe_kirofiles.append_line(doc, json.dumps({"team_mode": INVITE, "v": 1, "for": person,
                                                    "from": st["name"], "code": code}))
    except Exception as exc:  # noqa: BLE001 - the invite exists; writing it can be retried
        raise SimpleError("kirospace_unavailable") from exc
    me = _scan["whoami"] or pipe_kirofiles.whoami()
    return {"status": "accepted", "share_needed": not _same_person(person, me), "doc": doc}


def join(root: Path, room: str, bots: list[str]) -> dict:
    st = peer.fold(root)
    inv = next((i for i in invites_for_me(root, st) if i["room"] == room), None)
    if inv is None:
        raise SimpleError("no_invite")
    if not st["name"]:
        raise SimpleError("need_name")
    res = crossowner.join(root, inv["code"], bots)
    # an invite works once: after being taken out, only a new one shows a Join card
    ledger.append(root, peer.PEERS, "invite/taken", "owner", {"invite": inv["invite"]})
    return {**res, "doc": inv["doc"]}


def hide_invite(root: Path, invite: str) -> dict:
    """"Not now" on a Join card: that invite is not shown again. Only an invite shown now
    can be put away; a new invite to the same room shows a new card."""
    if not any(i["invite"] == invite for i in invites_for_me(root, peer.fold(root))):
        raise SimpleError("no_invite")
    ledger.append(root, peer.PEERS, "invite/hidden", "owner", {"invite": invite})
    return {"status": "ok", "invite": invite}


def set_bots(root: Path, room: str, add: list[str], remove: list[str]) -> dict:
    return send.change_members(root, room, add or [], remove or [])


def remove_person(root: Path, room: str, who: str) -> dict:
    if not isinstance(who, str) or not who.startswith("peer:"):
        raise SimpleError("not_a_guest")
    return crossowner.remove(root, who[len("peer:"):], room)


def leave(root: Path, room: str) -> dict:
    return crossowner.leave(root, room)


def register_bots(root: Path, bots: list[dict]) -> list[str]:
    """Add each picked Bot to the team if it is not in it yet; returns their lead ids."""
    out = []
    active = identity.active_leads(root)
    for b in bots or []:
        if not isinstance(b, dict):
            raise SimpleError("bad_bots")
        have = next((lid for lid, l in active.items() if l.get("kind") == "bot" and l.get("bot") == b.get("bot")), None)
        out.append(have or identity.register_bot(root, b.get("bot"), b.get("slot_key"),
                                                 b.get("display_name") or "", b.get("project") or ""))
    return out
