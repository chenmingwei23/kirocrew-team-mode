"""Files on a result: a Bot hands back 1-5 files, the message carries only pointers.

A room on this computer only (a local room, the default) keeps its files on this
computer too: :func:`keep_local` copies each one into the app's own data directory and
the pointer is ``{local_id, name, size, content_type}``. No ``ks``, no Kiro Space. The
page opens it through ``GET /api/apps/team-mode/files/<local_id>`` (owner-only). A local
pointer never leaves this gateway: :func:`clean_pointers` (another owner's copy) and the
hub's wire rows (``crossowner._wire_row``) drop it.

In a room shared with another owner, the Bot names local files in ``team_send(files=[...])``. Its own MCP server, on its own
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
import mimetypes
import re
import secrets
import shutil
from pathlib import Path

from . import pipe_kirospace

MAX_FILES = 5
#: per file; bigger work belongs in a repo or a folder the owner shares by hand
MAX_FILE_BYTES = 10 * 1024 * 1024
KEYS = ("artifact_id", "name", "size", "content_type")
ART_RE = re.compile(r"^art_[0-9a-f]{32}$")
LOCAL_KEYS = ("local_id", "name", "size", "content_type")
LOCAL_RE = re.compile(r"^loc_[0-9a-f]{32}$")
#: where a local room's files are kept, beside the ledger in the app's data directory
LOCAL_DIR = "room-files"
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
    """A well-formed Kiro Space pointer (``artifact_id``)."""
    return _fields_ok(p, KEYS, ART_RE)


def _local_ok(p: object) -> bool:
    """A well-formed pointer to a file kept on this computer (``local_id``)."""
    return _fields_ok(p, LOCAL_KEYS, LOCAL_RE)


def _id_of(p: dict) -> str:
    return p.get("artifact_id") or p.get("local_id")


def is_local(p: object) -> bool:
    return isinstance(p, dict) and "local_id" in p


def _fields_ok(p: object, keys: tuple, id_re: re.Pattern) -> bool:
    return (isinstance(p, dict) and set(p) == set(keys)
            and isinstance(p[keys[0]], str) and bool(id_re.match(p[keys[0]]))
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
    if not all(_pointer_ok(p) or _local_ok(p) for p in ptrs):
        raise FileError("bad_file_pointer")
    if len({_id_of(p) for p in ptrs}) != len(ptrs):
        raise FileError("bad_file_pointer")
    return [{k: p[k] for k in (LOCAL_KEYS if is_local(p) else KEYS)} for p in ptrs]


def without_local(ptrs: object) -> object:
    """``ptrs`` less the pointers to files on this computer: what may go to another owner."""
    return [p for p in ptrs if not is_local(p)] if isinstance(ptrs, list) else ptrs


def clean_pointers(ptrs: object) -> list[dict]:
    """Another owner's copy: keep only well-formed Kiro Space pointers, at most MAX_FILES
    (a ``local_id`` names a file on their computer, never mine). Never raises."""
    if not isinstance(ptrs, list):
        return []
    seen, out = set(), []
    for p in ptrs:
        if _pointer_ok(p) and p["artifact_id"] not in seen and len(out) < MAX_FILES:
            seen.add(p["artifact_id"])
            out.append({k: p[k] for k in KEYS})
    return out


def _local_dir(root: Path) -> Path:
    return Path(root).parent / LOCAL_DIR


def keep_local(root: Path, paths: list[Path]) -> list[dict]:
    """A local room: copy each file into the app's data directory; one pointer per file.
    The copy, not the Bot's own path, is what the page opens, so a file the Bot later
    changes or deletes still opens as it was handed back."""
    where = _local_dir(root)
    where.mkdir(parents=True, exist_ok=True)
    out = []
    for p in paths:
        lid = f"loc_{secrets.token_hex(16)}"
        dest = where / lid
        dest.mkdir(mode=0o700)
        shutil.copyfile(p, dest / p.name)
        ctype = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
        if p.suffix.lower() in (".md", ".markdown"):
            ctype = "text/markdown"
        out.append({"local_id": lid, "name": p.name, "size": (dest / p.name).stat().st_size,
                    "content_type": ctype if TYPE_RE.match(ctype) else "application/octet-stream"})
    return out


def local_file(root: Path, local_id: str) -> Path | None:
    """The kept copy for ``local_id``, or None (unknown id, or not a plain file in place)."""
    if not isinstance(local_id, str) or not LOCAL_RE.match(local_id):
        return None
    d = _local_dir(root) / local_id
    try:
        (f,) = [x for x in d.iterdir()]
    except (OSError, ValueError):
        return None
    return f if f.is_file() and not f.is_symlink() else None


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
