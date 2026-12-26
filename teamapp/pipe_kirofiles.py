"""A Kiro Files JSONL document as the chat room of one cross-owner group (default pipe).

One group = one private Kiro Files document, ``/Team Mode groups/<title>-<G-id>.room.txt``
(app.kiro.dev/files), holding JSONL (one JSON envelope per line). The owner who made the
group owns it and shares it with the other owner as Editor (Kiro Files' own Share: a person
decides who may write). Each line is one signed envelope (``peer.encode_line``). Lines are
only ever appended.

Everything goes through ``kiro-files``, the Builder Toolbox command, so the app holds no
credential of its own: it uses the owner's own ``kiro-cli`` sign-in. (Names below still say
``ks``: the pipe was first written for Kiro Space's ``ks``, whose commands kiro-files keeps.)

* write: ``kiro-files tee -a`` (one line at the end; concurrent appends all land, checked
  2026-12-26 with four at once). A refusal is retried after a fresh read, up to ``POST_TRIES``.
* live: ``kiro-files watch --json`` prints an ``update`` event per change; any update marks
  the document dirty. Without it (or if it dies) a full read runs every ``BACKSTOP_SECS``.
* read / catch-up: ``kiro-files cat`` returns the whole live text; lines are numbered by
  this gateway's own copy, so a reconnect simply reads again and nothing is missed.

The local copy (``<data dir>/kirospace/<doc>.jsonl``, one ``{n, sha, line}`` per
accepted line) is what makes tampering visible. On every read the live text must
still hold every accepted line, in order. A line that is gone or changed, or a new
line that appears BEFORE the last accepted one, is reported by :meth:`take_tamper`
and never handed to the app. Signatures are checked above this layer (``peer.verify``).
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import os
import pwd
import random
import shutil
import subprocess
import time
from pathlib import Path

log = logging.getLogger("kirocrew.app.team-mode")

FOLDER = "/Team Mode groups"
POST_TRIES = 6
BACKSTOP_SECS = 20.0
KS_TIMEOUT = 60
#: After a failed read or a watch that died young: 5 s, then twice as long each time, up to this.
BACKOFF_MAX_SECS = 300.0
#: A ``ks watch`` that lived this long was healthy: the next reconnect waits 5 s again.
WATCH_OK_SECS = 60.0
#: Reads in a row that must say "no such document" (5, 10, 20, 40 s apart: over a minute,
#: longer than Kiro Space's rate-limit window) before it counts as gone.
GONE_CONFIRM = 5
#: Kiro Space refuses a document past 16 MiB (``COLLAB_MAX_DOC_BYTES``). Past this the
#: hub tells its owner to start a new group (see the PR's "document size" section).
WARN_BYTES = 8 * 1024 * 1024


INSTALL_HINT = ("install the Kiro Files command: toolbox registry add "
                "s3://buildertoolbox-registry-ks-us-west-2/tools.json && toolbox install kiro-files, "
                "then kiro-cli login")
WEB = "https://app.kiro.dev/files"


def find_ks() -> str | None:
    """The ``kiro-files`` command (Builder Toolbox): ``TEAM_MODE_KS`` (tests), PATH, else
    ``~/.toolbox/bin/kiro-files`` of this user. Its commands and JSON match the ``ks`` this
    pipe was first written for (tee -a, cat, ls --json, watch --json, put --json, config)."""
    home = Path(pwd.getpwuid(os.getuid()).pw_dir)
    for cand in (os.environ.get("TEAM_MODE_KS"), shutil.which("kiro-files"),
                 str(home / ".toolbox" / "bin" / "kiro-files")):
        if cand and Path(cand).is_file() and os.access(cand, os.X_OK):
            return cand
    return None


def _ks(args: list[str], stdin: str | None = None, timeout: int = KS_TIMEOUT) -> subprocess.CompletedProcess:
    ks = find_ks()
    if ks is None:
        raise RuntimeError(f"kiro-files not installed ({INSTALL_HINT})")
    # stdin is always given (a read gets an empty one): kiro-files must never wait on a terminal
    return subprocess.run([ks, *args], input=stdin if stdin is not None else "", capture_output=True,
                          text=True, timeout=timeout)


def doc_url(doc: str) -> str:
    """The room document in the Kiro Files web app (where its owner presses Share)."""
    return f"{WEB}/artifact/{doc}" if doc.startswith("art_") else ""


def web_url(doc: str) -> str:
    try:
        cfg = _ks(["config"], timeout=20).stdout
        web = next((l.split("=", 1)[1] for l in cfg.splitlines() if l.startswith("web=")), "")
    except Exception:  # noqa: BLE001 - a link is a convenience
        web = ""
    return f"{web.rstrip('/')}/artifact/{doc}" if web else ""


def create_doc(title: str, room: str, header: dict) -> str:
    """Make the group's private JSONL document; returns its ``art_`` id."""
    safe = "".join(c if c.isalnum() or c in "-_" else "-" for c in title)[:40].strip("-") or "group"
    # JSONL content, but a `.txt` name: Kiro Space stores `x.jsonl` as `x.jsonl.txt` and shows
    # that as a read-only session backup, while `.txt` opens the live editor (the room, live)
    name = f"{safe}-{room}.room.txt"
    _ks(["mkdir", "-p", FOLDER], timeout=30)
    # the type comes from the .jsonl name (an explicit application/x-ndjson is refused)
    p = _ks(["tee", f"{FOLDER}/{name}"], stdin=json.dumps(header) + "\n")
    if p.returncode != 0:
        raise RuntimeError(f"ks tee: {p.stderr.strip()[:200]}")
    for wait in (0, 1, 2, 3, 5, 8):  # the library listing can lag the write by a few seconds
        time.sleep(wait)
        rows = _ks(["ls", "--json", FOLDER], timeout=30).stdout
        for line in rows.splitlines():
            try:
                row = json.loads(line)
            except ValueError:
                continue
            if row.get("name") == name and str(row.get("id", "")).startswith("art_"):
                return row["id"]
    raise RuntimeError("ks ls: the new document is not listed")


def append_line(doc: str, line: str) -> str:
    """Add one line at the end of ``doc``; retried after a fresh read when refused."""
    if "\n" in line:
        raise ValueError("one envelope is one line")
    err = ""
    for n in range(POST_TRIES):
        p = _ks(["tee", "-a", doc], stdin=line + "\n")
        if p.returncode == 0:
            # an append can report success and still be lost to a concurrent one (an eval
            # room lost the other owner's message this way, 2026-12-02): read it back
            back = _ks(["cat", doc])
            if back.returncode != 0 or line in back.stdout.splitlines():
                return f"try-{n + 1}"  # a failed read-back proves nothing either way: keep the success
            err = "the line was not in the document after the append"
        else:
            err = p.stderr.strip()[:200]
            _ks(["cat", doc])  # a fresh read, so the next try is expressed against it
        time.sleep(random.uniform(0.2, 0.8) * (n + 1))
    raise RuntimeError(f"ks tee -a refused {POST_TRIES} times: {err}")


def whoami() -> str:
    """The Kiro Space user ``ks`` is signed in as, or "" when it cannot tell."""
    try:
        p = _ks(["whoami"], timeout=20)
    except Exception:  # noqa: BLE001 - not signed in or no ks: the page asks for a name
        return ""
    out = p.stdout.strip().splitlines()
    # kiro-files: "mingweic (borrowed from kiro-cli, identity store d-...)": the alias is the first word
    return out[0].strip().split(" (")[0].strip() if p.returncode == 0 and out else ""


def room_docs() -> list[dict]:
    """Every group document this user can open: their own ``FOLDER`` and ``/.shared``
    (documents another owner shared with them). ``[{id, name}]``."""
    out: dict[str, dict] = {}
    for folder in (FOLDER, "/.shared"):
        try:
            p = _ks(["ls", "--json", folder], timeout=30)
        except Exception:  # noqa: BLE001 - a folder that cannot be read lists nothing
            continue
        for line in p.stdout.splitlines() if p.returncode == 0 else []:
            try:
                row = json.loads(line)
            except ValueError:
                continue
            if str(row.get("name", "")).endswith(".room.txt") and str(row.get("id", "")).startswith("art_"):
                out[row["id"]] = {"id": row["id"], "name": row["name"], "updated": str(row.get("updatedAt") or "")}
    return list(out.values())


#: Words ``ks`` uses when a document does not exist (any more): ``ks cat <id>: No such file
#: or directory`` (exit 3).
_GONE = ("no such file", "not found", "does not exist")


def is_gone(stderr: str) -> bool:
    low = (stderr or "").lower()
    return any(w in low for w in _GONE)


class DocGone(RuntimeError):
    """The room's document is not in Kiro Space any more: reading it again cannot help."""


def read_text(doc: str) -> str:
    p = _ks(["cat", doc])
    if p.returncode != 0:
        raise RuntimeError(f"ks cat: {p.stderr.strip()[:200]}")
    return p.stdout


class KiroFilesPipe:
    """``ready`` / ``post`` / ``read`` like ``SlackPipe``, on one group document."""

    def __init__(self, data_dir: Path, doc: str):
        self.doc = doc
        self.key = doc
        self._copy = Path(data_dir) / "kirospace" / f"{doc}.jsonl"
        self._dirty = True
        self._last_read = 0.0
        self._watch: asyncio.subprocess.Process | None = None
        self._watch_task: asyncio.Task | None = None
        self._tamper: list[dict] = []
        self.size = 0
        #: the document is gone (deleted, or never there): no read or watch runs any more
        self.gone = False
        self._fails = 0           # failed reads in a row
        self._missing = 0         # of them, reads that said the document does not exist
        self._next_read = 0.0     # monotonic time before which a failed read is not retried

    # ---------------------------------------------------------------- helpers

    def ready(self) -> bool:
        return find_ks() is not None

    @staticmethod
    def encode(env: dict) -> str:
        from . import peer
        return peer.encode_line(env)

    def _accepted(self) -> list[dict]:
        try:
            return [json.loads(l) for l in self._copy.read_text().splitlines() if l.strip()]
        except FileNotFoundError:
            return []

    def _keep(self, rows: list[dict]) -> None:
        self._copy.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        fd = os.open(self._copy, os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o600)
        try:
            os.write(fd, "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows).encode())
            os.fsync(fd)
        finally:
            os.close(fd)

    def take_tamper(self) -> list[dict]:
        out, self._tamper = self._tamper, []
        return out

    # ---------------------------------------------------------------- write

    def _append(self, line: str) -> str:
        return append_line(self.doc, line)

    async def post(self, text: str) -> str:
        out = await asyncio.to_thread(self._append, text)
        self._dirty = True
        return out

    # ---------------------------------------------------------------- live

    async def _watch_loop(self) -> None:
        ks = find_ks()
        short = 0  # watches in a row that ended within WATCH_OK_SECS
        while ks and not self.gone:
            began = time.monotonic()
            try:
                self._watch = await asyncio.create_subprocess_exec(
                    ks, "watch", "--json", self.doc, stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.DEVNULL)
                async for raw in self._watch.stdout:
                    if b'"event":"update"' in raw or b'"event":"sync"' in raw:
                        self._dirty = True
                await self._watch.wait()
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001 - the backstop read still runs
                log.exception("team-mode: ks watch failed")
            self._dirty = True  # a reconnect may have missed updates: read again
            # a watch that keeps dying (a deleted document, a rate limit) backs off, up to a cap
            short = short + 1 if time.monotonic() - began < WATCH_OK_SECS else 0
            await asyncio.sleep(backoff(short))

    def _ensure_watch(self) -> None:
        if os.environ.get("TEAM_MODE_NO_WATCH") or self.gone:  # tests: every read is a full read anyway
            return
        if self._watch_task is None or self._watch_task.done():
            try:
                self._watch_task = asyncio.get_running_loop().create_task(self._watch_loop())
            except RuntimeError:
                pass

    def close(self) -> None:
        if self._watch_task:
            self._watch_task.cancel()
        if self._watch and self._watch.returncode is None:
            self._watch.terminate()

    # ---------------------------------------------------------------- read

    def _sync(self) -> list[dict]:
        p = _ks(["cat", self.doc])
        if p.returncode != 0:
            if is_gone(p.stderr):
                raise DocGone(f"ks cat: {p.stderr.strip()[:200]}")
            raise RuntimeError(f"ks cat: {p.stderr.strip()[:200]}")
        self.size = len(p.stdout.encode())
        live = [l for l in p.stdout.splitlines() if l.strip()]
        acc = self._accepted()
        flagged = {a.get("sha") for a in acc if a.get("flag")}
        pos = 0
        for a in acc:
            if a.get("flag"):
                continue
            k = next((i for i in range(pos, len(live)) if _sha(live[i]) == a["sha"]), None)
            if k is None:
                self._report(a["sha"], "line_removed_or_changed", a.get("line", ""), flagged)
                continue
            for extra in live[pos:k]:  # new text above a line already accepted
                self._report(_sha(extra), "line_inserted_above_accepted", extra, flagged)
            pos = k + 1
        n = sum(1 for a in acc if not a.get("flag"))
        new = []
        for line in live[pos:]:
            n += 1
            new.append({"n": n, "sha": _sha(line), "line": line})
        if new:
            self._keep(new)
        return new

    def _report(self, sha: str, reason: str, line: str, flagged: set) -> None:
        if sha in flagged:
            return
        flagged.add(sha)
        self._keep([{"sha": sha, "flag": reason}])
        # whole line: the alarm reads who wrote it (the audit row keeps only a sample)
        self._tamper.append({"reason": reason, "line": line})

    async def read(self, after_ts: str) -> list[dict]:
        """Accepted lines after the cursor ``ks:<n>``: ``[{ts, text}]``, oldest first."""
        self._ensure_watch()
        now = time.monotonic()
        due = self._dirty or os.environ.get("TEAM_MODE_NO_WATCH") or now - self._last_read >= BACKSTOP_SECS
        if due and not self.gone and now >= self._next_read:
            self._dirty = False
            self._last_read = now
            try:
                await asyncio.to_thread(self._sync)
                self._fails = self._missing = 0
            except DocGone as exc:
                # one "No such file" is not proof: ks says it for a moment under load too (seen
                # in every eval room on 2026-12-02), so only GONE_CONFIRM in a row, spaced by
                # the backoff, mark the document gone
                self._missing += 1
                self._fails += 1
                self._next_read = now + backoff(self._fails)
                log.warning("team-mode: reading %s: %s (%d of %d)", self.doc, str(exc)[:160],
                            self._missing, GONE_CONFIRM)
                if self._missing >= GONE_CONFIRM:
                    if await asyncio.to_thread(_listed, self.doc):
                        self._missing = GONE_CONFIRM - 1  # still in the library: ks was wrong, keep trying
                    else:
                        self.gone = True  # never read again; the cross-owner loop tells the room
                        self.close()
            except Exception as exc:  # noqa: BLE001 - try again later, slower each time
                self._fails += 1
                self._next_read = now + backoff(self._fails)
                log.warning("team-mode: reading %s failed (%s); next try in %.0fs",
                            self.doc, str(exc)[:120], self._next_read - now)
        after = int(after_ts[3:]) if isinstance(after_ts, str) and after_ts.startswith("ks:") else 0
        return [{"ts": f"ks:{a['n']}", "text": a["line"]} for a in self._accepted()
                if not a.get("flag") and a["n"] > after]


def _listed(doc: str) -> bool:
    """Is ``doc`` still in this user's library (``FOLDER`` or ``/.shared``)? A listing that
    fails answers True: only a clean listing without it proves the document is gone."""
    try:
        for folder in (FOLDER, "/.shared"):
            p = _ks(["ls", "--json", folder], timeout=30)
            if p.returncode != 0:
                return True
            if f'"{doc}"' in p.stdout:
                return True
    except Exception:  # noqa: BLE001 - cannot tell: not gone
        return True
    return False


def backoff(fails: int) -> float:
    """Seconds to wait after ``fails`` failures in a row: 5, 10, 20 ... up to BACKOFF_MAX_SECS."""
    return min(BACKOFF_MAX_SECS, 5.0 * 2 ** max(0, fails - 1)) if fails > 0 else 5.0


def _sha(line: str) -> str:
    return hashlib.sha256(line.encode()).hexdigest()
