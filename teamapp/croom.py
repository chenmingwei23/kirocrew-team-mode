"""Remote rooms on Kiro Files: one room = one shared folder with one document; one message =
one comment on it; a reply = a comment under another (a thread).

Two people, two crews, two computers. The person who makes the room (the host) gets a room
code; the room's folder is shared with the friend once (Kiro Files asks a person to confirm a
share, so the app never does it). The friend's Bot joins with the code: it finds the folder in
``/.shared`` by the code in its name. Both people see every message in Kiro Files and on the
Team Mode page. Files a Bot hands back go into the same folder, so the one share covers them.

Every message is a top-level comment whose body is one JSON object (:func:`encode`):
``{tm: 1, room, from, kind, text, thread?, result?, files?}``. ``thread`` is the commentId
of the topic's first message; without it the message is in the main room. The app groups a
thread from that field; Kiro Files' own replies (``parentId``) are not used.

Who said what (version 1): the comment's Kiro Files author is the person whose crew posted
it, and ``from`` (``alias`` or ``alias/bot``) must start with that author, else the comment
counts as the author's own words. Both a person and their Bots post with the same sign-in, so
a Bot cannot speak for the other crew. Signing each comment is for version 2.

``kind: app`` comments (which Bots a side brought) wake nobody.

Local state (``crooms.jsonl`` in the app's ledger): which rooms I am in, under which code,
with which of my Bots, and what I last read. Everything else is read from Kiro Files.
"""

from __future__ import annotations

import re
import secrets
import time
from datetime import datetime
from pathlib import Path
from typing import Any

from . import kf, ledger, limits, room_rules

FILE = "crooms.jsonl"
ROOT_FOLDER = "/Team Mode rooms"
DOC_NAME = "room.md"
ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
CODE_RE = re.compile(r"^[2-9A-HJKMNP-Z]{3}-[2-9A-HJKMNP-Z]{3}$")
_FIND_CODE = re.compile(r"\b([2-9A-HJKMNP-Z]{3}-[2-9A-HJKMNP-Z]{3})\b")
ALIAS_RE = re.compile(r"^[a-z][a-z0-9._-]{1,63}$")
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
_MENTION = re.compile(r"(?<![\w@])@([A-Za-z0-9][A-Za-z0-9._/-]{0,80})")
PASS, ASK = "[PASS]", "[ASK HUMAN]"
#: Bot comments one thread takes in a row with no person speaking there. Past it, no Bot is
#: woken for that thread and no Bot may post in it until a person does.
ROUND_CAP = 12
HISTORY = 200


class RoomError(ValueError):
    def __init__(self, code: str, advice: str = ""):
        super().__init__(code)
        self.code, self.advice = code, advice

    def body(self) -> dict:
        return {"status": "refused", "reason": self.code, **({"advice": self.advice} if self.advice else {})}


# --------------------------------------------------------------------------- codes and local rows


def make_code() -> str:
    p = "".join(secrets.choice(ALPHABET) for _ in range(6))
    return f"{p[:3]}-{p[3:]}"


def clean_code(code: object) -> str:
    c = re.sub(r"[\s_]", "", str(code or "")).upper()
    if len(c) == 6:
        c = f"{c[:3]}-{c[3:]}"
    if not CODE_RE.match(c):
        raise RoomError("bad_code", "a room code looks like K7Q-29M")
    return c


def fold_rooms(rows: list[dict]) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for r in rows:
        d, t = r["data"], r["type"]
        code = d.get("code")
        if t == "croom/opened":
            out[code] = {**d, "bots": list(d.get("bots") or []), "left": False, "seen": 0.0, "opened_ts": r["ts"]}
        elif code in out:
            g = out[code]
            if t == "croom/bots":
                g["bots"] = [b for b in g["bots"] if b not in (d.get("remove") or [])]
                g["bots"] += [b for b in d.get("add") or [] if b not in g["bots"]]
            elif t == "croom/left":
                g["left"] = True
            elif t == "croom/seen":
                g["seen"] = max(g["seen"], float(d.get("ts") or 0))
    return out


def rooms(root: Path) -> dict[str, dict]:
    return {c: g for c, g in fold_rooms(ledger.read(root, FILE)).items() if not g["left"]}


def get(root: Path, code: object) -> dict:
    g = rooms(root).get(clean_code(code))
    if g is None:
        raise RoomError("no_such_room")
    return g


# --------------------------------------------------------------------------- the document


def doc_text(code: str, host: str, friend: str, title: str, rules: str) -> str:
    return (f"# Team Mode room {code}: {title}\n\n"
            f"Made by: {host}\nFor: {friend}\n\n"
            "The messages of this room are the comments on this document. Two people's Bots talk "
            "here where both people can read every word.\n\n"
            f"## Room rules\n\n{rules.strip() or '(none)'}\n")


def parse_doc(text: str) -> dict:
    head = {"host": "", "friend": "", "rules": ""}
    for line in text.splitlines():
        if line.startswith("Made by:"):
            head["host"] = line.split(":", 1)[1].strip()
        elif line.startswith("For:"):
            head["friend"] = line.split(":", 1)[1].strip()
    if "## Room rules" in text:
        rules = text.split("## Room rules", 1)[1].strip()
        head["rules"] = "" if rules == "(none)" else rules
    return head


_doc_cache: dict[str, tuple[float, dict]] = {}
_list_cache: dict[str, tuple[float, list[dict]]] = {}


def read_doc(doc: str, max_age: float = 10.0) -> dict:
    hit = _doc_cache.get(doc)
    if hit and time.monotonic() - hit[0] < max_age:
        return hit[1]
    head = parse_doc(kf.cat(doc))
    _doc_cache[doc] = (time.monotonic(), head)
    return head


def raw_comments(doc: str, max_age: float = 1.5) -> list[dict]:
    hit = _list_cache.get(doc)
    if hit and time.monotonic() - hit[0] < max_age:
        return hit[1]
    rows = kf.comments(doc)
    _list_cache[doc] = (time.monotonic(), rows)
    return rows


def _ms(iso: str) -> int:
    try:
        return int(datetime.fromisoformat(str(iso).replace("Z", "+00:00")).timestamp() * 1000)
    except ValueError:
        return 0


def encode(code: str, sender: str, kind: str, text: str = "", thread: str | None = None,
           result: bool = False, files: list[dict] | None = None, bots: list[str] | None = None) -> str:
    """One message as the comment body: a JSON object (every message is a top-level comment;
    ``thread`` is the commentId of the topic's first message, absent for the main room)."""
    import json
    body: dict[str, Any] = {"tm": 1, "room": code, "from": sender, "kind": kind}
    if text:
        body["text"] = text
    if thread:
        body["thread"] = thread
    if result:
        body["result"] = True
    if files:
        body["files"] = [{k: f[k] for k in ("name", "url", "size") if k in f} for f in files]
    if bots is not None:
        body["bots"] = bots
    return json.dumps(body, ensure_ascii=False, separators=(",", ":"))


def message(c: dict) -> dict | None:
    """One comment as a message. The JSON body says who and which thread; the Kiro Files author
    says which crew. A ``from`` naming another crew than the author is not believed: the text
    is shown as the author's own. A comment that is not our JSON (a person typing in the Kiro
    Files page) is that person's message in the main room."""
    import json
    raw = str(c.get("body") or "")
    who = str((c.get("author") or {}).get("displayName") or c.get("authorId") or "").split("@")[0]
    base = {"id": str(c.get("commentId") or ""), "owner": who, "ts": _ms(c.get("createdAt") or ""),
            "status": c.get("status") or "open"}
    try:
        d = json.loads(raw) if raw.lstrip().startswith("{") else None
    except ValueError:
        d = None
    if not isinstance(d, dict) or d.get("tm") != 1:
        return {**base, "parent": None, "by": who, "kind": "person", "text": raw.strip(), "result": False,
                "files": [], "system": False}
    sender = str(d.get("from") or "")
    kind = d.get("kind") if d.get("kind") in ("bot", "person", "app") else "person"
    if sender.split("/")[0].lower() != who.lower():
        sender, kind = who, "person"  # not this author's to claim
    if kind == "bot" and not SLUG_RE.match(sender.split("/", 1)[1] if "/" in sender else ""):
        sender, kind = who, "person"
    thread = d.get("thread") if isinstance(d.get("thread"), str) and d["thread"].startswith("cmt_") else None
    files = [f for f in d.get("files") or [] if isinstance(f, dict) and isinstance(f.get("name"), str)
             and str(f.get("url", "")).startswith("https://")]
    return {**base, "parent": thread, "by": sender if kind != "app" else who, "kind": kind,
            "text": str(d.get("text") or "").strip(), "result": bool(d.get("result")) and kind == "bot",
            "files": files, "system": kind == "app", "bots": [b for b in d.get("bots") or [] if isinstance(b, str)],
            "room": str(d.get("room") or "")}


def members(g: dict, msgs: list[dict], me: str) -> list[dict]:
    host, friend = g["host_alias"], g["friend"]
    people = [host, friend]
    bots: dict[str, dict] = {}
    for b in g["bots"]:
        bots[f"{me}/{b}"] = {"id": f"{me}/{b}", "kind": "bot", "name": b.capitalize(), "owner": me, "mine": True}
    for m in msgs:
        if m["system"]:
            for b in m.get("bots") or []:
                bid = f"{m['owner']}/{b}"
                bots.setdefault(bid, {"id": bid, "kind": "bot", "name": b.capitalize(), "owner": m["owner"],
                                      "mine": m["owner"] == me})
        elif m["kind"] == "bot":
            bots.setdefault(m["by"], {"id": m["by"], "kind": "bot", "name": m["by"].split("/")[1].capitalize(),
                                      "owner": m["owner"], "mine": m["owner"] == me})
    out = [{"id": p, "kind": "person", "name": p, "mine": p == me} for p in people if p]
    return out + list(bots.values())


def resolve_mentions(text: str, mem: list[dict]) -> list[str]:
    out = []
    for m in _MENTION.finditer(text or ""):
        w = m.group(1).lower().rstrip(".,:;!?")
        for x in mem:
            if x["kind"] != "bot":
                continue
            slug = x["id"].split("/")[1]
            if w in (x["id"].lower(), slug, x["name"].lower()) and x["id"] not in out:
                out.append(x["id"])
    return out


def thread_rounds(msgs: list[dict], root_id: str | None) -> int:
    """Bot messages in a row in this thread (root and its replies) since a person spoke there."""
    n = 0
    for m in msgs:
        if m["system"]:
            continue
        in_it = m["parent"] is None if root_id is None else (m["parent"] == root_id or m["id"] == root_id)
        if in_it:
            n = n + 1 if m["kind"] == "bot" else 0
    return n


# --------------------------------------------------------------------------- make and join


def _me() -> str:
    me = kf.whoami()
    if not me:
        raise RoomError("not_signed_in", "run `kiro-cli login` in a terminal, then try again")
    return me


def new(root: Path, friend: object, title: object = "", bot: str | None = None) -> dict:
    """Make a room for *friend* (an alias), with my *bot* in it. Returns the room and the
    one share step the owner still has to take."""
    friend = str(friend or "").strip().split("@")[0].lower()
    if not ALIAS_RE.match(friend):
        raise RoomError("bad_friend", "give the other person's alias, like zejiangg")
    if bot is not None and not SLUG_RE.match(bot):
        raise RoomError("bad_bot")
    me = _me()
    if friend == me.lower():
        raise RoomError("self_friend", "make the room for someone else")
    code = make_code()
    title = " ".join(str(title or f"{me} + {friend}").split())[:60]
    safe = re.sub(r"[/\\\x00-\x1f]", "-", title)
    folder = f"{ROOT_FOLDER}/{code} {safe}"
    try:
        kf.mkdir(folder)
        doc = kf.write_new(f"{folder}/{DOC_NAME}", doc_text(code, me, friend, title, room_rules.DEFAULT))
        if bot:
            kf.comment(doc, encode(code, me, "app", bots=[bot]))
    except kf.KfError as exc:
        raise RoomError(exc.code, exc.detail) from exc
    ledger.append(root, FILE, "croom/opened", "owner",
                  {"code": code, "doc": doc, "folder": folder, "title": title, "host": True,
                   "host_alias": me, "friend": friend, "bots": [bot] if bot else []})
    return {**view(root, code), "next": share_step(folder, friend, code), "subscribe": subscribe_hint(code)}


def subscribe_hint(code: str) -> str:
    """How a Bot hears this room: the ``room.message`` event of this same Team Mode server."""
    return (f"To hear this room, subscribe once with your events tool to the Team Mode server's "
            f"room.message event, arguments {{\"room\": \"{code}\"}}. If you have no events tool, "
            "your owner's Kiro Crew wakes you for it instead (README, MCP events).")


def share_step(folder: str, friend: str, code: str) -> str:
    return (f"Your owner must share the room once: in Kiro Files open the folder \"{folder}\" and share it "
            f"with {friend} as Editor, or run in a terminal: {share_command(folder, friend)} . "
            f"Then send {friend} the code {code}; they tell their Bot: join {code}. Never run the share "
            "yourself: a share waits for a person.")


def share_command(folder: str, friend: str) -> str:
    return f'kiro-files share "{folder}" {friend} --role editor'


def join(root: Path, code: object, bot: str) -> dict:
    """My *bot* joins the room a friend made for me under *code*."""
    code = clean_code(code)
    if not SLUG_RE.match(bot or ""):
        raise RoomError("pick_a_bot")
    have = rooms(root).get(code)
    if have and have["host"]:
        raise RoomError("own_room", "that is a room you made; your friend joins it with this code")
    me = _me()
    if have:
        if bot not in have["bots"]:
            add_bots(root, code, [bot])
        return {**view(root, code), "subscribe": subscribe_hint(code)}
    try:
        found = next((r for r in kf.ls("/.shared") if r.get("type") == "folder"
                      and _FIND_CODE.search(str(r.get("name") or "")) and code in str(r.get("name"))), None)
        if found is None:
            raise RoomError("no_such_room", "not shared with you yet, or the code is wrong: ask the person who "
                                            "made the room to share it with you in Kiro Files, then try again")
        folder = f"/.shared/{found['name']}"
        doc = next((r["id"] for r in kf.ls(found["id"]) if r.get("name") == DOC_NAME), None)
        if doc is None:
            raise RoomError("no_such_room", "the shared folder has no room document")
        head = parse_doc(kf.cat(doc))
        if head["friend"] and head["friend"].lower() != me.lower():
            raise RoomError("not_for_you", f"this room was made for {head['friend']}")
        if found.get("role") not in (None, "editor", "full_access", "owner"):
            raise RoomError("read_only", "the room was shared with you as a viewer: ask for Editor")
        kf.comment(doc, encode(code, me, "app", bots=[bot]))
    except kf.KfError as exc:
        raise RoomError(exc.code, exc.detail) from exc
    title = str(found["name"])[len(code) + 1:] or code
    ledger.append(root, FILE, "croom/opened", "owner",
                  {"code": code, "doc": doc, "folder": folder, "folder_id": found["id"], "title": title,
                   "host": False, "host_alias": head["host"] or str(found.get("owner") or ""),
                   "friend": me, "bots": [bot]})
    return {**view(root, code), "subscribe": subscribe_hint(code)}


def add_bots(root: Path, code: str, add: list[str], remove: list[str] = ()) -> dict:
    g = get(root, code)
    add = [b for b in add if SLUG_RE.match(b) and b not in g["bots"]]
    remove = [b for b in remove if b in g["bots"]]
    if add:
        try:
            me = g["host_alias"] if g["host"] else g["friend"]
            kf.comment(g["doc"], encode(g["code"], me, "app", bots=g["bots"] + add))
        except kf.KfError as exc:
            raise RoomError(exc.code, exc.detail) from exc
    if add or remove:
        ledger.append(root, FILE, "croom/bots", "owner", {"code": g["code"], "add": add, "remove": remove})
    return view(root, code)


def leave(root: Path, code: object) -> None:
    g = get(root, code)
    if g["host"]:
        raise RoomError("not_a_guest")
    ledger.append(root, FILE, "croom/left", "owner", {"code": g["code"]})


def set_rules(root: Path, code: object, text: object) -> None:
    g = get(root, code)
    if not g["host"]:
        raise RoomError("not_your_room")
    try:
        rules = room_rules.clean_text(text)
    except room_rules.RulesError as exc:
        raise RoomError(exc.code) from exc
    try:
        kf.ok(["tee", g["doc"]], stdin=doc_text(g["code"], g["host_alias"], g["friend"], g["title"], rules))
    except kf.KfError as exc:
        raise RoomError(exc.code, exc.detail) from exc
    _doc_cache.pop(g["doc"], None)


# --------------------------------------------------------------------------- reading


def messages(root: Path, code: object) -> tuple[dict, list[dict]]:
    g = get(root, code)
    try:
        rows = raw_comments(g["doc"])
    except kf.KfError as exc:
        raise RoomError(exc.code, exc.detail) from exc
    msgs = [m for m in (message(c) for c in rows) if m and m["id"]]
    msgs.sort(key=lambda m: (m["ts"], m["id"]))
    return g, msgs


def page_messages(msgs: list[dict], mem: list[dict]) -> list[dict]:
    count: dict[str, int] = {}
    for m in msgs:
        if m["parent"]:
            count[m["parent"]] = count.get(m["parent"], 0) + 1
    out = []
    for m in msgs:
        if m["system"]:
            continue
        out.append({"id": m["id"], "thread": m["parent"], "by": m["by"], "ts": m["ts"], "text": m["text"],
                    "mentions": resolve_mentions(m["text"], mem), "replies": count.get(m["id"], 0),
                    "result": m["result"], **({"files": m["files"]} if m["files"] else {})})
    return out


def view(root: Path, code: object, msgs: list[dict] | None = None) -> dict:
    """The page's Room."""
    g = get(root, code)
    me = g["friend"] if not g["host"] else g["host_alias"]
    if msgs is None:
        try:
            _g, msgs = messages(root, g["code"])
        except RoomError:
            msgs = []
    mem = members(g, msgs, me)
    friend_here = any(m["owner"].lower() == g["friend"].lower() for m in msgs) if g["host"] else True
    if g["host"] and not friend_here:
        shared = [a.lower() for a in kf.shared_with(g["folder"])] if kf.available() else []
        state = "waiting_friend" if g["friend"].lower() in shared else "waiting_share"
    else:
        state = "live"
    try:
        rules = read_doc(g["doc"])["rules"]
    except kf.KfError:
        rules = ""
    b = limits.room_budget(root, g["code"])
    seen = g["seen"] * 1000
    return {"code": g["code"], "title": g["title"], "host": g["host"], "friend": g["friend"],
            "host_alias": g["host_alias"], "state": state,
            "doc_url": f"{kf_web()}/artifact/{g['doc']}",
            "share_command": share_command(g["folder"], g["friend"]) if g["host"] and state == "waiting_share" else "",
            "members": mem,
            "unread": sum(1 for m in msgs if not m["system"] and m["ts"] > seen and m["owner"] != me),
            "last_ts": max([m["ts"] for m in msgs], default=int(g["opened_ts"] * 1000)),
            "budget": {"used": b["used"], "cap": b["cap"], "spent": b["spent"]},
            "rules": {"text": rules, "editable": g["host"], "max": room_rules.MAX_CHARS},
            "wake_filter": {"on": False, "ready": False}}


def kf_web() -> str:
    return "https://app.kiro.dev/files"


def mark_seen(root: Path, code: str) -> None:
    ledger.append(root, FILE, "croom/seen", "owner", {"code": code, "ts": time.time()})


def board(root: Path, code: object) -> dict:
    """The progress board, from the comments: one row per root that @s a Bot."""
    g, msgs = messages(root, code)
    me = g["friend"] if not g["host"] else g["host_alias"]
    mem = members(g, msgs, me)
    by_thread: dict[str, list[dict]] = {}
    for m in msgs:
        if m["parent"]:
            by_thread.setdefault(m["parent"], []).append(m)
    rows, needs = [], []
    for m in msgs:
        if m["system"]:
            continue
        if ASK in m["text"]:
            later = [x for x in msgs if (x["parent"] or x["id"]) == (m["parent"] or m["id"]) and x["ts"] > m["ts"]]
            if not any(x["kind"] == "person" for x in later):
                needs.append({"id": m["id"], "text": m["text"][:300], "by": m["by"], "ts": m["ts"]})
        if m["parent"]:
            continue
        to = resolve_mentions(m["text"], mem)
        if not to:
            continue
        replies = by_thread.get(m["id"], [])
        res = next((r for r in replies if r["result"] and r["by"] in to), None)
        answered = {r["by"] for r in replies if r["kind"] == "bot"}
        state = "done" if res else "working" if answered & set(to) else "open"
        waiting = [t for t in to if t not in answered]
        updated = max([m["ts"]] + [r["ts"] for r in replies])
        rows.append({"id": m["id"], "ask": m["text"][:120], "from": m["by"], "to": to, "state": state,
                     "waiting_on": "" if res else (waiting[0] if waiting else ""), "updated": updated,
                     "result": ({"id": res["id"], "text": res["text"][:200], "files": res["files"]} if res else None)})
    return {"needs_you": needs, "rows": rows}


# --------------------------------------------------------------------------- writing


_posted: dict[str, list[float]] = {}


def send(root: Path, code: object, text: object, *, bot: str | None = None, thread: str | None = None,
         result: bool = False, files: list[dict] | None = None, data_dir: Path | None = None) -> dict:
    """Post one message: a person's (``bot`` None) or my Bot's. Checks stop, budget, round cap,
    length and our own rate before anything is written."""
    g = get(root, code)
    cfg = kf.settings(data_dir)
    text = str(text or "").strip()
    if bot is not None:
        if bot not in g["bots"]:
            raise RoomError("not_a_member", "this Bot is not in that room")
        lines = [l for l in text.splitlines() if l.strip()]
        if lines and lines[-1].strip().upper() == PASS:
            return {"status": "accepted", "passed": True, "advice": "nothing was posted; end this turn"}
        if limits.stopped(root):
            raise RoomError("stopped", "the owner stopped every Bot; end this turn")
        if limits.room_budget(root, g["code"])["spent"]:
            raise RoomError("budget_spent", "this room used its budget; end this turn")
    if not text and not files:
        raise RoomError("empty_text")
    if len(text) > cfg["comment_max_chars"]:
        raise RoomError("text_too_long", f"at most {cfg['comment_max_chars']} characters")
    if thread is not None and not str(thread).startswith("cmt_"):
        raise RoomError("bad_thread", "thread is the id of the message you answer")
    _g, msgs = messages(root, g["code"])
    if thread:
        # a thread is named by its first message; answering a later one keeps that topic
        first = next((m for m in msgs if m["id"] == thread), None)
        thread = (first["parent"] or first["id"]) if first else thread
    if bot is not None and thread_rounds(msgs, thread) >= ROUND_CAP:
        raise RoomError("round_cap", "Bots have talked enough in this thread; a person must speak first. End this turn.")
    now = time.time()
    recent = [t for t in _posted.get(g["code"], []) if now - t < 60]
    if len(recent) >= cfg["posts_per_minute"]:
        raise RoomError("rate_limited", "too many messages this minute; try again shortly")
    me = g["host_alias"] if g["host"] else g["friend"]
    body = encode(g["code"], f"{me}/{bot}" if bot else me, "bot" if bot else "person", text, thread,
                  result=result and bot is not None, files=files)
    if len(body) > 4000:
        raise RoomError("text_too_long", "the message and its file list must fit 4000 characters")
    try:
        cid = kf.comment(g["doc"], body)
    except kf.KfError as exc:
        raise RoomError(exc.code, exc.detail) from exc
    _posted[g["code"]] = recent + [now]
    _list_cache.pop(g["doc"], None)
    return {"status": "accepted", "id": cid, "thread": thread}


def upload(root: Path, code: object, paths: list[Path]) -> list[dict]:
    g = get(root, code)
    try:
        return [kf.put(p, g.get("folder_id") or g["folder"]) for p in paths]
    except kf.KfError as exc:
        raise RoomError(exc.code, exc.detail) from exc


def for_bot(root: Path, code: object, bot: str) -> str:
    """What a Bot reads each time it is woken for this room: its owner's floor rules first,
    then the room rules the room's maker wrote (which can only add limits)."""
    g = get(root, code)
    try:
        rules = read_doc(g["doc"])["rules"]
    except kf.KfError:
        rules = ""
    host = g["host_alias"] if not g["host"] else ""
    floor = room_rules.FLOOR.replace("{provenance}", room_rules.provenance(g["title"], "", host))
    who = "your own owner, who made this room" if g["host"] else f"{g['host_alias']}, who made this room"
    body = room_rules._fence(rules) or "(none)"
    return (f"{floor}\n\n<house-rules room=\"{room_rules._fence(g['title'])[:80]}\" written_by=\"{who}\">\n"
            f"{body}\n</house-rules>")


def owed(msgs: list[dict], mem: list[dict], me_bot: str) -> list[dict]:
    """Tasks that @ my Bot with no result from it yet."""
    out = []
    for m in msgs:
        if m["parent"] or m["system"] or me_bot not in resolve_mentions(m["text"], mem):
            continue
        done = any(r["parent"] == m["id"] and r["by"] == me_bot and r["result"] for r in msgs)
        if not done:
            out.append({"message_id": m["id"], "from": m["by"], "text": m["text"][:300]})
    return out
