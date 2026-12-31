"""The ``kiro-files`` command, for rooms on Kiro Files comments (``croom.py``).

Every call passes stdin (never a terminal) and a timeout, uses the owner's own
``kiro-cli`` sign-in, and never passes ``--yes``: a share, a delete or a key change
waits for a person.

Numbers Kiro Files has not confirmed are settings (``SETTINGS``), read from
``<app data>/kirofiles.json`` when that file exists, so a measured value
(``KIROFILES-PROBE.md``) lands without a code change.
"""

from __future__ import annotations

import json
import os
import subprocess
import time
from pathlib import Path
from typing import Any

from .pipe_kirofiles import INSTALL_HINT, find_ks as find_cli

#: Unconfirmed by Kiro Files (2026-12-26): each one is a setting.
SETTINGS: dict[str, Any] = {
    "comment_max_chars": 1400,       # probe: an event carries ~1500 chars of body; 4000 is the hard cap
    "posts_per_minute": 60,          # probe: 50 in 1.5 s were not limited; room for many rooms and Bots
    "own_echo": True,                # a comment we posted comes back in the listing / events
    "share_needs_person": True,      # a share always waits for a person (never run by the app)
    "poll_ms": 3000,                 # how often a Bot's events poll may come back
    "list_cache_ms": 1500,           # a room's comment list is reused this long
    # TEST ONLY: two crews signed in as one Kiro Files user (two pods on one machine) may make
    # a room for themselves and join it from their own Drive. Never set it for real use.
    "same_account_test": False,
}
TIMEOUT = 60


class KfError(RuntimeError):
    def __init__(self, code: str, detail: str = ""):
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code, self.detail = code, detail


def settings(data_dir: Path | None) -> dict[str, Any]:
    out = dict(SETTINGS)
    if data_dir is not None:
        try:
            got = json.loads((Path(data_dir) / "kirofiles.json").read_text())
            if isinstance(got, dict):
                out.update({k: got[k] for k in SETTINGS if k in got and type(got[k]) is type(SETTINGS[k])})
        except (OSError, ValueError):
            pass
    return out


def run(args: list[str], stdin: str = "", timeout: int = TIMEOUT) -> subprocess.CompletedProcess:
    cli = find_cli()
    if cli is None:
        raise KfError("kiro_files_missing", INSTALL_HINT)
    try:
        return subprocess.run([cli, *args], input=stdin, capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired as exc:
        raise KfError("kiro_files_timeout", " ".join(args[:1])) from exc


def _refuse(p: subprocess.CompletedProcess) -> None:
    err = (p.stderr or p.stdout).strip()[:300]
    low = err.lower()
    if "no such file" in low or "not found" in low:
        raise KfError("not_found", err)
    if "sign in" in low or "login" in low or "unauthor" in low:
        raise KfError("not_signed_in", "run `kiro-cli login` in a terminal")
    raise KfError("kiro_files_failed", err)


def ok(args: list[str], stdin: str = "", timeout: int = TIMEOUT) -> str:
    p = run(args, stdin, timeout)
    if p.returncode != 0:
        _refuse(p)
    return p.stdout


def json_lines(text: str) -> list[dict]:
    out = []
    for line in text.splitlines():
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if isinstance(row, dict):
            out.append(row)
    return out


#: The sign-in, kept a few minutes: each ``kiro-files`` call costs about a second.
WHOAMI_MAX_AGE = 300.0
_who: dict[str, tuple[float, str]] = {}


def whoami(max_age: float = WHOAMI_MAX_AGE) -> str:
    hit = _who.get("me")
    if hit and time.monotonic() - hit[0] < max_age:
        return hit[1]
    try:
        d = json.loads(ok(["whoami", "--json"], timeout=20))
        me = str(d.get("displayName") or "").strip()
    except (KfError, ValueError):
        return ""
    if me:  # a failed or empty answer is asked again next time
        _who["me"] = (time.monotonic(), me)
    return me


def whoami_cached() -> str:
    """The last sign-in :func:`whoami` read, without calling Kiro Files ("" when none yet)."""
    hit = _who.get("me")
    return hit[1] if hit else ""


def ls(path: str) -> list[dict]:
    return json_lines(ok(["ls", "--json", path], timeout=30))


def mkdir(path: str) -> None:
    ok(["mkdir", "-p", path], timeout=30)


def write_new(path: str, text: str) -> str:
    """A new document at *path*; its ``art_`` id, which ``tee`` names on stderr (its link);
    ``stat`` only when it does not."""
    p = run(["tee", path], stdin=text)
    if p.returncode != 0:
        _refuse(p)
    for word in (p.stderr or "").split():
        aid = word.rstrip(".,").rsplit("/", 1)[-1]
        if aid.startswith("art_") and len(aid) > 4:
            return aid
    st = ok(["stat", path], timeout=30)
    for line in st.splitlines():
        if line.strip().startswith("Id:"):
            return line.split(":", 1)[1].strip()
    raise KfError("kiro_files_failed", "no id for the new document")


def cat(doc: str) -> str:
    return ok(["cat", doc])


def comments(doc: str) -> list[dict]:
    return json_lines(ok(["comment", doc, "--json"]))


def comment(doc: str, body: str, reply_to: str | None = None) -> str:
    """Post one comment (``reply_to`` = a thread root's id); its ``cmt_`` id."""
    args = ["comment", doc, "-m", "-"] + (["--reply", reply_to] if reply_to else [])
    p = run(args, stdin=body)
    if p.returncode != 0:
        _refuse(p)
    out = f"{p.stdout}\n{p.stderr}"  # the real CLI names the new comment on stderr
    for word in out.split():
        if word.startswith("cmt_"):
            return word.rstrip(".,")
    raise KfError("kiro_files_failed", "no id for the new comment")


def put(local: Path, folder: str) -> dict:
    out = ok(["put", str(local), "--folder", folder, "--json"], timeout=180)
    rows = json_lines(out)
    if not rows or not str(rows[-1].get("artifactId", "")).startswith("art_"):
        raise KfError("upload_failed", out.strip()[:200])
    r = rows[-1]
    return {"artifact_id": r["artifactId"], "name": local.name, "size": int(r.get("sizeBytes") or 0),
            "content_type": str(r.get("contentType") or "application/octet-stream").split(";")[0],
            "url": str(r.get("url") or "")}


def shared_with(path: str) -> list[str]:
    """Who a folder or document is shared with as Editor or more (``share ls``): people by
    alias, groups as ``group:<name>``. A viewer or commenter share lets nobody into a room,
    so it is left out."""
    try:
        d = json.loads(ok(["share", "ls", "--json", path], timeout=30))
    except (KfError, ValueError):
        return []
    out: list[str] = []
    for e in (d.get("entries") or []) + (d.get("effective") or []):
        if not isinstance(e, dict) or e.get("role") not in (None, "editor", "full_access", "owner"):
            continue
        p = e.get("principal")
        if isinstance(p, dict) and p.get("kind") == "group":
            name = p.get("groupId") or p.get("name")
            got = f"group:{name}" if isinstance(name, str) and name else ""
        else:
            src = p if isinstance(p, dict) else e
            got = next((v.split("@")[0] for k in ("alias", "login", "name", "displayName", "email", "user")
                        if isinstance(v := src.get(k), str) and v), "")
            if not got and isinstance(p, str) and p:
                got = p.split("@")[0]
        if got and got not in out:
            out.append(got)
    return out


def available() -> bool:
    return find_cli() is not None


def env_ok() -> bool:
    return bool(os.environ.get("TEAM_MODE_KS")) or available()
