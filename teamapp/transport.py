"""Where a remote room lives: the one interface ``croom`` calls, and its Kiro Files form.

A room's record (``crooms.jsonl``) names its transport: ``kiro-files`` (one shared folder
with one document, a message = a top-level comment) or ``slack`` (one Slack channel, a
message = a top-level post; ``transport_slack.py``). Both carry the same message body: the
JSON of ``croom.encode``, with ``thread`` as a field. Everything derived (threads, board,
rounds, stop) is each peer's own, from its local log (``rstore``), whatever the transport.

A transport answers in Kiro Files' comment shape so the rest stays one code path:
``{"commentId", "author": {"displayName"}, "createdAt": ISO, "body"}``. Errors raise
``kf.KfError`` (code, detail).

Methods: ``whoami() -> alias``; ``create(code, title, me, friend, rules) -> place``;
``find(code, me, root) -> place | None`` (a place is ``{doc, folder, folder_id?, title,
host_alias, friend}``); ``read_rules(g)`` / ``write_rules(g, text)``; ``list(g) -> [comment]``;
``post(g, body) -> id``; ``put(g, path) -> file pointer``; ``shared_with(g) -> [alias] | None``
(None: the transport has no share step); ``share_command(g) -> str``; ``web_url(g) -> str``;
``streams(root, data_dir)`` -> an object with ``async run(stop)`` that keeps the logs fresh,
or None.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from . import kf

KIRO_FILES = "kiro-files"
SLACK = "slack"
NAMES = (KIRO_FILES, SLACK)
#: What a message id looks like on each transport: a Kiro Files comment id, a Slack ``ts``.
#: A ``thread`` field must be an id of the room's own transport.
ID_PREFIX = {KIRO_FILES: "cmt_", SLACK: "slk_"}
ROOT_FOLDER = "/Team Mode rooms"
DOC_NAME = "room.md"
_CODE = re.compile(r"\b([2-9A-HJKMNP-Z]{3}-[2-9A-HJKMNP-Z]{3})\b")


class KiroFiles:
    name = KIRO_FILES

    def whoami(self) -> str:
        return kf.whoami()

    def create(self, code: str, title: str, me: str, friend: str, doc_text: str) -> dict:
        safe = re.sub(r"[/\\\x00-\x1f]", "-", title)
        folder = f"{ROOT_FOLDER}/{code} {safe}"
        kf.mkdir(folder)
        doc = kf.write_new(f"{folder}/{DOC_NAME}", doc_text)
        return {"doc": doc, "folder": folder}

    def find(self, code: str, me: str, same_account: bool = False) -> dict | None:
        places = kf.ls("/.shared")
        if same_account:
            # two test crews signed in as one Kiro Files user: the room is in my own Drive
            places += [{**r, "role": "owner"} for r in kf.ls(ROOT_FOLDER)]
        found = next((r for r in places if r.get("type") == "folder"
                      and _CODE.search(str(r.get("name") or "")) and code in str(r.get("name"))), None)
        if found is None:
            return None
        doc = next((r["id"] for r in kf.ls(found["id"]) if r.get("name") == DOC_NAME), None)
        if doc is None:
            return None
        return {"doc": doc, "folder": f"/.shared/{found['name']}", "folder_id": found["id"],
                "title": str(found["name"])[len(code) + 1:] or code, "owner": str(found.get("owner") or ""),
                "role": found.get("role"), "text": kf.cat(doc)}

    def read_text(self, g: dict) -> str:
        return kf.cat(g["doc"])

    def write_text(self, g: dict, text: str) -> None:
        kf.ok(["tee", g["doc"]], stdin=text)

    def list(self, g: dict) -> list[dict]:
        return kf.comments(g["doc"])

    def post(self, g: dict, body: str) -> str:
        return kf.comment(g["doc"], body)

    def put(self, g: dict, path: Path) -> dict:
        return kf.put(path, g.get("folder_id") or g["folder"])

    def shared_with(self, g: dict) -> list[str] | None:
        return kf.shared_with(g["folder"]) if kf.available() else []

    def share_command(self, g: dict) -> str:
        return f'kiro-files share "{g["folder"]}" {g["friend"]} --role editor'

    def web_url(self, g: dict) -> str:
        return f"https://app.kiro.dev/files/artifact/{g['doc']}"

    def streams(self, root: Path, data_dir: Path) -> Any:
        from . import kfstream
        return kfstream.Streams(root, data_dir) if kf.available() else None


_ONE: dict[str, Any] = {}


def get(name: str | None) -> Any:
    """The transport called *name* (``kiro-files`` when the record predates the field)."""
    name = name or KIRO_FILES
    if name not in _ONE:
        if name == KIRO_FILES:
            _ONE[name] = KiroFiles()
        elif name == SLACK:
            from . import transport_slack  # the Slack worker's module
            _ONE[name] = transport_slack.Slack()
        else:
            raise kf.KfError("bad_transport", name)
    return _ONE[name]


def of(g: dict) -> Any:
    return get(g.get("transport"))


def id_prefix(g: dict) -> str:
    """The message id prefix of room *g*'s transport."""
    return ID_PREFIX.get(g.get("transport") or KIRO_FILES, ID_PREFIX[KIRO_FILES])


def prefix_of(mid: object) -> str:
    """The transport prefix *mid* carries, or "" when it is no message id we know."""
    return next((p for p in ID_PREFIX.values() if str(mid or "").startswith(p)), "")
