"""Room codes: two people's Bots in one room, joined by a short code (``K7Q-29M``).

One owner's Bot (or the owner, with the CLI) makes a room for a named person:
:func:`new` makes the room's private Kiro Files document, writes an invite for that
person into it, and returns a short code. The owner shares the document with that person
once (Kiro Files asks a person to confirm a share; an agent never does it alone).

The other person tells their own Bot "join K7Q-29M": :func:`join` looks through the
documents shared with them (``/.shared``) for the one whose invite carries that code and
was written for them, and joins with that Bot. The host admits an invited person at once
(``peer.make_invite(for_person=...)``), so nobody clicks twice.

A code is an address, not a permission: it names which shared document to open. Who may
read or write the room is Kiro Files' own sharing, and every message in it is signed
(``peer.py``) by a key the host admitted.

Shared by the Bot tools (``team_room_new`` / ``team_room_join`` in ``mcp/server.py``) and
the CLI (``bin/kirocrew-team``). Standard library only.
"""

from __future__ import annotations

import json
import re
import secrets
from pathlib import Path

from . import fold, identity, ledger, peer, pipe_kirofiles, send, simple

#: No 0/O, 1/I/L: a code read aloud or typed from a chat comes back the same.
ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
CODE_RE = re.compile(r"^[2-9A-HJKMNP-Z]{3}-[2-9A-HJKMNP-Z]{3}$")
CODED = "room/coded"


class CodeError(ValueError):
    def __init__(self, code: str, **extra):
        super().__init__(code)
        self.code = code
        self.extra = extra


def make_code() -> str:
    pick = "".join(secrets.choice(ALPHABET) for _ in range(6))
    return f"{pick[:3]}-{pick[3:]}"


def clean_code(code: object) -> str:
    c = str(code or "").strip().upper().replace(" ", "").replace("_", "-")
    if len(c) == 6 and "-" not in c:
        c = f"{c[:3]}-{c[3:]}"
    if not CODE_RE.match(c):
        raise CodeError("bad_code")
    return c


def codes(root: Path) -> dict[str, dict]:
    """``{code: {room, for}}`` this gateway made."""
    out = {}
    for r in ledger.read(root, peer.PEERS):
        if r["type"] == CODED:
            out[r["data"]["code"]] = {"room": r["data"]["room"], "for": r["data"].get("for", "")}
    return out


def _ensure_name(root: Path) -> str:
    st = peer.fold(root)
    if st["name"]:
        return st["name"]
    me = pipe_kirofiles.whoami()
    if not me:
        raise CodeError("not_signed_in", advice="run `kiro-cli login` in a terminal, then try again")
    peer.configure(root, me.split("@")[0])
    return peer.fold(root)["name"]


def share_command(doc: str, person: str) -> str:
    return f"kiro-files share {doc} {person} --role editor"


def new(root: Path, friend: str, title: str = "", bot: str | None = None) -> dict:
    """Make a room for *friend* (their alias). *bot* (a lead id) goes in at once."""
    friend = (friend or "").strip().split("@")[0]
    if not peer._PERSON_RE.match(friend or "-"):
        raise CodeError("bad_friend", advice="give the other person's alias, like zejiangg")
    if pipe_kirofiles.find_ks() is None:
        raise CodeError("kiro_files_missing", advice=pipe_kirofiles.INSTALL_HINT)
    me = _ensure_name(root)
    if friend.casefold() == me.casefold():
        raise CodeError("self_friend")
    code = make_code()
    try:
        made = simple.create_room(root, (title or f"{me} + {friend}").strip()[:80], None, simple.SHARED)
        room, doc = made["room"], made["doc"]
        if bot:
            res = send.change_members(root, room, [bot], [])
            if res.get("status") != "accepted":
                raise CodeError(res.get("reason", "bot_not_added"))
        ch = fold.fold_channel(root, room)
        invite = peer.make_invite(root, room, ch["title"], doc=doc, for_person=friend)
        pipe_kirofiles.append_line(doc, json.dumps({"team_mode": simple.INVITE, "v": 1, "for": friend,
                                                    "from": me, "code": invite, "room_code": code}))
    except simple.SimpleError as exc:
        raise CodeError(exc.code) from exc
    except peer.PeerError as exc:
        raise CodeError(exc.code) from exc
    ledger.append(root, peer.PEERS, CODED, "owner", {"code": code, "room": room, "for": friend})
    return {"status": "accepted", "code": code, "room": room, "title": ch["title"], "friend": friend,
            "doc": doc, "doc_url": pipe_kirofiles.doc_url(doc),
            "share_needed": True, "share_command": share_command(doc, friend),
            "next": (f"Ask your owner to share the room with {friend} once: open doc_url and press Share "
                     f"(Editor), or run share_command in a terminal. Then send {friend} the code {code}; "
                     f"they tell their Bot: join {code}.")}


def _find(root: Path, code: str) -> dict | None:
    """The invite for me that carries *code*, in a document shared with me."""
    me = pipe_kirofiles.whoami()
    for d in sorted(pipe_kirofiles.room_docs(), key=lambda x: x.get("updated", ""), reverse=True)[:40]:
        try:
            text = pipe_kirofiles.read_text(d["id"])
        except Exception:  # noqa: BLE001 - one unreadable document hides only itself
            continue
        for line in text.splitlines():
            if '"room_code"' not in line:
                continue
            try:
                row = json.loads(line)
            except ValueError:
                continue
            if row.get("room_code") == code and simple._same_person(str(row.get("for", "")), me):
                return {"doc": d["id"], "invite": row["code"], "from": row.get("from", "")}
    return None


def join(root: Path, code: object, bot: str) -> dict:
    """My Bot *bot* (a lead id) joins the room a friend made for me under *code*."""
    code = clean_code(code)
    if code in codes(root):
        raise CodeError("own_room", advice="that is a room you made; your friend joins it with this code")
    if pipe_kirofiles.find_ks() is None:
        raise CodeError("kiro_files_missing", advice=pipe_kirofiles.INSTALL_HINT)
    _ensure_name(root)
    found = _find(root, code)
    if found is None:
        raise CodeError("no_such_room", advice=(
            "not shared with you yet, or the code is wrong: ask the person who made the room to "
            "share it with you in Kiro Files, then try again"))
    try:
        res = crossowner_join(root, found["invite"], [bot])
    except peer.PeerError as exc:
        if exc.code == "already_joined":
            return {"status": "accepted", "already": True, "code": code}
        raise CodeError(exc.code) from exc
    ledger.append(root, peer.PEERS, "invite/taken", "owner", {"invite": peer.read_invite(found["invite"])["invite"]})
    return {**res, "code": code, "from": found["from"]}


def crossowner_join(root: Path, invite: str, bots: list[str]) -> dict:
    from . import crossowner
    return crossowner.join(root, invite, bots)


def bot_of_label(root: Path, label: str) -> str:
    lead, why = identity.resolve_lead(root, label)
    if lead is None:
        raise CodeError("not_a_team_bot", advice=why)
    return lead


def listing(root: Path) -> list[dict]:
    """My rooms with their codes and who is in them (the CLI's ``room ls``)."""
    view = simple.view(root)
    by_room = {v["room"]: c for c, v in codes(root).items()}
    return [{"code": by_room.get(r["id"], ""), "room": r["id"], "title": r["title"], "state": r["state"],
             "host": r["host"], "people": [p["name"] for p in r["people"]],
             "bots": [f"{b['name']} ({b['owner']})" for b in r["bots"]]} for r in view["rooms"]]


def room_of(root: Path, code_or_room: str) -> str:
    if str(code_or_room).startswith("G-"):
        return code_or_room
    c = clean_code(code_or_room)
    hit = codes(root).get(c)
    if hit:
        return hit["room"]
    # a room I joined: its title carries no code, so match through the document
    st = peer.fold(root)
    for room, doc in st["docs"].items():
        if room in st["joined"]:
            try:
                text = pipe_kirofiles.read_text(doc)
                if f'"room_code": "{c}"' in text or f'"room_code":"{c}"' in text:
                    return room
            except Exception:  # noqa: BLE001
                continue
    raise CodeError("no_such_room")
