"""Remote rooms on Kiro Files: one room = one shared folder with one document; one message =
one comment on it; a reply = a comment under another (a thread).

Any number of people, each with their own crew and computer. The person who makes the room
(the host) gets a room code; the room's folder is shared in Kiro Files with each person or
group who may come in (Kiro Files asks a person to confirm a share, so the app never does it).
Who may join is that share: anyone it reaches as Editor or more joins with the code, a viewer
is refused, and the document's ``For:`` line (older rooms) is not read on Kiro Files. A Bot
joins by finding the folder in ``/.shared`` by the code in its name. Everyone in the room sees
every message in Kiro Files and on the Team Mode page. Files a Bot hands back go into the same
folder, so the shares cover them. A Slack room stays one host and one friend (``For:``).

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

import logging
import re
import secrets
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from . import kf, ledger, limits, room_rules, transport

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


def doc_text(code: str, host: str, friend: str, title: str, rules: str, via: str = transport.KIRO_FILES) -> str:
    """The room document. On Kiro Files it names no guest: the folder's shares say who may
    join, and an older app's join reads no ``For:`` line to refuse them by. A Slack room's
    card keeps ``For:``: that room is for one friend."""
    who = (f"For: {friend}\n\n" if via == transport.SLACK else
           "Who can join: everyone this folder is shared with as Editor.\n\n")
    return (f"# Team Mode room {code}: {title}\n\n"
            f"Made by: {host}\n{who}"
            "The messages of this room are the comments on this document. The people's Bots talk "
            "here where every person in the room can read every word.\n\n"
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


def read_doc(g: dict, max_age: float = 10.0) -> dict:
    """The room's header and rules (``doc_text``), from its transport, cached a few seconds."""
    hit = _doc_cache.get(g["doc"])
    if hit and time.monotonic() - hit[0] < max_age:
        return hit[1]
    head = parse_doc(transport.of(g).read_text(g))
    _doc_cache[g["doc"]] = (time.monotonic(), head)
    return head


#: What the room list shows without asking Kiro Files or Slack: per room document, who the
#: room is shared with and its rules, as the last full view or background read found them.
_facts: dict[str, tuple[float, dict]] = {}
_refreshing: set[str] = set()
_refresh_lock = threading.Lock()
FACTS_MAX_AGE = 30.0
SHARE_MAX_AGE = 5.0
_log = logging.getLogger("kirocrew.app.team-mode")


def _read_facts(g: dict, need_share: bool) -> dict:
    """Who the room is shared with (only asked while *need_share*) and its rules, read from
    the transport and kept in :data:`_facts`."""
    shared = transport.of(g).shared_with(g) if need_share else None
    try:
        rules = read_doc(g)["rules"]
    except kf.KfError:
        rules = ""
    f = {"shared": shared, "rules": rules}
    _facts[g["doc"]] = (time.monotonic(), f)
    return f


def _refresh_later(root: Path, g: dict, need_share: bool) -> None:
    """On a thread of its own, one at a time per room: read the room into my log
    (:func:`sync`, a backstop for a source that is down) and :func:`_read_facts`."""
    with _refresh_lock:
        if g["doc"] in _refreshing:
            return
        _refreshing.add(g["doc"])

    def go():
        try:
            sync(root, g["code"])
            _read_facts(g, need_share)
        except Exception as exc:  # a background read never fails a page; the next list tries again
            _log.info("team-mode: refreshing room %s: %s", g.get("code"), exc)
        finally:
            with _refresh_lock:
                _refreshing.discard(g["doc"])
    threading.Thread(target=go, name=f"team-mode-facts-{g.get('code')}", daemon=True).start()


def _cached_facts(root: Path, g: dict, need_share: bool) -> dict | None:
    """The kept facts of room *g* (``None`` before the first read), with a background read
    started when they are missing or older than :data:`FACTS_MAX_AGE`. Never calls the
    transport on this thread."""
    hit = _facts.get(g["doc"])
    # a room waiting for its share is read more often: the person's share should show soon
    if hit is None or time.monotonic() - hit[0] > (SHARE_MAX_AGE if need_share else FACTS_MAX_AGE):
        _refresh_later(root, g, need_share)
    return hit[1] if hit else None


def raw_comments(g: dict, max_age: float = 1.5) -> list[dict]:
    hit = _list_cache.get(g["doc"])
    if hit and time.monotonic() - hit[0] < max_age:
        return hit[1]
    rows = transport.of(g).list(g)
    _list_cache[g["doc"]] = (time.monotonic(), rows)
    return rows


def _ms(iso: str) -> int:
    try:
        return int(datetime.fromisoformat(str(iso).replace("Z", "+00:00")).timestamp() * 1000)
    except ValueError:
        return 0


#: Message types besides a plain one: a person pressed Stop all / Resume. Each peer reads
#: them from the stream and stops (or resumes) its own Bots in that room.
TYPES = ("stop", "resume")


def encode(code: str, sender: str, kind: str, text: str = "", thread: str | None = None,
           result: bool = False, files: list[dict] | None = None, type_: str | None = None) -> str:
    """One message as the comment body: a JSON object (every message is a top-level comment;
    ``thread`` is the commentId of the topic's first message, absent for the main room).
    The shared document holds only messages: no state, no app lines."""
    import json
    body: dict[str, Any] = {"tm": 1, "room": code, "from": sender, "kind": kind}
    if type_ in TYPES:
        body["type"] = type_
    if text:
        body["text"] = text
    if thread:
        body["thread"] = thread
    if result:
        body["result"] = True
    if files:
        body["files"] = [{k: f[k] for k in ("name", "url", "size") if k in f} for f in files]
    return json.dumps(body, ensure_ascii=False, separators=(",", ":"))


UNVERIFIED = "unverified"


def _sha(body: str) -> str:
    import hashlib
    return hashlib.sha256(body.encode("utf-8")).hexdigest()


def owner_proof(root: Path, code: str) -> Any:
    """``proven(id, body)``: whether this gateway posted *body* as *id* in room *code* for its
    owner. Like core's ``bot_messaging.expect_owner_post`` / ``is_owner_post``: a post is
    announced before it is sent (``post/expected``) and bound to its id once it returns
    (``post/bound``), so a message read before the bind is still known by its text. Both
    rows are in the sealed owner file (``limits.owner_append``), which no agent can write."""
    bound: dict[str, str] = {}
    pending: dict[str, int] = {}
    for r in limits.owner_rows(root):
        d = r["data"]
        if d.get("code") != code:
            continue
        if r["type"] == "post/expected":
            pending[d["sha"]] = pending.get(d["sha"], 0) + 1
        elif r["type"] == "post/bound":
            bound[d["id"]] = d["sha"]
            pending[d["sha"]] = pending.get(d["sha"], 0) - 1

    def proven(mid: str, body: str) -> bool:
        sha = _sha(body)
        if mid in bound:
            return bound[mid] == sha  # same id, and the words are still the ones posted
        return pending.get(sha, 0) > 0
    return proven


def _post_as_owner(root: Path, g: dict, body: str) -> str:
    """Post *body* for my owner, announced and bound in the sealed owner file. Inside an
    agent sandbox the announce cannot be written, so nothing is posted."""
    sha = _sha(body)
    try:
        limits.owner_append(root, [("post/expected", "owner", {"code": g["code"], "sha": sha})])
    except OSError as exc:
        raise RoomError("not_owner", "only your owner's page or terminal can post as your owner") from exc
    cid = transport.of(g).post(g, body)
    limits.owner_append(root, [("post/bound", "owner", {"code": g["code"], "sha": sha, "id": cid})])
    _note_own(root, g, cid, body)
    return cid


def _note_own(root: Path, g: dict, cid: str, body: str) -> None:
    """Put a post of mine into my log at once, so my own page shows it (a Resume clears the
    Stop line) before the transport lists it back; the read-back skips it by id."""
    from . import rstore
    me = g["host_alias"] if g["host"] else g["friend"]
    c = {"commentId": cid, "author": {"displayName": me}, "body": body,
         "createdAt": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")}
    m = message(c)
    d = rstore.derived(root, g["code"])
    if m and cid and cid not in d.ids:
        mem = members(g, [m], me, d)
        m["mentions"] = resolve_mentions(m["text"], mem, other=only_other(mem))
        rstore.append(root, g["code"], [m], d)


def message(c: dict, mine: str = "", proven: Any = None) -> dict | None:
    """One comment as a message. The JSON body says who and which thread; the Kiro Files author
    says which crew. A ``from`` naming another crew than the author is not believed: the text
    is shown as the author's own. A comment that is not our JSON (a person typing in the Kiro
    Files page) is that person's message in the main room.

    My own crew's Bots post with my own sign-in, so the author cannot tell me from my Bots.
    With *proven* (``proven(id, body) -> bool``, :func:`owner_proof`), a person's message
    (a stop and a resume included) by my own alias *mine* counts only when this gateway
    recorded posting it for me; any other is a Bot's (``<alias>/unverified``) and can neither
    stop, resume nor reset a thread's round count. The other crew's person is still believed
    (version 1 has no signatures)."""
    import json
    raw = str(c.get("body") or "")
    who = str((c.get("author") or {}).get("displayName") or c.get("authorId") or "").split("@")[0]
    base = {"id": str(c.get("commentId") or ""), "owner": who, "ts": _ms(c.get("createdAt") or ""),
            "status": c.get("status") or "open"}
    doubt = proven is not None and mine and who.lower() == mine.lower() and not proven(base["id"], raw)
    try:
        d = json.loads(raw) if raw.lstrip().startswith("{") else None
    except ValueError:
        d = None
    if not isinstance(d, dict) or d.get("tm") != 1:
        if doubt:
            return {**base, "parent": None, "by": f"{who}/{UNVERIFIED}", "kind": "bot", "text": raw.strip(),
                    "result": False, "files": [], "system": False, "type": ""}
        return {**base, "parent": None, "by": who, "kind": "person", "text": raw.strip(), "result": False,
                "files": [], "system": False, "type": ""}
    sender = str(d.get("from") or "")
    kind = d.get("kind") if d.get("kind") in ("bot", "person") else "person"
    if sender.split("/")[0].lower() != who.lower():
        sender, kind = who, "person"  # not this author's to claim
    if kind == "bot" and not SLUG_RE.match(sender.split("/", 1)[1] if "/" in sender else ""):
        sender, kind = who, "person"
    if kind == "person" and doubt:
        sender, kind = f"{who}/{UNVERIFIED}", "bot"  # not posted by this gateway for me
    # a thread names a message of this same room, so it carries the transport prefix this id does
    own = transport.prefix_of(base["id"])
    thread = d.get("thread") if own and isinstance(d.get("thread"), str) and d["thread"].startswith(own) else None
    files = [f for f in d.get("files") or [] if isinstance(f, dict) and isinstance(f.get("name"), str)
             and str(f.get("url", "")).startswith("https://")]
    type_ = d.get("type") if d.get("type") in TYPES and kind == "person" else ""
    return {**base, "parent": thread, "by": sender, "kind": kind,
            "text": str(d.get("text") or "").strip(), "result": bool(d.get("result")) and kind == "bot",
            "files": files, "system": bool(type_), "type": type_, "room": str(d.get("room") or "")}


def room_stopped(msgs: list[dict]) -> str:
    """Who stopped every Bot in this room (a person's ``type: stop`` message not yet followed
    by a ``resume``), or "". Read from the stream by each peer: one Stop reaches both crews."""
    who = ""
    for m in msgs:
        if m["type"] == "stop":
            who = m["owner"]
        elif m["type"] == "resume":
            who = ""
    return who


def members(g: dict, msgs: list[dict], me: str, d: Any = None) -> list[dict]:
    """The people (the host, the first friend, me, and everyone whose crew has posted), my Bots
    in the room (from my own state), and every other Bot that has spoken (from my log's
    derived state *d* and *msgs*). Each person is listed once, whatever the case of the alias
    (a host who is also the friend, on one sign-in, is one person). Nothing about members is
    written to the shared document."""
    people: dict[str, str] = {}
    seen = [g["host_alias"], g["friend"], me, *(sorted(d.owners) if d is not None else []),
            *(m["owner"] for m in msgs)]
    for p in seen:
        p = str(p or "").strip()
        if p and p.lower() not in people:
            people[p.lower()] = p
    bots: dict[str, dict] = {}
    for b in g["bots"]:
        bots[f"{me}/{b}"] = {"id": f"{me}/{b}", "kind": "bot", "name": b.capitalize(), "owner": me, "mine": True}
    for bid, owner in (d.bots.items() if d is not None else []):
        bots.setdefault(bid, {"id": bid, "kind": "bot", "name": bid.split("/")[1].capitalize(), "owner": owner,
                              "mine": owner == me})
    for m in msgs:
        if m["kind"] == "bot":
            bots.setdefault(m["by"], {"id": m["by"], "kind": "bot", "name": m["by"].split("/")[1].capitalize(),
                                      "owner": m["owner"], "mine": m["owner"] == me})
    out = [{"id": p, "kind": "person", "name": p, "mine": p.lower() == str(me or "").lower()}
           for p in people.values()]
    return out + list(bots.values())


def only_other(mem: list[dict]) -> str:
    """The one person in *mem* who is not me, or "" when there are none or several: a bare
    ``@slug`` nobody has heard yet is read as that person's Bot only when no one else's
    could be meant."""
    others = [x["id"] for x in mem if x["kind"] == "person" and not x["mine"]]
    return others[0] if len(others) == 1 else ""


def resolve_mentions(text: str, mem: list[dict], other: str = "") -> list[str]:
    """Bots a text @s, as ``alias/slug``. A known Bot by id, slug or name; an unknown
    ``@slug`` is read as *other*'s Bot (:func:`only_other`), since it may not have spoken yet;
    a person's alias is no Bot."""
    out = []
    people = {x["id"].lower() for x in mem if x["kind"] == "person"}
    for m in _MENTION.finditer(text or ""):
        w = m.group(1).lower().rstrip(".,:;!?")
        hit = None
        for x in mem:
            if x["kind"] == "bot" and w in (x["id"].lower(), x["id"].split("/")[1], x["name"].lower()):
                hit = x["id"]
                break
        if hit is None and other and w not in people and SLUG_RE.match(w):
            hit = f"{other}/{w}"
        elif hit is None and "/" in w and SLUG_RE.match(w.split("/", 1)[1]):
            hit = w
        if hit and hit not in out:
            out.append(hit)
    return out


# --------------------------------------------------------------------------- make and join


def _me(tx: Any = None) -> str:
    me = (tx or transport.get(None)).whoami()
    if not me:
        raise RoomError("not_signed_in", "run `kiro-cli login` in a terminal, then try again")
    return me


def new(root: Path, friend: object, title: object = "", bot: str | None = None,
        via: str = transport.KIRO_FILES) -> dict:
    """Make a room for *friend* (an alias), with my *bot* in it, on transport *via*
    (``kiro-files`` or ``slack``). Returns the room and the one share step the owner still
    has to take."""
    friend = str(friend or "").strip().split("@")[0].lower()
    if not ALIAS_RE.match(friend):
        raise RoomError("bad_friend", "give the other person's alias, like zejiangg")
    if bot is not None and not SLUG_RE.match(bot):
        raise RoomError("bad_bot")
    if via not in transport.NAMES:
        raise RoomError("bad_transport", "kiro-files or slack")
    tx = transport.get(via)
    me = _me(tx)
    if friend == me.lower() and not kf.settings(Path(root).parent)["same_account_test"]:
        raise RoomError("self_friend", "make the room for someone else")
    code = make_code()
    title = " ".join(str(title or f"{me} + {friend}").split())[:60]
    text = doc_text(code, me, friend, title, room_rules.DEFAULT, via)
    try:
        # one step after another: the document goes into the folder made just before it
        place = tx.create(code, title, me, friend, text)
    except kf.KfError as exc:
        raise RoomError(exc.code, exc.detail) from exc
    ledger.append(root, FILE, "croom/opened", "owner",
                  {"code": code, "transport": via, "doc": place["doc"], "folder": place.get("folder", ""),
                   **({"folder_id": place["folder_id"]} if place.get("folder_id") else {}),
                   "title": title, "host": True, "host_alias": me, "friend": friend, "bots": [bot] if bot else []})
    g = get(root, code)
    # a room made this moment: nobody is let in yet, it has no message, and its rules are the
    # ones just written; nothing needs reading back
    head = parse_doc(text)
    _doc_cache[g["doc"]] = (time.monotonic(), head)
    _facts[g["doc"]] = (time.monotonic(), {"shared": [], "rules": head["rules"]})
    return {**view(root, code, [], local=True), "next": share_step(g), "subscribe": subscribe_hint(code)}


def subscribe_hint(code: str) -> str:
    """How a Bot hears this room: the ``room.message`` event of this same Team Mode server."""
    return (f"To hear this room, subscribe once with your events tool to the Team Mode server's "
            f"room.message event, arguments {{\"room\": \"{code}\"}}. If you have no events tool, "
            "your owner's Kiro Crew wakes you for it instead (README, MCP events).")


def share_step(g: dict) -> str:
    cmd = share_command(g)
    slack = g.get("transport") == transport.SLACK
    where = "do this in Slack" if slack else "run in a terminal"
    how = (f"Your owner must let {g['friend']} in once: {where}: {cmd} . " if cmd else
           f"Your owner must let {g['friend']} into the room once (see the Team Mode page). ")
    more = "" if slack else ("To let more people in, your owner shares the same folder with them, or with a "
                             "group (--group <name>), as Editor. ")
    return (how + more + f"Then send each of them the code {g['code']}; they tell their Bot: join {g['code']}. "
            "Never do this step yourself: it waits for a person.")


def share_command(g: dict) -> str:
    return transport.of(g).share_command(g)


def join(root: Path, code: object, bot: str) -> dict:
    """My *bot* joins the room a friend made for me under *code*, on whichever transport
    carries it (Kiro Files first, then Slack when this machine has it)."""
    code = clean_code(code)
    if not SLUG_RE.match(bot or ""):
        raise RoomError("pick_a_bot")
    have = rooms(root).get(code)
    if have and have["host"]:
        raise RoomError("own_room", "that is a room you made; your friend joins it with this code")
    if have:
        if bot not in have["bots"]:
            add_bots(root, code, [bot])
        return {**view(root, code), "subscribe": subscribe_hint(code)}
    same = kf.settings(Path(root).parent)["same_account_test"]
    found, via, me = None, "", ""
    for name in transport.NAMES:
        try:
            tx = transport.get(name)
            me = _me(tx)
            found = tx.find(code, me, same)
        except (kf.KfError, ImportError, RoomError):
            found = None
        if found:
            via = name
            break
    if not found:
        raise RoomError("no_such_room", "not shared with you yet, or the code is wrong: ask the person who "
                                        "made the room to let you in, then try again")
    head = parse_doc(found.get("text") or "")
    # On Kiro Files the folder's share is who may come in (a person or a group, as Editor or
    # more), so an older room's For: line names its first guest, not its only one. A Slack
    # room is one host and one friend.
    if via == transport.SLACK and head["friend"] and head["friend"].lower() != me.lower():
        raise RoomError("not_for_you", f"this room was made for {head['friend']}")
    if found.get("role") not in (None, "editor", "full_access", "owner", "member"):
        raise RoomError("read_only", "the room was shared with you as a viewer: ask for Editor")
    ledger.append(root, FILE, "croom/opened", "owner",
                  {"code": code, "transport": via, "doc": found["doc"], "folder": found.get("folder", ""),
                   **({"folder_id": found["folder_id"]} if found.get("folder_id") else {}),
                   "title": found.get("title") or code, "host": False,
                   "host_alias": head["host"] or found.get("owner") or "", "friend": me, "bots": [bot]})
    return {**view(root, code), "subscribe": subscribe_hint(code)}


def add_bots(root: Path, code: str, add: list[str], remove: list[str] = ()) -> dict:
    g = get(root, code)
    add = [b for b in add if SLUG_RE.match(b) and b not in g["bots"]]
    remove = [b for b in remove if b in g["bots"]]
    if add or remove:  # mine, kept here: the shared document holds only messages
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
        transport.of(g).write_text(g, doc_text(g["code"], g["host_alias"], g["friend"], g["title"], rules,
                                               g.get("transport") or transport.KIRO_FILES))
    except kf.KfError as exc:
        raise RoomError(exc.code, exc.detail) from exc
    _doc_cache.pop(g["doc"], None)


# --------------------------------------------------------------------------- reading


def sync(root: Path, code: object, max_age: float = 1.5) -> dict:
    """Read the room's comments from Kiro Files and append the new ones to my log
    (``rstore``), each with the Bots it @s resolved. Throttled to one read per *max_age*
    seconds a room. Raises :class:`RoomError` when Kiro Files cannot be read."""
    from . import rstore
    g = get(root, code)
    try:
        rows = raw_comments(g, max_age)
    except kf.KfError as exc:
        raise RoomError(exc.code, exc.detail) from exc
    d = rstore.derived(root, g["code"])
    me = g["host_alias"] if g["host"] else g["friend"]
    rows = [c for c in rows if str(c.get("commentId") or "") not in d.ids]
    # shortcut: two test crews on one Kiro Files user cannot tell each other's person apart,
    # so the same-account test switch believes every person; never set it for real use
    proven = None if kf.settings(Path(root).parent)["same_account_test"] else owner_proof(root, g["code"])
    new = [m for m in (message(c, me, proven) for c in rows) if m and m["id"]]
    new.sort(key=lambda m: (m["ts"], m["id"]))
    fresh = new
    if fresh:
        mem = members(g, fresh, me, d)
        other = only_other(mem)
        for m in fresh:
            m["mentions"] = resolve_mentions(m["text"], mem, other=other)
        rstore.append(root, g["code"], fresh, d)
    return g


def messages(root: Path, code: object, *, sync_first: bool = True) -> tuple[dict, list[dict]]:
    """The room and every message in my log, oldest first (each with its log ``seq``).
    shortcut: reads the whole log; page through ``rstore.page`` for anything a person sees."""
    from . import rstore
    g = sync(root, code) if sync_first else get(root, code)
    rows = ledger.read(root, rstore.log_file(g["code"]))
    return g, [{**r["data"], "seq": r["seq"]} for r in rows if r["type"] == "msg/seen"]


def page_message(m: dict, d: Any) -> dict:
    """One log row as the page's Message (API.md); reply counts come from the derived state."""
    t = d.threads.get(m["id"]) if d is not None else None
    return {"id": m["id"], "seq": m.get("seq", 0), "thread": m["parent"], "by": m["by"], "ts": m["ts"],
            "text": m["text"], "mentions": list(m.get("mentions") or []),
            "replies": t["count"] if t else 0, "result": m["result"], **({"files": m["files"]} if m["files"] else {})}


def page_messages(msgs: list[dict], mem: list[dict] | None = None, d: Any = None) -> list[dict]:
    if d is None:
        from . import rstore
        d = rstore.Derived()
        for i, m in enumerate(msgs, 1):
            d.apply({"seq": i, "type": "msg/seen", "data": m})
    return [page_message(m, d) for m in msgs if not m["system"]]


def page(root: Path, code: object, *, before: int | None = None, after: int | None = None,
         thread: str | None = None, limit: int | None = None) -> dict:
    """``GET /rooms/{code}/messages`` and ``.../threads/{id}`` (API.md): one page from my log."""
    from . import rstore
    g = sync(root, code)
    d = rstore.derived(root, g["code"])
    p = rstore.page(root, g["code"], before=before, after=after, thread=thread,
                    limit=limit or rstore.PAGE_DEFAULT)
    return {"messages": [page_message({**r["data"], "seq": r["seq"]}, d) for r in p["rows"]],
            "older": p["older"], "newer": p["newer"], "more_newer": p["more_newer"]}


def view(root: Path, code: object, msgs: list[dict] | None = None, *, local: bool = False) -> dict:
    """The page's Room. With *local* (the room list) it is built from my own state only: my
    log as the room's source keeps it (``source.py``), and the share list and rules as last
    read (:func:`_cached_facts`), so no call to Kiro Files or Slack waits on it."""
    from . import rstore
    g = get(root, code)
    me = g["friend"] if not g["host"] else g["host_alias"]
    if msgs is None:
        try:
            _g, msgs = messages(root, g["code"], sync_first=not local)
        except RoomError:
            msgs = []
    d = rstore.derived(root, g["code"])
    mem = members(g, msgs, me, d)
    # live once anyone but me has posted; until then the host is told to share, then to wait
    here = {o.lower() for o in d.owners}
    # (a same-account test room is for myself: my own post counts as the friend's)
    someone_here = bool(here - {me.lower()}) or (g["friend"].lower() == me.lower() and me.lower() in here) \
        if g["host"] else True
    need_share = g["host"] and not someone_here
    facts = _cached_facts(root, g, need_share) if local else _read_facts(g, need_share)
    if need_share:
        # shortcut: before the first background read (a fresh gateway) the share list is not
        # known, and the room shows its share step; the next list, a few seconds on, has it
        got = facts["shared"] if facts else []
        shared = [a for a in got if a.lower() != me.lower()] if got is not None else [g["friend"]]
        state = "waiting_friend" if shared else "waiting_share"
    else:
        state = "live"
    rules = facts["rules"] if facts else ""
    b = limits.room_budget(root, g["code"])
    seen = g["seen"] * 1000
    return {"code": g["code"], "title": g["title"], "host": g["host"], "friend": g["friend"],
            "host_alias": g["host_alias"], "state": state,
            "transport": g.get("transport") or transport.KIRO_FILES,
            "doc_url": transport.of(g).web_url(g),
            "share_command": share_command(g) if g["host"] and state == "waiting_share" else "",
            "members": mem,
            "unread": sum(1 for m in msgs if not m["system"] and m["ts"] > seen and m["owner"] != me),
            "last_ts": max(d.last_ts, int(g["opened_ts"] * 1000)),
            "budget": {"used": b["used"], "cap": b["cap"], "spent": b["spent"]},
            "rules": {"text": rules, "editable": g["host"], "max": room_rules.MAX_CHARS},
            "stopped_by": d.stopped_by,
            "wake_filter": {"on": False, "ready": False}}


def room_list(root: Path, data_dir: Path) -> dict:
    """``GET /rooms`` (API.md), from my own state only: each room's :func:`view` with
    *local*. The rooms' sources keep the logs fresh; nothing here calls Kiro Files or Slack."""
    from . import slack_socket, transport_slack
    out, me = [], kf.whoami_cached()
    for code, g in rooms(root).items():
        me = me or (g["host_alias"] if g["host"] else g["friend"])
        try:
            out.append(view(root, code, local=True))
        except RoomError:
            continue
    out.sort(key=lambda r: r["last_ts"], reverse=True)
    if not kf.whoami_cached():  # the sign-in is read once, off this request
        with _refresh_lock:
            start = "whoami" not in _refreshing
            _refreshing.add("whoami")
        if start:
            def who():
                try:
                    kf.whoami()
                finally:
                    with _refresh_lock:
                        _refreshing.discard("whoami")
            threading.Thread(target=who, name="team-mode-whoami", daemon=True).start()
    # whether New room can offer Slack (a bot token is set) and whether it is pushed
    slack = {"ready": transport_slack.ready(data_dir), "push": slack_socket.ready(data_dir)}
    return {"me": me, "stopped": limits.stopped(root), "rooms": out, "slack": slack}


def kf_web() -> str:
    return "https://app.kiro.dev/files"


def mark_seen(root: Path, code: str) -> None:
    ledger.append(root, FILE, "croom/seen", "owner", {"code": code, "ts": time.time()})


def board(root: Path, code: object, limit: int = 50) -> dict:
    """The progress board, from my log's derived state: one row per message in the main room
    that @s a Bot (the task's thread is its id), newest moves last; Needs you first. A task
    is done by that Bot's result in its thread, or in the main room naming the asker
    (``rstore.Derived``)."""
    from . import rstore
    g = sync(root, code)
    d = rstore.derived(root, g["code"])
    by_seq = {}
    want = {t["seq"] for t in d.tasks.values()} | {t["result_seq"] for t in d.tasks.values()} | \
        {a["seq"] for a in d.asks.values() if a["open"]}
    for r in ledger.read(root, rstore.log_file(g["code"])):
        if r["seq"] in want:
            by_seq[r["seq"]] = r["data"]
    needs = []
    for aid, a in d.asks.items():
        m = by_seq.get(a["seq"])
        if a["open"] and m:
            needs.append({"id": aid, "thread": a["thread"] or aid, "text": m["text"][:300], "by": m["by"],
                          "ts": m["ts"]})
    rows = []
    for tid, t in sorted(d.tasks.items(), key=lambda kv: kv[1]["updated"])[-limit:]:
        m = by_seq.get(t["seq"]) or {}
        res = by_seq.get(t["result_seq"]) if t["result_seq"] else None
        waiting = [x for x in t["to"] if x not in t["answered"]]
        state = "done" if res else "working" if t["answered"] else "open"
        rows.append({"id": tid, "thread": tid, "ask": str(m.get("text") or "")[:120], "from": t["from"],
                     "to": t["to"], "state": state, "waiting_on": "" if res else (waiting[0] if waiting else ""),
                     "updated": t["updated"],
                     "result": ({"id": res["id"], "text": res["text"][:200], "files": res["files"]} if res else None)})
    return {"needs_you": needs, "rows": rows}


def stop_all(root: Path, resume: bool = False) -> int:
    """Stop all (or Resume): my own Bots stop here at once (``limits``), and one message
    ``type: stop`` (``resume``) goes into every room I am in, so each other peer reads it
    from the stream and stops its own Bots in that room. Returns the rooms told."""
    if resume:
        limits.resume(root)
    else:
        limits.stop(root, "owner")
    told = 0
    for code, g in rooms(root).items():
        me = g["host_alias"] if g["host"] else g["friend"]
        try:
            _post_as_owner(root, g, encode(code, me, "person", "Resumed all Bots." if resume else "Stopped all Bots.",
                                           type_="resume" if resume else "stop"))
            _list_cache.pop(g["doc"], None)
            told += 1
        except (kf.KfError, RoomError):
            continue  # this room is not told; the local stop holds either way
    return told


# --------------------------------------------------------------------------- writing


_posted: dict[str, list[float]] = {}


def send(root: Path, code: object, text: object, *, bot: str | None = None, thread: str | None = None,
         result: bool = False, files: list[dict] | None = None, data_dir: Path | None = None) -> dict:
    """Post one message: a person's (``bot`` None) or my Bot's. Checks stop, budget,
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
    if thread is not None and not str(thread).startswith(transport.id_prefix(g)):
        raise RoomError("bad_thread", "thread is the id of the message you answer")
    from . import rstore
    sync(root, g["code"])
    d = rstore.derived(root, g["code"])
    if thread:
        # a thread is named by its first message; answering a later one keeps that topic
        seq = d.ids.get(thread)
        if not seq:
            # an id this room never had would start a fresh round count: refuse it
            raise RoomError("no_such_thread", "thread is the id of a message in this room; read the room first")
        first = ledger.read(root, rstore.log_file(g["code"]), since_seq=seq - 1)[0]["data"]
        thread = first.get("parent") or first["id"]
    if bot is not None and d.stopped_by:
        raise RoomError("stopped", f"{d.stopped_by} stopped every Bot in this room; end this turn")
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
        cid = _post_as_owner(root, g, body) if bot is None else transport.of(g).post(g, body)
    except kf.KfError as exc:
        raise RoomError(exc.code, exc.detail) from exc
    _posted[g["code"]] = recent + [now]
    _list_cache.pop(g["doc"], None)
    return {"status": "accepted", "id": cid, "thread": thread}


def upload(root: Path, code: object, paths: list[Path]) -> list[dict]:
    g = get(root, code)
    try:
        return [transport.of(g).put(g, p) for p in paths]
    except kf.KfError as exc:
        raise RoomError(exc.code, exc.detail) from exc


def for_bot(root: Path, code: object, bot: str) -> str:
    """What a Bot reads each time it is woken for this room: its owner's floor rules first,
    then the room rules the room's maker wrote (which can only add limits)."""
    g = get(root, code)
    try:
        rules = read_doc(g)["rules"]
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
        if m["parent"] or m["system"] or me_bot not in (m.get("mentions") or []):
            continue
        done = any(r["parent"] == m["id"] and r["by"] == me_bot and r["result"] for r in msgs)
        if not done:
            out.append({"message_id": m["id"], "from": m["by"], "text": m["text"][:300]})
    return out
