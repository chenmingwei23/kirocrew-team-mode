"""Files on a result: a Bot hands back 1-5 files, the message carries only pointers.

The Bot names local files in ``team_send(files=[...])``. Its own MCP server, on its own
owner's machine, uploads each one with the existing ``ks put`` into the room's folder in
that owner's Kiro Space (``/Team Mode groups/<title>-<room> files``), and the message
holds one pointer per file: ``{artifact_id, name, size, content_type}``. No bytes, no
link and no signed URL go into the ledger or across owners.

Who may open a file is Kiro Space's own ACL: an upload is PRIVATE to the uploader, so
in a room shared with another owner the other side sees the pointer and can open the
file only if its owner shares it in Kiro Space. The app grants nothing.

Every pointer is checked (:func:`check_pointers`) where a message is admitted
(``send.post``) and again where another owner's row is copied in (``crossowner``).
"""

from __future__ import annotations

import json
import re
from pathlib import Path

from . import pipe_kirospace

MAX_FILES = 5
#: per file; bigger work belongs in a repo or a folder the owner shares by hand
MAX_FILE_BYTES = 10 * 1024 * 1024
KEYS = ("artifact_id", "name", "size", "content_type")
ART_RE = re.compile(r"^art_[0-9a-f]{32}$")
NAME_RE = re.compile(r"^[^/\\\x00-\x1f\x7f]{1,120}$")
TYPE_RE = re.compile(r"^[a-z0-9][a-z0-9.+-]{0,48}/[a-z0-9][a-z0-9.+-]{0,48}$")
# shortcut: a name-based guard against handing out obvious secrets, not the boundary (the
# upload stays private in the owner's own Kiro Space); upgrade to a content scan if Bots
# start sharing room folders.
_SECRET_DIRS = {".aws", ".ssh", ".gnupg", ".kube", ".docker", ".vault", ".password-store"}
_SECRET_NAME = re.compile(r"(^\.|credential|secret|id_rsa|id_ed25519|\.pem$|\.key$|\.p12$|\.pfx$|^\.?env$)", re.I)


class FileError(ValueError):
    def __init__(self, code: str, **extra):
        super().__init__(code)
        self.code = code
        self.extra = extra


def check_paths(paths: object) -> list[Path]:
    """1-5 absolute paths to existing regular files, each at most MAX_FILE_BYTES."""
    if not isinstance(paths, list) or not paths or not all(isinstance(p, str) for p in paths):
        raise FileError("bad_files")
    if len(paths) > MAX_FILES:
        raise FileError("too_many_files", limit=MAX_FILES)
    out: list[Path] = []
    for raw in dict.fromkeys(paths):
        p = Path(raw)
        if not p.is_absolute():
            raise FileError("file_path_not_absolute", path=raw)
        try:
            real = p.resolve(strict=True)
        except (OSError, RuntimeError):
            raise FileError("file_not_found", path=raw) from None
        if not real.is_file():
            raise FileError("not_a_file", path=raw)
        if any(part in _SECRET_DIRS for part in real.parts) or _SECRET_NAME.search(real.name) \
                or _SECRET_NAME.search(p.name):
            raise FileError("file_looks_secret", path=raw)
        size = real.stat().st_size
        if size > MAX_FILE_BYTES:
            raise FileError("file_too_large", path=raw, limit=MAX_FILE_BYTES)
        out.append(real)
    return out


def _pointer_ok(p: object) -> bool:
    return (isinstance(p, dict) and set(p) == set(KEYS)
            and isinstance(p["artifact_id"], str) and bool(ART_RE.match(p["artifact_id"]))
            and isinstance(p["name"], str) and bool(NAME_RE.match(p["name"])) and p["name"].strip() == p["name"]
            and isinstance(p["size"], int) and not isinstance(p["size"], bool) and 0 <= p["size"] <= MAX_FILE_BYTES
            and isinstance(p["content_type"], str) and bool(TYPE_RE.match(p["content_type"])))


def check_pointers(ptrs: object) -> list[dict]:
    """The pointers a message may carry: a list of 0-5 well-formed, distinct pointers."""
    if ptrs is None:
        return []
    if not isinstance(ptrs, list):
        raise FileError("bad_file_pointer")
    if len(ptrs) > MAX_FILES:
        raise FileError("too_many_files", limit=MAX_FILES)
    if not all(_pointer_ok(p) for p in ptrs):
        raise FileError("bad_file_pointer")
    if len({p["artifact_id"] for p in ptrs}) != len(ptrs):
        raise FileError("bad_file_pointer")
    return [{k: p[k] for k in KEYS} for p in ptrs]


def clean_pointers(ptrs: object) -> list[dict]:
    """Another owner's copy: keep only well-formed pointers, at most MAX_FILES. Never raises."""
    if not isinstance(ptrs, list):
        return []
    seen, out = set(), []
    for p in ptrs:
        if _pointer_ok(p) and p["artifact_id"] not in seen and len(out) < MAX_FILES:
            seen.add(p["artifact_id"])
            out.append({k: p[k] for k in KEYS})
    return out


def folder(room_id: str, title: str) -> str:
    safe = "".join(c if c.isalnum() or c in "-_" else "-" for c in title or "")[:40].strip("-") or "room"
    return f"{pipe_kirospace.FOLDER}/{safe}-{room_id} files"


def upload(room_id: str, title: str, paths: list[Path]) -> list[dict]:
    """``ks put`` each file into the room's folder; returns one pointer per file."""
    if pipe_kirospace.find_ks() is None:
        raise FileError("ks_missing", advice="the Kiro Space app's ks command is not installed; send text only")
    where = folder(room_id, title)
    mk = pipe_kirospace._ks(["mkdir", "-p", where], timeout=30)
    if mk.returncode != 0:
        raise FileError("upload_failed", detail=mk.stderr.strip()[:200])
    out = []
    for p in paths:
        r = pipe_kirospace._ks(["put", str(p), "--folder", where, "--json"], timeout=180)
        try:
            art = json.loads(r.stdout.strip().splitlines()[-1]) if r.returncode == 0 else {}
        except (ValueError, IndexError):
            art = {}
        ptr = {"artifact_id": art.get("artifactId"), "name": p.name, "size": art.get("sizeBytes"),
               "content_type": str(art.get("contentType") or "application/octet-stream").split(";")[0].strip().lower()}
        if not _pointer_ok(ptr):
            raise FileError("upload_failed", path=str(p), detail=(r.stderr or r.stdout).strip()[:200],
                            uploaded=[o["artifact_id"] for o in out])
        out.append(ptr)
    return out


def web_base() -> str:
    """This owner's Kiro Space web address from ``ks config`` (``web=``), or "" when unknown."""
    try:
        cfg = pipe_kirospace._ks(["config"], timeout=20).stdout
    except Exception:  # noqa: BLE001 - a link is a convenience
        return ""
    web = next((l.split("=", 1)[1].strip() for l in cfg.splitlines() if l.startswith("web=")), "")
    return web if web.startswith("https://") else ""


def link(web: str, artifact_id: str) -> str:
    """The viewer's own Kiro Space link to a pointer (built by the viewer, never sent)."""
    return f"{web.rstrip('/')}/artifact/{artifact_id}" if web and ART_RE.match(artifact_id) else ""
