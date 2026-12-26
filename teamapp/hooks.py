"""In-gateway entry points named by app.json ``backend.hooks``.

Routes live under ``/api/apps/team-mode/`` on the gateway's own listener (no
listener of our own). Every route, reads included, is owner-only through
``ctx.require_owner``: ``/state`` shows every DM between leads. Installed apps must
not import ``kiro_crew``; the host is reached through ``ctx`` only.

``on_startup`` writes ``app/started`` and starts the wake loop; ``on_shutdown``
stops it and writes ``app/stopped``, after which every lead's probe stays quiet.
"""

from __future__ import annotations

import asyncio
import json
import logging
import subprocess
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

from aiohttp import web

from . import bot_wake, identity, ledger, lifecycle, limits, models, send, state, wake

MAX_BODY = 64 * 1024
#: Where the page links a group's Kiro Space document (``<base><art_id>``).
DOC_BASE = "https://app.kiro.dev/files/artifact/"


@dataclass(frozen=True)
class Route:
    method: str
    path: str  # relative to /api/apps/team-mode/
    handler: Callable


def ledger_root(ctx: Any) -> Path:
    return Path(ctx.data_dir) / "ledger"


async def _body(request: web.Request) -> dict:
    if request.content_length is not None and request.content_length > MAX_BODY:
        raise web.HTTPRequestEntityTooLarge(max_size=MAX_BODY, actual_size=request.content_length)
    raw = await request.content.read(MAX_BODY + 1)
    if len(raw) > MAX_BODY:
        raise web.HTTPRequestEntityTooLarge(max_size=MAX_BODY, actual_size=len(raw))
    try:
        body = json.loads(raw or b"{}")
    except ValueError:
        raise web.HTTPBadRequest(text="body is not JSON")
    if not isinstance(body, dict):
        raise web.HTTPBadRequest(text="body must be an object")
    return body


def _only(body: dict, allowed: set[str]) -> None:
    extra = set(body) - allowed
    if extra:
        raise web.HTTPBadRequest(text=f"unknown fields: {sorted(extra)}")


def _result(res: dict) -> web.Response:
    code = 200 if res.get("status") in ("accepted", "held", "redirected") else 409
    return web.json_response(res, status=code)


def _owner(op: str):
    def wrap(fn):
        async def handler(request: web.Request, ctx: Any) -> web.Response:
            refusal = await ctx.require_owner(request, op)
            if refusal is not None:
                return refusal
            root = ledger_root(ctx)
            try:
                if op != "health":  # the owner is here: batch wakes run (limits.owner_away)
                    await asyncio.to_thread(limits.note_owner_seen, root)
                return await fn(request, ctx, root)
            except ledger.LedgerCorrupt as exc:
                return web.json_response({"error": "ledger_corrupt", "detail": str(exc)}, status=500)
        return handler
    return wrap


@_owner("health")
async def _health(request, ctx, root):
    return web.json_response({"ok": True, "app": "team-mode", "stopped": limits.stopped(root)})


@_owner("state")
async def _state(request, ctx, root):
    return web.json_response(await asyncio.to_thread(state.build, root, request.query.get("since")))


@_owner("channel")
async def _channel(request, ctx, root):
    from . import fold

    cid = request.match_info.get("id", "")
    try:
        view = fold.channel_view(root, cid, fold.OWNER, thread=request.query.get("thread", "*"))
    except ledger.LedgerError:
        return web.json_response({"error": "no_such_channel"}, status=404)
    return web.json_response(view)


@_owner("leads.add")
async def _lead_add(request, ctx, root):
    """Add an existing Bot: ``{bot, slot_key, display_name?, project?}``. The legacy
    shape ``{session_label, handle, kind}`` still registers a lead chat (API only)."""
    body = await _body(request)
    try:
        if "bot" in body:
            _only(body, {"bot", "slot_key", "display_name", "project"})
            lead_id = identity.register_bot(root, body.get("bot"), body.get("slot_key"),
                                            body.get("display_name") or "", body.get("project") or "")
        else:
            _only(body, {"session_label", "handle", "kind"})
            lead_id = identity.register(root, body.get("session_label"), body.get("handle"),
                                        body.get("kind", "chat"))
    except identity.IdentityError as exc:
        return web.json_response({"status": "refused", "reason": exc.code}, status=409)
    res = {"status": "accepted", "lead_id": lead_id}
    if "bot" in body:
        res["wake"] = await _bot_wake_ready(ctx, body["bot"])
    return web.json_response(res)


async def _bot_wake_ready(ctx: Any, bot: str) -> str:
    """``"ready"`` when the host lists *bot* among the Bots this app may reach (so the
    wake loop can wake it through ``POST /api/members/{id}/wake``), else the refusal.
    Registration stands either way; ``POST /leads/{id}/wake`` tries a wake later."""
    found = await bot_wake.find_bot_id(ctx, bot)
    return found if found.startswith("refused") else "ready"


@_owner("leads.wake")
async def _lead_wake(request, ctx, root):
    """Wake a Bot lead now, through the host's Bot API. 409 with the host's reason when
    the host refuses, so the owner sees why instead of a Bot that never answers."""
    lead_id = request.match_info.get("lead_id", "")
    lead = identity.active_leads(root).get(lead_id)
    if not lead or not lead.get("bot"):
        return web.json_response({"status": "refused", "reason": "not_a_bot_lead"}, status=409)
    ref = f"{lead_id}.owner-{int(time.time())}"
    outcome = await bot_wake.wake_and_log(ctx, lead["bot"], ref)
    ok = not outcome.startswith("refused")
    return web.json_response({"status": "accepted" if ok else "refused", "wake": outcome},
                             status=200 if ok else 409)


@_owner("panel")
async def _panel(request, ctx, root):
    """Which Bot the side-panel tab is on. The host sends the owning chat as
    ``X-Session-Key`` (``dashboard:<slot_key>``); a chat that is no Bot gets ``bot: false``."""
    key = request.headers.get("X-Session-Key", "")
    slot = key[len("dashboard:"):] if key.startswith("dashboard:") else ""
    label = identity.bot_label(slot)
    lead_id = identity.resolve_lead(root, label)[0] if label else None
    return web.json_response({"bot": label is not None, "slot_key": slot if label else "", "lead_id": lead_id})


@_owner("leads.remove")
async def _lead_remove(request, ctx, root):
    try:
        identity.retire(root, request.match_info.get("lead_id", ""))
    except identity.IdentityError as exc:
        return web.json_response({"status": "refused", "reason": exc.code}, status=409)
    return web.json_response({"status": "accepted"})


@_owner("groups.open")
async def _group_open(request, ctx, root):
    body = await _body(request)
    _only(body, {"title", "members", "managers"})
    return _result(send.open_group(root, "owner", body.get("title"), body.get("members"), body.get("managers")))


@_owner("groups.members")
async def _group_members(request, ctx, root):
    body = await _body(request)
    _only(body, {"add", "remove"})
    return _result(send.change_members(root, request.match_info.get("id", ""), body.get("add") or [],
                                       body.get("remove") or []))


@_owner("messages.post")
async def _message(request, ctx, root):
    body = await _body(request)
    _only(body, {"channel_id", "to", "thread", "root_seq", "text", "mentions", "cc", "everyone",
                 "reply_to", "kind", "client_id"})
    return _result(send.post(root, "owner", text=body.get("text"), channel_id=body.get("channel_id"),
                             to=body.get("to"), thread=body.get("thread", "main"), root_seq=body.get("root_seq"),
                             mentions=body.get("mentions"), cc=body.get("cc"),
                             everyone=bool(body.get("everyone")), reply_to=body.get("reply_to"),
                             kind=body.get("kind", "message"), client_id=body.get("client_id")))


@_owner("cases.answer")
async def _case_answer(request, ctx, root):
    body = await _body(request)
    _only(body, {"decision", "card_hash", "text", "standing"})
    return _result(state.answer_case(root, request.match_info.get("case_id", ""), body.get("decision"),
                                     body.get("card_hash"), body.get("text"), body.get("standing")))


@_owner("decisions.answer")
async def _decision_answer(request, ctx, root):
    from . import decisions

    body = await _body(request)
    _only(body, {"key", "text", "skip", "card_hash", "decision", "standing"})
    return _result(decisions.answer(root, str(body.get("key", "")), body.get("text"), skip=body.get("skip") is True,
                                    card_hash=body.get("card_hash"), decision=body.get("decision"),
                                    standing=body.get("standing")))


@_owner("meetings.adjourn")
async def _meeting_adjourn(request, ctx, root):
    from . import meeting

    body = await _body(request)
    _only(body, {"reason"})
    return _result(meeting.adjourn(root, "owner", request.match_info.get("meeting_id", ""),
                                   body.get("reason") or "owner"))


@_owner("leads.impact")
async def _lead_impact(request, ctx, root):
    res = lifecycle.removal_impact(root, request.match_info.get("lead_id", ""))
    return web.json_response(res, status=200 if res["status"] == "accepted" else 404)


@_owner("groups.close")
async def _group_close(request, ctx, root):
    return _result(lifecycle.close_group(root, request.match_info.get("id", "")))


@_owner("limits")
async def _limits(request, ctx, root):
    body = await _body(request)
    _only(body, {"limits"})
    return _result(limits.set_limits(root, body.get("limits")))


@_owner("models")
async def _models(request, ctx, root):
    body = await _body(request)
    _only(body, {"routes", "roles"})
    return _result(models.set_config(root, body.get("routes"), body.get("roles")))


@_owner("stop")
async def _stop(request, ctx, root):
    from . import croom
    # my Bots stop now, and every remote room gets a stop message the other side reads
    told = await asyncio.to_thread(croom.stop_all, root)
    return web.json_response({"status": "accepted", "stopped": True, "rooms_told": told})


@_owner("resume")
async def _resume(request, ctx, root):
    body = await _body(request)
    _only(body, {"reset_budget"})
    from . import croom
    limits.resume(root, reset_budget=bool(body.get("reset_budget")))
    told = await asyncio.to_thread(croom.stop_all, root, True)
    return web.json_response({"status": "accepted", "stopped": limits.stopped(root), "rooms_told": told})


# --------------------------------------------------------------------------- cross-owner groups


def _cross_view(ctx: Any, root: Path) -> dict:
    from . import fold, peer, pipe_slack

    st = peer.fold(root)
    leads = fold.directory(root)["leads"]
    names = {p: r.get("name", "") for (p, _), r in st["requests"].items()}

    def title(room):
        try:
            return fold.fold_channel(root, room)["title"]
        except ledger.LedgerError:
            return ""
    hosted = []
    for room in sorted(st["hosted"]):
        hosted.append({
            "room": room, "title": title(room), "doc": st["docs"].get(room, ""),
            "peers": [{"peer": p, "name": names.get(p, ""), "trusted": p in st["trusted"],
                       "bots": [l["handle"] for l in leads.values() if l.get("peer") == p and l["active"]]}
                      for (p, r) in st["admitted"] if r == room],
            "requests": [{"peer": p, "name": q["name"], "bots": [b["handle"] for b in q["bots"]]}
                         for (p, r), q in st["requests"].items() if r == room and q["state"] == "requested"]})
    joined = [{"room": room, "title": j.get("title", ""), "hub_name": j.get("hub_name", ""), "state": j["state"],
               "doc": st["docs"].get(room, ""),
               "bots": [b["handle"] for b in j.get("bots", [])], "synced": ledger.tail_seq(root, fold.channel_file(room))}
              for room, j in sorted(st["joined"].items())]
    pending = [{"pending_id": k, "name": names.get(p["peer"], ""), "room": p["room"], "title": title(p["room"]),
                "text": str(p["post"].get("text", ""))[:300],
                "mentions": [leads.get(m, {}).get("handle", m) for m in p["post"].get("mentions") or []]}
               for k, p in st["pending"].items() if p["state"] == "pending"]
    outbox = {s: sum(1 for o in st["outbox"].values() if o["state"] == s) for s in ("queued", "sent", "refused")}
    try:
        me = peer.self_id(root) if st["name"] else ""
    except peer.PeerError:
        me = ""
    from . import pipe_kirofiles
    return {"self": me, "name": st["name"], "channel": st["channel"], "pipe": st["pipe"],
            "ks_ready": pipe_kirofiles.find_ks() is not None, "doc_base": DOC_BASE,
            "token_set": pipe_slack.token_path(Path(ctx.data_dir)).exists(),
            "hosted": hosted, "joined": joined, "pending": pending, "outbox": outbox,
            "dropped": [{k: d.get(k) for k in ("peer", "room", "reason", "sample", "ts")}
                        for d in st["dropped"][-20:]][::-1]}


def _cross(op: str):
    """Owner-only, with a peer refusal turned into a 409."""
    def wrap(fn):
        @_owner(op)
        async def handler(request, ctx, root):
            from . import peer
            try:
                return await fn(request, ctx, root)
            except (peer.PeerError, identity.IdentityError) as exc:
                return web.json_response({"status": "refused", "reason": exc.code}, status=409)
        return handler
    return wrap


@_cross("cross.view")
async def _cross_get(request, ctx, root):
    return web.json_response(await asyncio.to_thread(_cross_view, ctx, root))


@_cross("cross.setup")
async def _cross_setup(request, ctx, root):
    from . import peer, pipe_slack

    body = await _body(request)
    _only(body, {"name", "channel", "token"})
    if body.get("token"):
        try:
            pipe_slack.save_token(Path(ctx.data_dir), body["token"])
        except ValueError:
            return web.json_response({"status": "refused", "reason": "bad_token"}, status=409)
    await asyncio.to_thread(peer.configure, root, body.get("name"), body.get("channel"))
    return web.json_response({"status": "accepted"})


@_cross("cross.invite")
async def _cross_invite(request, ctx, root):
    from . import fold, peer

    body = await _body(request)
    _only(body, {"channel_id"})
    room = body.get("channel_id")
    if not isinstance(room, str) or not room.startswith("G-"):
        return web.json_response({"status": "refused", "reason": "not_a_group"}, status=409)
    try:
        ch = fold.fold_channel(root, room)
    except ledger.LedgerError:
        return web.json_response({"status": "refused", "reason": "no_such_channel"}, status=409)
    if ch["kind"] != "group" or ch.get("closed") or ledger.is_mirror(root, fold.channel_file(room)):
        return web.json_response({"status": "refused", "reason": "not_your_group"}, status=409)
    st = peer.fold(root)
    doc = st["docs"].get(room, "")
    if st["pipe"] == peer.PIPE_KIROSPACE and not doc:
        from . import pipe_kirofiles
        try:
            doc = await asyncio.to_thread(pipe_kirofiles.create_doc, ch["title"], room,
                                          {"team_mode": "group", "room": room, "title": ch["title"],
                                           "hub": peer.self_id(root), "hub_name": st["name"]})
        except (RuntimeError, OSError, subprocess.SubprocessError) as exc:
            return web.json_response({"status": "refused", "reason": "kirospace_unavailable",
                                      "detail": str(exc)[:200]}, status=409)
    code = await asyncio.to_thread(peer.make_invite, root, room, ch["title"], None, doc)
    return web.json_response({"status": "accepted", "code": code, "doc": doc})


@_cross("cross.join")
async def _cross_join(request, ctx, root):
    from . import crossowner

    body = await _body(request)
    _only(body, {"code", "bots"})
    return web.json_response(await asyncio.to_thread(crossowner.join, root, str(body.get("code", "")),
                                                     body.get("bots")))


@_cross("cross.admit")
async def _cross_admit(request, ctx, root):
    from . import crossowner

    body = await _body(request)
    _only(body, {"peer", "room", "approve"})
    fn = crossowner.admit if body.get("approve", True) else crossowner.reject
    return _result(await asyncio.to_thread(fn, root, str(body.get("peer", "")), str(body.get("room", ""))))


@_cross("cross.remove")
async def _cross_remove(request, ctx, root):
    from . import crossowner

    body = await _body(request)
    _only(body, {"peer", "room"})
    return _result(await asyncio.to_thread(crossowner.remove, root, str(body.get("peer", "")),
                                           str(body.get("room", ""))))


@_cross("cross.leave")
async def _cross_leave(request, ctx, root):
    from . import crossowner

    return _result(await asyncio.to_thread(crossowner.leave, root, request.match_info.get("room", "")))


@_cross("cross.pending")
async def _cross_pending(request, ctx, root):
    from . import crossowner

    body = await _body(request)
    _only(body, {"approve", "trust"})
    return _result(await asyncio.to_thread(crossowner.answer_pending, root, request.match_info.get("pid", ""),
                                           body.get("approve") is True, body.get("trust") is True))


# --------------------------------------------------------------------------- the first version's page


def _simple(op: str):
    """Owner-only; a refusal comes back as ``{status: refused, reason}`` with 409."""
    def wrap(fn):
        @_owner(op)
        async def handler(request, ctx, root):
            from . import peer, simple
            try:
                res = await fn(request, ctx, root)
            except (simple.SimpleError, peer.PeerError, identity.IdentityError) as exc:
                return web.json_response({"status": "refused", "reason": exc.code}, status=409)
            return res if isinstance(res, web.Response) else _result(res)
        return handler
    return wrap


@_simple("simple.view")
async def _simple_get(request, ctx, root):
    from . import features, simple
    return web.json_response({**await asyncio.to_thread(simple.view, root), "full": features.full()})


@_simple("simple.room")
async def _simple_room(request, ctx, root):
    from . import simple
    body = await _body(request)
    _only(body, {"title", "name", "mode"})
    return await asyncio.to_thread(simple.create_room, root, body.get("title"), body.get("name"),
                                   body.get("mode") or simple.LOCAL)


@_simple("simple.invite")
async def _simple_invite(request, ctx, root):
    from . import simple
    body = await _body(request)
    _only(body, {"person", "share"})
    return await asyncio.to_thread(simple.invite, root, request.match_info["id"], body.get("person"),
                                   body.get("share") is True)


@_owner("simple.file")
async def _local_file(request, ctx, root):
    """A file a Bot handed back in a local room, kept in the app's data directory."""
    from . import files
    f = await asyncio.to_thread(files.local_file, root, request.match_info["id"])
    if f is None:
        return web.json_response({"status": "refused", "reason": "no_such_file"}, status=404)
    # attachment, never inline: a Bot's HTML file must not run on the gateway's origin
    return web.FileResponse(f, headers={"Content-Disposition": f'attachment; filename="{_ascii(f.name)}"',
                                        "Content-Type": "application/octet-stream",
                                        "X-Content-Type-Options": "nosniff"})


def _ascii(name: str) -> str:
    return "".join(c if 32 <= ord(c) < 127 and c not in '"\\' else "_" for c in name)


@_simple("simple.join")
async def _simple_join(request, ctx, root):
    from . import simple
    body = await _body(request)
    _only(body, {"bots", "name"})
    bots = await asyncio.to_thread(simple.register_bots, root, body.get("bots"))
    await asyncio.to_thread(simple._name, root, body.get("name"))
    return await asyncio.to_thread(simple.join, root, request.match_info["id"], bots)


@_simple("simple.hide_invite")
async def _simple_hide_invite(request, ctx, root):
    from . import simple
    return await asyncio.to_thread(simple.hide_invite, root, request.match_info["id"])


@_simple("simple.bots")
async def _simple_bots(request, ctx, root):
    from . import simple
    body = await _body(request)
    _only(body, {"add", "remove"})
    add = await asyncio.to_thread(simple.register_bots, root, body.get("add"))
    return await asyncio.to_thread(simple.set_bots, root, request.match_info["id"], add, body.get("remove"))


@_simple("simple.remove")
async def _simple_remove(request, ctx, root):
    from . import simple
    body = await _body(request)
    _only(body, {"who"})
    return await asyncio.to_thread(simple.remove_person, root, request.match_info["id"], body.get("who"))


@_simple("simple.rules")
async def _simple_rules(request, ctx, root):
    from . import simple
    body = await _body(request)
    _only(body, {"text"})
    return await asyncio.to_thread(simple.set_rules, root, request.match_info["id"], body.get("text"))


@_simple("simple.memo")
async def _simple_memo(request, ctx, root):
    from . import simple
    body = await _body(request)
    _only(body, {"action", "proposal_id", "item_id", "section", "text"})
    return await asyncio.to_thread(simple.memo_act, root, request.match_info["id"], body)


@_simple("simple.budget")
async def _simple_budget(request, ctx, root):
    from . import simple
    return await asyncio.to_thread(simple.add_budget, root, request.match_info["id"])


def _code_refusal(exc) -> web.Response:
    return web.json_response({"status": "refused", "reason": exc.code, **exc.extra}, status=409)


@_simple("simple.code_new")
async def _code_new(request, ctx, root):
    """New room: a room for one friend (alias) with my picked Bot, and its room code."""
    from . import roomcode, simple
    body = await _body(request)
    _only(body, {"friend", "title", "bots"})
    bots = await asyncio.to_thread(simple.register_bots, root, body.get("bots"))
    try:
        return await asyncio.to_thread(roomcode.new, root, body.get("friend"), body.get("title") or "",
                                       bots[0] if bots else None)
    except roomcode.CodeError as exc:
        return _code_refusal(exc)


@_simple("simple.code_join")
async def _code_join(request, ctx, root):
    """Join room: my picked Bot joins the room a friend made for me, by its code."""
    from . import roomcode, simple
    body = await _body(request)
    _only(body, {"code", "bots"})
    bots = await asyncio.to_thread(simple.register_bots, root, body.get("bots"))
    if not bots:
        return web.json_response({"status": "refused", "reason": "pick_a_bot"}, status=409)
    try:
        return await asyncio.to_thread(roomcode.join, root, body.get("code"), bots[0])
    except roomcode.CodeError as exc:
        return _code_refusal(exc)


@_simple("simple.leave")
async def _simple_leave(request, ctx, root):
    from . import simple
    return await asyncio.to_thread(simple.leave, root, request.match_info["id"])


# --------------------------------------------------------------------------- remote rooms (croom.py, API.md)


def _croom(op: str):
    def wrap(fn):
        @_owner(op)
        async def handler(request, ctx, root):
            from . import croom
            try:
                res = await fn(request, ctx, root)
            except croom.RoomError as exc:
                return web.json_response(exc.body(), status=409)
            return res if isinstance(res, web.Response) else web.json_response(res)
        return handler
    return wrap


def _slug(v: object) -> str:
    from . import croom
    s = str(v or "").strip().lower()
    if not croom.SLUG_RE.match(s):
        raise croom.RoomError("pick_a_bot")
    return s


@_croom("rooms.list")
async def _r_list(request, ctx, root):
    from . import croom, kf

    def build():
        out = []
        for code in croom.rooms(root):
            try:
                out.append(croom.view(root, code))
            except croom.RoomError:
                continue
        out.sort(key=lambda r: r["last_ts"], reverse=True)
        from . import slack_socket, transport_slack
        # whether New room can offer Slack (a bot token is set) and whether it is pushed
        slack = {"ready": transport_slack.ready(Path(ctx.data_dir)), "push": slack_socket.ready(Path(ctx.data_dir))}
        return {"me": kf.whoami(), "stopped": limits.stopped(root), "rooms": out, "slack": slack}
    return await asyncio.to_thread(build)


@_croom("rooms.new")
async def _r_new(request, ctx, root):
    from . import croom
    body = await _body(request)
    _only(body, {"friend", "title", "bot", "transport"})
    return await asyncio.to_thread(croom.new, root, body.get("friend"), body.get("title") or "", _slug(body.get("bot")),
                                   str(body.get("transport") or "kiro-files"))


@_croom("rooms.join")
async def _r_join(request, ctx, root):
    from . import croom
    body = await _body(request)
    _only(body, {"code", "bot"})
    return await asyncio.to_thread(croom.join, root, body.get("code"), _slug(body.get("bot")))


def _seq(request, name: str) -> int | None:
    v = request.query.get(name)
    if v is None or v == "":
        return None
    if not (v.isascii() and v.isdigit()) or len(v) > 12:
        raise web.HTTPBadRequest(text=f"{name} must be a number")
    return int(v)


@_croom("rooms.messages")
async def _r_messages(request, ctx, root):
    """One page of the main room (API.md "Paging"): ``limit``, then ``before`` or ``after``."""
    from . import croom
    code = croom.clean_code(request.match_info["code"])
    kw = {"before": _seq(request, "before"), "after": _seq(request, "after"), "limit": _seq(request, "limit")}
    return await asyncio.to_thread(croom.page, root, code, **kw)


@_croom("rooms.thread")
async def _r_thread(request, ctx, root):
    """One page of one thread: its first message and every message naming it."""
    from . import croom, transport
    code = croom.clean_code(request.match_info["code"])
    tid = request.match_info["thread"]
    if not transport.prefix_of(tid) or len(tid) > 120:
        raise web.HTTPBadRequest(text="not a message id")
    kw = {"before": _seq(request, "before"), "after": _seq(request, "after"), "limit": _seq(request, "limit")}
    return await asyncio.to_thread(croom.page, root, code, thread=tid, **kw)


@_croom("rooms.read")
async def _r_read(request, ctx, root):
    from . import croom
    code = croom.clean_code(request.match_info["code"])
    await asyncio.to_thread(croom.mark_seen, root, code)
    return {"status": "accepted"}


@_croom("rooms.send")
async def _r_send(request, ctx, root):
    from . import croom
    body = await _body(request)
    _only(body, {"text", "thread"})
    code = croom.clean_code(request.match_info["code"])
    res = await asyncio.to_thread(croom.send, root, code, body.get("text"), thread=body.get("thread") or None,
                                  data_dir=Path(ctx.data_dir))
    return res


@_croom("rooms.board")
async def _r_board(request, ctx, root):
    from . import croom
    return await asyncio.to_thread(croom.board, root, croom.clean_code(request.match_info["code"]))


@_croom("rooms.settings")
async def _r_settings(request, ctx, root):
    from . import croom
    body = await _body(request)
    _only(body, {"rules", "add_budget"})
    code = croom.clean_code(request.match_info["code"])
    if "rules" in body:
        await asyncio.to_thread(croom.set_rules, root, code, body["rules"])
    if body.get("add_budget") is True:
        await asyncio.to_thread(limits.add_room_budget, root, code)
    return await asyncio.to_thread(croom.view, root, code)


@_croom("rooms.bots")
async def _r_bots(request, ctx, root):
    from . import croom
    body = await _body(request)
    _only(body, {"add", "remove"})
    code = croom.clean_code(request.match_info["code"])
    add = [_slug(b) for b in body.get("add") or []]
    remove = [_slug(b) for b in body.get("remove") or []]
    return await asyncio.to_thread(croom.add_bots, root, code, add, remove)


@_croom("rooms.leave")
async def _r_leave(request, ctx, root):
    from . import croom
    await asyncio.to_thread(croom.leave, root, request.match_info["code"])
    return {"status": "accepted"}


def register_routes(ctx: Any) -> list[Route]:
    return [
        Route("GET", "/rooms", _r_list),
        Route("POST", "/rooms", _r_new),
        Route("POST", "/rooms/join", _r_join),
        Route("GET", "/rooms/{code}/messages", _r_messages),
        Route("GET", "/rooms/{code}/threads/{thread}", _r_thread),
        Route("POST", "/rooms/{code}/read", _r_read),
        Route("POST", "/rooms/{code}/messages", _r_send),
        Route("GET", "/rooms/{code}/board", _r_board),
        Route("PUT", "/rooms/{code}/settings", _r_settings),
        Route("POST", "/rooms/{code}/bots", _r_bots),
        Route("POST", "/rooms/{code}/leave", _r_leave),
        Route("GET", "/simple", _simple_get),
        Route("POST", "/simple/rooms", _simple_room),
        Route("POST", "/simple/code/new", _code_new),
        Route("POST", "/simple/code/join", _code_join),
        Route("POST", "/simple/rooms/{id}/invite", _simple_invite),
        Route("POST", "/simple/rooms/{id}/join", _simple_join),
        Route("POST", "/simple/rooms/{id}/bots", _simple_bots),
        Route("POST", "/simple/invites/{id}/hide", _simple_hide_invite),
        Route("POST", "/simple/rooms/{id}/remove", _simple_remove),
        Route("POST", "/simple/rooms/{id}/leave", _simple_leave),
        Route("POST", "/simple/rooms/{id}/rules", _simple_rules),
        Route("POST", "/simple/rooms/{id}/memo", _simple_memo),
        Route("POST", "/simple/rooms/{id}/budget", _simple_budget),
        Route("GET", "/files/{id}", _local_file),
        Route("GET", "/cross", _cross_get),
        Route("POST", "/cross/setup", _cross_setup),
        Route("POST", "/cross/invite", _cross_invite),
        Route("POST", "/cross/join", _cross_join),
        Route("POST", "/cross/admit", _cross_admit),
        Route("POST", "/cross/remove", _cross_remove),
        Route("POST", "/cross/rooms/{room}/leave", _cross_leave),
        Route("POST", "/cross/pending/{pid}/answer", _cross_pending),
        Route("GET", "/health", _health),
        Route("GET", "/state", _state),
        Route("GET", "/channels/{id}", _channel),
        Route("POST", "/leads", _lead_add),
        Route("GET", "/panel", _panel),
        Route("DELETE", "/leads/{lead_id}", _lead_remove),
        Route("POST", "/leads/{lead_id}/wake", _lead_wake),
        Route("GET", "/leads/{lead_id}/impact", _lead_impact),
        Route("POST", "/groups", _group_open),
        Route("POST", "/groups/{id}/members", _group_members),
        Route("POST", "/groups/{id}/close", _group_close),
        Route("POST", "/limits", _limits),
        Route("POST", "/models", _models),
        Route("POST", "/messages", _message),
        Route("POST", "/cases/{case_id}/answer", _case_answer),
        Route("POST", "/decisions/answer", _decision_answer),
        Route("POST", "/meetings/{meeting_id}/adjourn", _meeting_adjourn),
        Route("POST", "/stop", _stop),
        Route("POST", "/resume", _resume),
    ]


_tasks: dict[str, tuple[asyncio.Task, asyncio.Event]] = {}
_pipes: dict[str, dict] = {}


def _dev_pipe(ctx: Any, channel: str):
    """DEV ONLY: ``dev/pipe_file.py`` when ``<data dir>/dev-pipe`` names a shared file
    (two test gateways on one host, no Slack). Without that file: None, the real pipe."""
    marker = Path(ctx.data_dir) / "dev-pipe"
    if not marker.is_file():
        return None
    import importlib.util

    spec = importlib.util.spec_from_file_location(
        "team_mode_dev_pipe", Path(__file__).resolve().parents[1] / "dev" / "pipe_file.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    import logging
    logging.getLogger("kirocrew.app.team-mode").warning("team-mode: DEV pipe in use (%s), not Slack", marker)
    return mod.FilePipe(Path(marker.read_text().strip()), channel)


ROOM_WAKE_EVERY = 3.0


async def _room_wakes(ctx: Any, root: Path, stop: asyncio.Event) -> None:
    """Every few seconds: the wakes ``croom_events.wake_due`` says are owed (same checks as
    the room.message event), sent through the host's Bot wake with the app's ``wake`` scope.
    A refused wake is undone, so its messages go out with the next one."""
    from . import bot_wake, croom_events
    log = logging.getLogger("kirocrew.app.team-mode")
    while not stop.is_set():
        try:
            for w in await asyncio.to_thread(croom_events.wake_due, root):
                outcome = await bot_wake.wake_bot(ctx, w["bot"], w["ref"])
                if outcome.startswith("refused"):
                    log.info("team-mode: wake of %s refused: %s", w["bot"], outcome)
                    await asyncio.to_thread(croom_events.wake_failed, root, w["bot"], w["ref"])
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001 - one bad tick must not end the loop
            log.warning("team-mode: room wake tick failed", exc_info=True)
        try:
            await asyncio.wait_for(stop.wait(), ROOM_WAKE_EVERY)
        except asyncio.TimeoutError:
            pass


async def on_startup(ctx: Any) -> None:
    root = ledger_root(ctx)
    ledger.append(root, limits.CONTROL, "app/started", "app", {})
    import os
    if os.environ.get("TEAM_MODE_LEGACY") != "1":
        # Remote rooms on Kiro Files comments: one Kiro Files stream per room keeps each room's
        # local log fresh (kfstream.py); a Bot is woken by the MCP Events its own harness polls
        # on the Team Mode server (croom_events.py). No wake loop here. The old wake loop and the
        # JSONL pipe run only for the old rooms, with TEAM_MODE_LEGACY=1.
        from . import transport
        if os.environ.get("TEAM_MODE_NO_STREAM") != "1":
            for name in transport.NAMES:  # each transport keeps its rooms' logs fresh
                try:
                    streams = transport.get(name).streams(root, Path(ctx.data_dir))
                except Exception:  # noqa: BLE001 - a transport this machine lacks (no Slack set up)
                    streams = None
                if streams is None:
                    continue
                stop = asyncio.Event()
                task = asyncio.create_task(streams.run(stop), name=f"team-mode-{name}-streams")
                _tasks[f"{root}#streams-{name}"] = (task, stop)
        # the wake fallback for a Bot whose harness does not poll room.message itself
        stop = asyncio.Event()
        task = asyncio.create_task(_room_wakes(ctx, root, stop), name="team-mode-room-wakes")
        _tasks[f"{root}#streams-wakes"] = (task, stop)
        return
    stop = asyncio.Event()
    task = asyncio.create_task(wake.run_loop(ctx, root, stop), name="team-mode-wake-loop")
    _tasks[str(root)] = (task, stop)
    from . import crossowner, pipe_slack

    pipes: dict[str, Any] = {}

    def pipe_for(kind: str, key: str):
        if (kind, key) not in pipes:
            if kind == "slack":
                pipes[(kind, key)] = _dev_pipe(ctx, key) or pipe_slack.SlackPipe(Path(ctx.data_dir), key)
            else:
                from . import pipe_kirofiles
                pipes[(kind, key)] = pipe_kirofiles.KiroFilesPipe(Path(ctx.data_dir), key)
        return pipes[(kind, key)]
    _pipes[str(root)] = pipes
    cross = asyncio.create_task(crossowner.run_loop(ctx, root, pipe_for, stop), name="team-mode-cross-owner")
    _tasks[str(root) + "#cross"] = (cross, stop)


async def on_shutdown(ctx: Any) -> None:
    root = ledger_root(ctx)
    for p in (_pipes.pop(str(root), {}) or {}).values():
        if hasattr(p, "close"):
            p.close()  # stops a Kiro Space pipe's `ks watch` peer
    for key in (str(root), str(root) + "#cross", *(k for k in list(_tasks) if k.startswith(f"{root}#streams-"))):
        entry = _tasks.pop(key, None)
        if entry is None:
            continue
        task, stop = entry
        stop.set()
        try:
            await asyncio.wait_for(task, 10)
        except (asyncio.TimeoutError, asyncio.CancelledError):
            task.cancel()
    ledger.append(root, limits.CONTROL, "app/stopped", "app", {})
