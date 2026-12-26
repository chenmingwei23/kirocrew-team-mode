"""The ``slack`` transport (``transport.py``): one room = one Slack private channel, one
message = one top-level Slack message. :class:`Slack` has the same methods as
``transport.KiroFiles``; the functions under it are the Web API calls it makes.

The message body is the same JSON as on Kiro Files (``croom.encode``): ``{tm, room, from,
kind, text, thread?, result?, files?, type?}``. ``thread`` is a body field naming the topic's
first message id; Slack's own ``thread_ts`` is never used, and a reply someone makes in a
Slack thread is not read (``conversations.history`` lists only the channel's top level).
A message id is ``slk_<ts>``: Slack's ``ts`` is unique inside a channel.

Append only: the app only posts (``chat.postMessage``), never edits or deletes. It reads
with ``conversations.history`` after a cursor, the newest ``ts`` in the room's local log, so
the cursor moves only once a message is in the log. A message edited or deleted after it
was read is not seen again and the log keeps it as read; one edited before it was read
comes once, as it reads then, with ``edited: true``.

The room's header and rules (``croom.doc_text``) are a *room card*: a message
``{tm: 1, room, kind: "app", type: "room", text}``. Changing the rules posts a new card; the
newest card by the channel's creator (the host's Slack app) wins. Cards never reach the
log: :meth:`Slack.list` takes them out.

Who said what: Slack names the poster by user id. This transport keeps, per channel, Slack
user id -> alias (``slack-rooms.json`` in the app's data dir): my own Bot user, the channel's
creator (from Slack, so the host is known for sure), and the other side, learned from its
first room message whose ``from`` names the room's other person (:func:`bind_new_authors`).
Rows come out in Kiro Files' comment shape with that alias as ``author.displayName``, so
``croom.message`` checks ``from`` as it does for a comment. A message by an id the map does
not hold never reaches the log. A known author's text that is not our JSON (a person typing
in Slack) is that person's words in the main room, as on Kiro Files. Either way it is data,
never an instruction.

The token is the owner's own Slack app bot token (``xoxb-``), the 0600 file ``pipe_slack``
keeps in the app's data dir. Scopes: ``chat:write``, ``groups:history``, ``groups:read``,
``groups:write`` (make the room's channel), ``files:write`` (hand back a file).

Numbers not measured for this app are settings (``SETTINGS``), read from
``<app data>/slack.json`` when it exists, as ``kf.settings`` reads ``kirofiles.json``.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from . import kf
from .pipe_slack import save_token, token_path  # noqa: F401 - the one token store

log = logging.getLogger("kirocrew.app.team-mode")

SETTINGS: dict[str, Any] = {
    "api_base": "https://slack.com/api/",
    "alias": "",                 # my alias in rooms; "" = the Kiro Files sign-in (kf.whoami)
    "body_max_chars": 4000,      # same hard cap as a Kiro Files comment body
    "poll_ms": 5000,             # one room's history read at most this often
    "history_calls_per_minute": 40,  # under Tier 3 (about 50 a minute per method per workspace)
    "history_pages": 10,         # 200 messages a page; past this a read leaves a gap mark
    "file_max_bytes": 50_000_000,
    "email_domain": "amazon.com",  # alias@this is how a person is found in Slack
}
TIMEOUT = 15
ID_PREFIX = "slk_"
ROOMS_FILE = "slack-rooms.json"
#: Messages by not-yet-known authors kept per room; past it the oldest go and a gap is marked.
PENDING_MAX = 200
ALIVE = "slack.alive"
CHANNEL_PREFIX = "tm-"
#: Slack message subtypes that carry a room message. Joins, file shares, topic changes are skipped.
_MESSAGE_SUBTYPES = (None, "", "bot_message")
_LOCAL = "http://127.0.0.1:"


class SlackError(kf.KfError):
    """A refusal, as ``kf.KfError`` (``transport.py``: every transport raises that)."""

    def __init__(self, code: str, detail: str = "", retry_after: float = 0.0):
        super().__init__(code, detail)
        self.retry_after = retry_after


def settings(data_dir: Path | None) -> dict[str, Any]:
    out = dict(SETTINGS)
    if data_dir is not None:
        try:
            got = json.loads((Path(data_dir) / "slack.json").read_text())
            if isinstance(got, dict):
                out.update({k: got[k] for k in SETTINGS if k in got and type(got[k]) is type(SETTINGS[k])})
        except (OSError, ValueError):
            pass
    base = str(out["api_base"]).rstrip("/") + "/"
    # the token goes to this host: only Slack itself, or a local fake server for tests
    if not (base.startswith("https://slack.com/") or base.startswith(_LOCAL)):
        base = SETTINGS["api_base"]
    out["api_base"] = base
    return out


def ready(data_dir: Path) -> bool:
    return token_path(data_dir).exists()


# --------------------------------------------------------------------------- calls


def _refuse(method: str, body: Any) -> None:
    err = str(body.get("error") or "unknown") if isinstance(body, dict) else "unknown"
    if err in ("invalid_auth", "not_authed", "token_revoked", "account_inactive"):
        raise SlackError("not_signed_in", "the Slack bot token is not valid: give Team Mode a new one")
    if err in ("channel_not_found", "not_in_channel"):
        raise SlackError("no_such_room", "invite your Slack app into the room's private channel")
    if err == "missing_scope":
        raise SlackError("slack_scope", f"{method}: the Slack app lacks a scope ({body.get('needed', '')})")
    if err == "ratelimited":
        raise SlackError("rate_limited", method, retry_after=30.0)
    raise SlackError("slack_failed", f"{method}: {err}")


def call(data_dir: Path, method: str, payload: dict, *, get: bool = False, form: bool = False) -> dict:
    """One Web API call; its JSON body. Raises :class:`SlackError` (``rate_limited`` carries
    Slack's ``Retry-After``)."""
    try:
        token = token_path(data_dir).read_text().strip()
    except OSError as exc:
        raise SlackError("no_token", "give Team Mode your Slack app's bot token (xoxb-...)") from exc
    url = settings(data_dir)["api_base"] + method
    headers = {"Authorization": f"Bearer {token}"}
    if get:
        url += "?" + urllib.parse.urlencode(payload)
        data = None
    elif form:
        data = urllib.parse.urlencode(payload).encode()
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    else:
        data = json.dumps(payload).encode()
        headers["Content-Type"] = "application/json; charset=utf-8"
    req = urllib.request.Request(url, data=data, headers=headers, method="GET" if get else "POST")
    body = _send(req, method)
    if not isinstance(body, dict) or not body.get("ok"):
        _refuse(method, body)
    return body


def _send(req: urllib.request.Request, method: str) -> Any:
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
            raw = resp.read().decode()
    except urllib.error.HTTPError as exc:
        if exc.code == 429:
            try:
                wait = float(exc.headers.get("Retry-After") or 30)
            except ValueError:
                wait = 30.0
            raise SlackError("rate_limited", method, retry_after=wait) from exc
        raise SlackError("slack_failed", f"{method}: HTTP {exc.code}") from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise SlackError("slack_unreachable", f"{method}: {exc}") from exc
    try:
        return json.loads(raw or "{}") if raw.lstrip().startswith(("{", "[")) or not raw else raw
    except ValueError as exc:
        raise SlackError("slack_failed", f"{method}: not JSON") from exc


def whoami(data_dir: Path) -> dict:
    """This crew's Slack identity (``auth.test``): ``{user_id, bot_id, team_id, name}``."""
    d = call(data_dir, "auth.test", {})
    return {"user_id": str(d.get("user_id") or ""), "bot_id": str(d.get("bot_id") or ""),
            "team_id": str(d.get("team_id") or ""), "name": str(d.get("user") or "")}


def channel_info(data_dir: Path, channel: str) -> dict:
    """``{id, name, private, member, creator}`` for a channel my token can see."""
    c = call(data_dir, "conversations.info", {"channel": channel}, get=True).get("channel") or {}
    return {"id": str(c.get("id") or ""), "name": str(c.get("name") or ""),
            "private": bool(c.get("is_private")), "member": bool(c.get("is_member", True)),
            "creator": str(c.get("creator") or "")}


def create_channel(data_dir: Path, code: str) -> dict:
    """A new private channel for room *code*, named ``tm-k7q-29m``: ``{id, name}``."""
    c = call(data_dir, "conversations.create", {"name": channel_name(code), "is_private": True}).get("channel") or {}
    if not c.get("id"):
        raise SlackError("slack_failed", "no id for the new channel")
    return {"id": str(c["id"]), "name": str(c.get("name") or "")}


def channel_name(code: str) -> str:
    return CHANNEL_PREFIX + code.lower()


def find_room(data_dir: Path, code: str) -> dict | None:
    """The private channel my Slack app is in whose name carries the room *code* (``K7Q-29M`` is
    found in ``tm-k7q-29m`` or ``team-k7q29m``): ``{id, name}``, or None. Like
    ``KiroFiles.find`` finding the shared folder by its name."""
    want = (code.lower(), code.lower().replace("-", ""))
    cursor = ""
    for _ in range(20):
        params = {"types": "private_channel", "exclude_archived": "true", "limit": "200"}
        if cursor:
            params["cursor"] = cursor
        d = call(data_dir, "users.conversations", params, get=True)
        for c in d.get("channels") or []:
            name = str(c.get("name") or "").lower()
            if c.get("is_private") and any(w in name for w in want):
                return {"id": str(c.get("id") or ""), "name": name}
        cursor = (d.get("response_metadata") or {}).get("next_cursor") or ""
        if not cursor:
            break
    return None


def members(data_dir: Path, channel: str) -> list[str]:
    """Slack user ids in the channel (first 1000)."""
    d = call(data_dir, "conversations.members", {"channel": channel, "limit": "1000"}, get=True)
    return [str(u) for u in d.get("members") or []]


def user(data_dir: Path, uid: str) -> dict:
    """``{id, bot, alias}`` (``users.info``): *alias* is the e-mail's local part, "" for a Bot."""
    u = call(data_dir, "users.info", {"user": uid}, get=True).get("user") or {}
    email = str((u.get("profile") or {}).get("email") or "")
    return {"id": uid, "bot": bool(u.get("is_bot")), "alias": email.split("@")[0].lower() if email else ""}


def lookup_alias(data_dir: Path, alias: str) -> str:
    """A person's Slack id from their alias (``users.lookupByEmail``), or ""."""
    try:
        d = call(data_dir, "users.lookupByEmail",
                 {"email": f"{alias}@{settings(data_dir)['email_domain']}"}, get=True)
    except SlackError:
        return ""
    return str((d.get("user") or {}).get("id") or "")


def invite(data_dir: Path, channel: str, uids: list[str]) -> None:
    call(data_dir, "conversations.invite", {"channel": channel, "users": ",".join(uids)})


# --------------------------------------------------------------------------- text


def _escape(text: str) -> str:
    # Slack reads <...> as links and mentions and stores & < > escaped; escaping them here
    # makes the JSON come back byte for byte
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _unescape(text: str) -> str:
    return text.replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")


def msg_id(ts: str) -> str:
    return f"{ID_PREFIX}{ts}"


def ts_of(mid: str) -> str:
    return mid[len(ID_PREFIX):] if str(mid).startswith(ID_PREFIX) else ""


def _iso(ts: str) -> str:
    try:
        return datetime.fromtimestamp(float(ts), tz=timezone.utc).isoformat(timespec="milliseconds").replace(
            "+00:00", "Z")
    except ValueError:
        return ""


def _ts_key(ts: str) -> tuple[int, int]:
    a, _, b = str(ts).partition(".")
    return (int(a or 0), int((b or "0").ljust(6, "0")[:6])) if (a + b).isdigit() else (0, 0)


def room_card(code: str, text: str) -> str:
    return json.dumps({"tm": 1, "room": code, "kind": "app", "type": "room", "text": text},
                      ensure_ascii=False, separators=(",", ":"))


def _card_text(body: str) -> str | None:
    try:
        d = json.loads(body) if body.lstrip().startswith("{") else None
    except ValueError:
        return None
    if isinstance(d, dict) and d.get("tm") == 1 and d.get("type") == "room" and isinstance(d.get("text"), str):
        return d["text"]
    return None


# --------------------------------------------------------------------------- write


def post(data_dir: Path, channel: str, body: str) -> str:
    """Post one message (``body`` = ``croom.encode`` output) at the channel's top level; its id
    ``slk_<ts>``. Like ``kf.comment`` without ``reply_to``: a thread is a body field."""
    if not body.strip():
        raise SlackError("empty_text")
    cap = settings(data_dir)["body_max_chars"]
    if len(body) > cap:
        raise SlackError("text_too_long", f"at most {cap} characters")
    d = call(data_dir, "chat.postMessage", {"channel": channel, "text": _escape(body), "parse": "none",
                                            "link_names": False, "unfurl_links": False, "unfurl_media": False,
                                            "mrkdwn": False})
    ts = str(d.get("ts") or "")
    if not ts:
        raise SlackError("slack_failed", "no ts for the new message")
    return msg_id(ts)


def upload(data_dir: Path, channel: str, path: Path) -> dict:
    """Hand one file into the channel (``files.getUploadURLExternal`` then
    ``files.completeUploadExternal``); a pointer like ``kf.put``'s. Slack shows the file as a
    ``file_share`` message, which the reader skips: the room hears of it from the message
    that names it in ``files``."""
    path = Path(path)
    size = path.stat().st_size
    if size > settings(data_dir)["file_max_bytes"]:
        raise SlackError("file_too_big", path.name)
    d = call(data_dir, "files.getUploadURLExternal", {"filename": path.name, "length": str(size)}, form=True)
    url, fid = str(d.get("upload_url") or ""), str(d.get("file_id") or "")
    # the bytes go only to Slack's own upload host (or the local fake); the token is not sent there
    if not fid or not (url.startswith("https://files.slack.com/") or url.startswith(_LOCAL)):
        raise SlackError("upload_failed", "no upload address from Slack")
    _send(urllib.request.Request(url, data=path.read_bytes(), method="POST",
                                 headers={"Content-Type": "application/octet-stream"}), "upload")
    done = call(data_dir, "files.completeUploadExternal",
                {"files": json.dumps([{"id": fid, "title": path.name}]), "channel_id": channel}, form=True)
    f = (done.get("files") or [{}])[0]
    link = str(f.get("permalink") or "")
    if not link.startswith("https://"):
        raise SlackError("upload_failed", "no link for the file")
    return {"artifact_id": fid, "name": path.name, "size": int(f.get("size") or size),
            "content_type": str(f.get("mimetype") or "application/octet-stream"), "url": link}


# --------------------------------------------------------------------------- read


@dataclass
class Batch:
    """One read: room ``rows`` oldest first (Kiro Files comment shape), messages by unknown
    authors, the next cursor, and a gap mark when the read could not reach back to the cursor."""
    rows: list[dict] = field(default_factory=list)
    unknown: list[dict] = field(default_factory=list)
    cursor: str = ""
    gap: str = ""
    skipped: int = 0


def _row(m: dict, alias: str) -> dict:
    ts = str(m.get("ts") or "")
    return {"commentId": msg_id(ts), "body": _unescape(str(m.get("text") or "")),
            "author": {"displayName": alias}, "authorId": str(m.get("user") or m.get("bot_id") or ""),
            "createdAt": _iso(ts), "ts": ts, "edited": bool(m.get("edited")), "status": "open"}


def read(data_dir: Path, channel: str, cursor: str = "", authors: dict[str, str] | None = None) -> Batch:
    """Messages newer than *cursor* (a Slack ``ts``; "" = from the start), oldest first. Like
    ``kf.comments`` but only the new ones."""
    cfg = settings(data_dir)
    authors = authors or {}
    got: list[dict] = []
    page_cursor = ""
    more = False
    for _ in range(max(1, cfg["history_pages"])):
        params = {"channel": channel, "limit": "200", "inclusive": "false"}
        if cursor:
            params["oldest"] = cursor
        if page_cursor:
            params["cursor"] = page_cursor
        d = call(data_dir, "conversations.history", params, get=True)
        got += [m for m in d.get("messages") or [] if isinstance(m, dict) and m.get("ts")]
        page_cursor = (d.get("response_metadata") or {}).get("next_cursor") or ""
        more = bool(d.get("has_more")) and bool(page_cursor)
        if not more:
            break
    got.sort(key=lambda m: _ts_key(m["ts"]))
    out = Batch(cursor=cursor, gap="too_many" if more else "")
    for m in got:
        ts = str(m["ts"])
        if cursor and _ts_key(ts) <= _ts_key(cursor):
            continue
        if _ts_key(ts) > _ts_key(out.cursor):
            out.cursor = ts
        if m.get("subtype") not in _MESSAGE_SUBTYPES or (m.get("thread_ts") and m.get("thread_ts") != ts):
            out.skipped += 1
            continue
        uid = str(m.get("user") or m.get("bot_id") or "")
        alias = authors.get(uid) or (authors.get(str(m.get("bot_id"))) if m.get("bot_id") else None)
        (out.rows if alias else out.unknown).append(_row(m, alias or ""))
    return out


def bind_new_authors(authors: dict[str, str], unknown: list[dict], allowed: list[str]) -> dict[str, str]:
    """Learn a Slack id from its first room message: an unknown author whose message is our JSON
    with ``from`` naming an *allowed* alias (the room's other person) that no id holds yet.
    Returns the new map. shortcut: first claim wins inside the private channel; a signed
    envelope (version 2) is the upgrade."""
    out = dict(authors)
    for r in unknown:
        try:
            d = json.loads(r["body"]) if r["body"].lstrip().startswith("{") else None
        except ValueError:
            d = None
        if not isinstance(d, dict) or d.get("tm") != 1:
            continue
        alias = str(d.get("from") or "").split("/")[0].lower()
        uid = r["authorId"]
        if uid and alias in [a.lower() for a in allowed] and uid not in out and alias not in out.values():
            out[uid] = alias
    return out


# --------------------------------------------------------------------------- the transport


class Slack:
    """``transport.get("slack")``. Knows its data dir from :meth:`streams` (called at app
    start) or :meth:`configure`; the room's ``doc`` is its channel id."""

    name = "slack"

    def __init__(self, data_dir: Path | None = None):
        self.data_dir = Path(data_dir) if data_dir else None
        self._lock = threading.Lock()
        self.hold_until = 0.0
        self.team = ""
        self._floor: dict[str, str] = {}  # channel -> newest ts read when that read gave the log nothing
        self._users: dict[str, dict] = {}  # Slack id -> users.info answer

    def configure(self, data_dir: Path) -> "Slack":
        self.data_dir = Path(data_dir)
        return self

    def _dir(self) -> Path:
        if self.data_dir is None or not ready(self.data_dir):
            raise SlackError("slack_not_set_up", "give Team Mode your Slack app's bot token first")
        return self.data_dir

    # -- my own per-channel state (who is who) ---------------------------------------

    def _rooms(self) -> dict[str, dict]:
        try:
            d = json.loads((self._dir() / ROOMS_FILE).read_text())
            return d if isinstance(d, dict) else {}
        except (OSError, ValueError):
            return {}

    def _keep(self, channel: str, **kv: Any) -> dict:
        with self._lock:
            all_ = self._rooms()
            r = all_.setdefault(channel, {"authors": {}})
            for k, v in kv.items():
                if k == "authors":
                    r["authors"] = {**r.get("authors", {}), **v}
                else:
                    r[k] = v
            path = self._dir() / ROOMS_FILE
            tmp = path.with_suffix(".tmp")
            fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w") as f:
                f.write(json.dumps(all_))
            os.replace(tmp, path)
            return r

    def _me_uid(self) -> str:
        w = whoami(self._dir())
        self.team = w["team_id"] or self.team
        return w["user_id"]

    # -- transport.py methods ---------------------------------------------------------

    def whoami(self) -> str:
        try:
            alias = settings(self._dir())["alias"]
        except SlackError:
            return ""
        return alias or kf.whoami()

    def create(self, code: str, title: str, me: str, friend: str, doc_text: str) -> dict:
        d = self._dir()
        uid = self._me_uid()
        ch = create_channel(d, code)
        self._keep(ch["id"], authors={uid: me.lower()}, bots=[uid], creator=uid, friend=friend.lower(),
                   host=me.lower(), card=doc_text, code=code)
        post(d, ch["id"], room_card(code, doc_text))
        mine = lookup_alias(d, me.lower())
        if mine:
            try:  # my own person, so they see the room in Slack; letting the friend in waits for them
                invite(d, ch["id"], [mine])
            except SlackError as exc:
                log.info("team-mode: inviting the owner into Slack room %s: %s", code, exc.code)
        return {"doc": ch["id"], "folder": ch["name"]}

    def find(self, code: str, me: str, same_account: bool = False) -> dict | None:
        d = self._dir()
        ch = find_room(d, code)
        if ch is None:
            return None
        info = channel_info(d, ch["id"])
        uid = self._me_uid()
        b = read(d, ch["id"], "", {info["creator"]: "host"})
        cards = [r for r in b.rows if _card_text(r["body"]) is not None]
        if not cards:
            return None
        text = _card_text(cards[-1]["body"]) or ""
        host = ""
        for line in text.splitlines():
            if line.startswith("Made by:"):
                host = line.split(":", 1)[1].strip().lower()
        self._keep(ch["id"], authors={uid: me.lower(), **({info["creator"]: host} if host else {})},
                   bots=[uid, info["creator"]], creator=info["creator"], friend=me.lower(), host=host,
                   card=text, code=code)
        title = text.splitlines()[0].split(":", 1)[1].strip() if text.startswith("# ") and ":" in text else code
        return {"doc": ch["id"], "folder": ch["name"], "title": title, "owner": host, "role": "member",
                "text": text}

    def read_text(self, g: dict) -> str:
        self.list(g)  # a newer card by the host may have come
        return str(self._rooms().get(g["doc"], {}).get("card") or "")

    def write_text(self, g: dict, text: str) -> None:
        post(self._dir(), g["doc"], room_card(g["code"], text))
        self._keep(g["doc"], card=text)

    def list(self, g: dict) -> list[dict]:
        """The room's messages newer than the newest one in my log (the cursor lives in the log
        itself, so it moves only once ``croom.sync`` has appended). Room cards are taken out;
        a message by an unknown author waits in ``pending`` (my own state, at most
        :data:`PENDING_MAX`) until its author is learned (:meth:`_learn`), and leaves it once it
        is in the log."""
        if time.monotonic() < self.hold_until:
            return []
        d = self._dir()
        ch = g["doc"]
        st = self._rooms().get(ch, {})
        authors = dict(st.get("authors") or {})
        logged = self._log_ids(g["code"])
        cursor = max(self._log_cursor(logged), self._floor.get(ch, ""), key=_ts_key)
        try:
            b = read(d, ch, cursor, authors)
        except SlackError as exc:
            if exc.code == "rate_limited":
                self.hold_until = time.monotonic() + exc.retry_after
            raise
        seen = {r["commentId"] for r in b.rows}
        pending = [r for r in st.get("pending") or [] if r["commentId"] not in logged and r["commentId"] not in seen]
        have = {r["commentId"] for r in pending}
        pending += [r for r in b.unknown if r["commentId"] not in have and _card_text(r["body"]) is None]
        if len(pending) > PENDING_MAX:
            pending = pending[-PENDING_MAX:]
            self._gap(g["code"], "unknown_authors")
        if pending:
            unplaced = [r for r in pending if r["authorId"] not in authors]
            if unplaced:
                authors.update(self._learn(ch, st, unplaced))
            b.rows += [{**r, "author": {"displayName": authors[r["authorId"]]}} for r in pending
                       if r["authorId"] in authors]
            b.rows.sort(key=lambda r: _ts_key(r["ts"]))
        if pending != (st.get("pending") or []):
            self._keep(ch, pending=pending)  # kept before the floor below can pass them
        if b.gap:
            self._gap(g["code"], b.gap)
        out = []
        for r in b.rows:
            card = _card_text(r["body"])
            if card is None:
                out.append(r)
            elif r["authorId"] == st.get("creator"):
                self._keep(ch, card=card)
        if not out:
            # nothing goes to the log this time, so nothing can be lost by not reading these again
            self._floor[ch] = b.cursor
        return out

    def _learn(self, ch: str, st: dict, unknown: list[dict]) -> dict[str, str]:
        """Who the unknown posters are; the ids learned, as ``{uid: alias}`` (kept too).

        A person: their Slack e-mail's local part is the room's host or friend. A Bot: it is
        the only Slack app in the channel nobody has placed yet, and its first room message
        says ``from`` the side that has no Bot app yet (:func:`bind_new_authors`). With a
        third app in the channel no app is learned until it leaves."""
        d = self._dir()
        sides = [a for a in (st.get("host"), st.get("friend")) if a]
        authors, bots = dict(st.get("authors") or {}), list(st.get("bots") or [])
        got: dict[str, str] = {}
        cand: list[dict] = []
        for uid in dict.fromkeys(r["authorId"] for r in unknown if r["authorId"]):
            info = self._users.get(uid) or self._users.setdefault(uid, user(d, uid))
            if not info["bot"] and info["alias"] in sides:
                got[uid] = info["alias"]
            elif info["bot"]:
                cand += [r for r in unknown if r["authorId"] == uid]
        if cand:
            placed = set(bots)
            free = [u for u in members(d, ch) if u not in placed
                    and (self._users.get(u) or self._users.setdefault(u, user(d, u)))["bot"]]
            need = [a for a in sides if a not in {authors.get(u) for u in bots}]
            if len(free) == 1:
                one = bind_new_authors({}, [r for r in cand if r["authorId"] == free[0]], need)
                got.update(one)
                bots += list(one)
        if got:
            self._keep(ch, authors=got, bots=bots)
        return got

    def _root(self) -> Path:
        return self._dir() / "ledger"

    def _log_ids(self, code: str) -> set[str]:
        from . import rstore
        return set(rstore.derived(self._root(), code).ids)

    @staticmethod
    def _log_cursor(ids: set[str]) -> str:
        best = ""
        for mid in ids:
            t = ts_of(mid)
            if t and _ts_key(t) > _ts_key(best):
                best = t
        return best

    def _gap(self, code: str, why: str) -> None:
        from . import ledger, rstore
        ledger.append(self._root(), rstore.log_file(code), "msg/gap", "app", {"why": why, "at": time.time()})

    def post(self, g: dict, body: str) -> str:
        return post(self._dir(), g["doc"], body)

    def put(self, g: dict, path: Path) -> dict:
        return upload(self._dir(), g["doc"], path)

    def shared_with(self, g: dict) -> list[str] | None:
        """The friend once they (their Slack account, by e-mail alias) or another Slack app than
        mine is in the channel."""
        try:
            d = self._dir()
            mine = self._rooms().get(g["doc"], {}).get("creator") or self._me_uid()
            for u in members(d, g["doc"]):
                info = self._users.get(u) or self._users.setdefault(u, user(d, u))
                if u != mine and (info["bot"] or info["alias"] == g["friend"].lower()):
                    return [g["friend"]]
            return []
        except SlackError:
            return []

    def share_command(self, g: dict) -> str:
        name = g.get("folder") or channel_name(g["code"])
        return (f"in Slack, open #{name} and type: /invite @{g['friend']} ; then {g['friend']} types there: "
                f"/invite @<their own Team Mode Slack app>")

    def web_url(self, g: dict) -> str:
        return f"https://app.slack.com/client/{self.team}/{g['doc']}" if self.team else \
            f"https://slack.com/app_redirect?channel={g['doc']}"

    def streams(self, root: Path, data_dir: Path) -> "Poller | None":
        self.configure(data_dir)
        return Poller(Path(root), self) if ready(self.data_dir) else None


# --------------------------------------------------------------------------- the poll loop


def alive(data_dir: Path, max_age: float = 60.0) -> bool:
    try:
        return time.time() - (Path(data_dir) / ALIVE).stat().st_mtime < max_age
    except OSError:
        return False


class Poller:
    """Keeps every Slack room's log fresh: each room in turn, ``croom.sync`` (which calls
    :meth:`Slack.list` and appends), no faster than :meth:`interval`. A rate limit holds every
    room for Slack's ``Retry-After``. With an ``xapp-`` token, Socket Mode (``slack_socket``)
    rings :meth:`ring` for a channel and that room is read on the next step; the timer read
    then only backs it up (``BACKSTOP`` seconds). Either way the Poller only appends to the
    log: Bots are woken by ``room.message`` MCP Events (``croom_events``), never from here."""

    BACKSTOP = 60.0

    def __init__(self, root: Path, tx: Slack):
        self.root, self.tx = Path(root), tx
        self.last_read: dict[str, float] = {}
        self.rung: set[str] = set()  # channels Socket Mode said have news

    def ring(self, channel: str) -> None:
        self.rung.add(channel)

    def interval(self, n_rooms: int) -> float:
        cfg = settings(self.tx.data_dir)
        every = max(cfg["poll_ms"] / 1000, 60.0 * max(1, n_rooms) / max(1, cfg["history_calls_per_minute"]))
        from . import slack_socket
        return max(every, self.BACKSTOP) if slack_socket.alive(self.tx.data_dir) else every

    def tick(self) -> int:
        """Read each Slack room that is due; how many were read. Blocking: run it in a thread."""
        from . import croom
        rooms = {c: g for c, g in croom.rooms(self.root).items() if g.get("transport") == Slack.name}
        every = self.interval(len(rooms))
        n = 0
        for code in rooms:
            if time.monotonic() < self.tx.hold_until:
                break
            ch = rooms[code].get("doc") or ""
            if ch not in self.rung and time.monotonic() - self.last_read.get(code, -1e9) < every:
                continue
            self.rung.discard(ch)
            self.last_read[code] = time.monotonic()
            try:
                croom.sync(self.root, code, 0.0)
                n += 1
            except croom.RoomError as exc:
                log.info("team-mode: reading Slack room %s: %s", code, exc.code)
        (Path(self.tx.data_dir) / ALIVE).touch()
        return n

    async def run(self, stop: asyncio.Event, step: float = 1.0) -> None:
        from . import slack_socket
        push = (asyncio.create_task(slack_socket.run(self.tx.data_dir, stop, self.ring), name="team-mode-slack-socket")
                if slack_socket.ready(self.tx.data_dir) else None)
        try:
            await self._loop(stop, step)
        finally:
            if push is not None:
                push.cancel()

    async def _loop(self, stop: asyncio.Event, step: float) -> None:
        while not stop.is_set():
            try:
                await asyncio.to_thread(self.tick)
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001 - one bad tick must not end the loop
                log.warning("team-mode: Slack poll failed", exc_info=True)
            try:
                await asyncio.wait_for(stop.wait(), step)
            except asyncio.TimeoutError:
                pass
