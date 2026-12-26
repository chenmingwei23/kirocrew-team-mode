"""Each peer's own copy of a remote room: an append-only log, structures derived from it,
and savepoints.

Everything is append-only. The shared Kiro Files document holds only messages (top-level
comments, JSON bodies, ``croom.encode``) and nobody edits or deletes them on purpose; a
change is a new message. Here, each comment seen is appended once to the room's log
(``stream/<CODE>.jsonl`` in the app's ledger, ``ledger.py`` rules: one lock, gaps are
errors). A Kiro Files "edited" or "deleted" change is appended as a new record of its own;
the message it names keeps its first text.

Derived from the log, never written back to the document: threads (by the ``thread``
field), reply counts, the board, rounds per thread, who stopped the room, the Bots seen.
:class:`Derived` folds one log row at a time. A savepoint (``savepoints/<CODE>.json`` in the
app's data dir: the derived state plus the log seq it was taken at) is written every
:data:`SAVE_EVERY` rows; a start reads the newest savepoint and replays only the rows after
it. A savepoint is a cache: deleted or unreadable, it is rebuilt from the log.

Reading is paged: :func:`page` returns at most ``limit`` messages before or after a log seq.
"""

from __future__ import annotations

import json
import os
import threading
import time
from pathlib import Path
from typing import Any

from . import ledger

SAVE_EVERY = 50
PAGE_DEFAULT = 50
PAGE_MAX = 200
_lock = threading.RLock()
_cache: dict[str, "Derived"] = {}


def log_file(code: str) -> str:
    return f"stream/{code}.jsonl"


def _savepoint(root: Path, code: str) -> Path:
    return Path(root).parent / "savepoints" / f"{code}.json"


class Derived:
    """What the page and the Bots need, folded from the log one row at a time."""

    VERSION = 2  # 2: a main-room result closes its task (older savepoints are rebuilt)

    def __init__(self) -> None:
        self.seq = 0
        self.ids: dict[str, int] = {}            # commentId -> log seq of its first record
        self.threads: dict[str, dict] = {}       # first message id -> {count, last_ts, last_seq}
        self.rounds: dict[str, int] = {}         # thread key ("" = main) -> Bot messages in a row
        self.stopped_by = ""
        self.bots: dict[str, str] = {}           # "alias/slug" -> owner alias
        self.owners: set[str] = set()
        self.tasks: dict[str, dict] = {}         # first message id -> {seq, to, done_by, result_seq, updated}
        self.asks: dict[str, dict] = {}          # [ASK HUMAN] message id -> {seq, thread, open}
        self.last_ts = 0
        self.count = 0

    # -- fold -------------------------------------------------------------------

    def apply(self, row: dict) -> None:
        self.seq = row["seq"]
        if row["type"] != "msg/seen":
            return  # an edit or a delete record: history stays as first seen
        m = row["data"]
        if m["id"] in self.ids:
            return
        self.ids[m["id"]] = row["seq"]
        self.owners.add(m["owner"])
        self.last_ts = max(self.last_ts, m["ts"])
        # only a person stops or resumes a room (croom.message makes an unproven one of my
        # own a Bot's); a row that says otherwise is history, not a control
        if m.get("type") in ("stop", "resume") and m.get("kind") == "person":
            self.stopped_by = m["owner"] if m["type"] == "stop" else ""
            return
        self.count += 1
        key = m.get("parent") or ""
        if not key:  # a message in the main room is also the first message of its own thread
            self.rounds[m["id"]] = 1 if m["kind"] == "bot" else 0
        if m["kind"] == "bot":
            self.bots.setdefault(m["by"], m["owner"])
            self.rounds[key] = self.rounds.get(key, 0) + 1
        else:
            self.rounds[key] = 0  # a person spoke here: the count starts again
            for a in self.asks.values():
                if a["open"] and a["thread"] == key:
                    a["open"] = False  # a person answered where the Bot asked
        if key:
            t = self.threads.setdefault(key, {"count": 0, "last_ts": 0, "last_seq": 0})
            t["count"] += 1
            t["last_ts"], t["last_seq"] = m["ts"], row["seq"]
            task = self.tasks.get(key)
            if task:
                task["updated"] = max(task["updated"], m["ts"])
                if m["kind"] == "bot" and m["by"] in task["to"]:
                    task["answered"] = sorted(set(task["answered"]) | {m["by"]})
                    if m.get("result") and not task["result_seq"]:
                        task["result_seq"] = row["seq"]
        elif m["kind"] == "bot" and m.get("result"):
            # a result in the main room: the Bot chose not to reply in the thread. It closes
            # the newest open task waiting on this Bot whose asker it names; its @ is a notice,
            # not a new task
            task = self._open_task_for(m)
            if task:
                task["updated"] = max(task["updated"], m["ts"])
                task["answered"] = sorted(set(task["answered"]) | {m["by"]})
                task["result_seq"] = row["seq"]
        elif m.get("mentions"):
            bots = [x for x in m["mentions"] if "/" in x]
            if bots:
                self.tasks[m["id"]] = {"seq": row["seq"], "from": m["by"], "to": bots, "answered": [],
                                       "result_seq": 0, "updated": m["ts"]}
        if m["kind"] == "bot" and "[ASK HUMAN]" in m.get("text", ""):
            self.asks[m["id"]] = {"seq": row["seq"], "thread": key, "open": True}

    def _open_task_for(self, m: dict) -> dict | None:
        """The newest task with no result yet that waits on ``m``'s Bot and was asked by
        someone ``m`` names (its caller, which is its mentions)."""
        named = set(m.get("mentions") or [])
        fits = [t for t in self.tasks.values()
                if not t["result_seq"] and m["by"] in t["to"] and t["from"] in named]
        return max(fits, key=lambda t: t["seq"]) if fits else None

    # -- savepoint ----------------------------------------------------------------

    def dump(self) -> dict:
        return {"v": self.VERSION, "seq": self.seq, "ids": self.ids, "threads": self.threads, "rounds": self.rounds,
                "stopped_by": self.stopped_by, "bots": self.bots, "owners": sorted(self.owners), "tasks": self.tasks,
                "asks": self.asks, "last_ts": self.last_ts, "count": self.count, "at": time.time()}

    @classmethod
    def load(cls, d: dict) -> "Derived":
        x = cls()
        if d.get("v") != cls.VERSION:
            return x
        x.seq, x.ids, x.threads, x.rounds = int(d["seq"]), dict(d["ids"]), dict(d["threads"]), dict(d["rounds"])
        x.stopped_by, x.bots, x.owners = d["stopped_by"], dict(d["bots"]), set(d["owners"])
        x.tasks, x.asks, x.last_ts, x.count = dict(d["tasks"]), dict(d["asks"]), int(d["last_ts"]), int(d["count"])
        return x


def derived(root: Path, code: str) -> Derived:
    """The room's derived state: the newest savepoint, then the log rows after it."""
    key = f"{root}:{code}"
    with _lock:
        d = _cache.get(key)
        if d is None:
            d = Derived()
            sp = _savepoint(root, code)
            try:
                d = Derived.load(json.loads(sp.read_text()))
            except (OSError, ValueError, KeyError, TypeError):
                d = Derived()
            _cache[key] = d
        rows = ledger.read(root, log_file(code), since_seq=d.seq) if d.seq <= ledger.tail_seq(root, log_file(code)) \
            else None
        if rows is None:  # the savepoint is ahead of the log (a restored backup): start over
            d = _cache[key] = Derived()
            rows = ledger.read(root, log_file(code))
        before = d.seq
        for r in rows:
            d.apply(r)
        if d.seq // SAVE_EVERY != before // SAVE_EVERY or (rows and not _savepoint(root, code).exists()):
            save(root, code, d)
        return d


def save(root: Path, code: str, d: Derived) -> None:
    sp = _savepoint(root, code)
    sp.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    tmp = sp.with_suffix(".tmp")
    tmp.write_text(json.dumps(d.dump()))
    os.replace(tmp, sp)


def append(root: Path, code: str, msgs: list[dict], known: Derived | None = None) -> int:
    """Append every message not seen yet (by comment id), oldest first. Returns how many."""
    with ledger.transaction(root):
        d = known or derived(root, code)
        seen = set(d.ids)
        # rows written since the derived state was read (another process) count as seen too
        for r in ledger.read(root, log_file(code), since_seq=d.seq):
            if r["type"] == "msg/seen":
                seen.add(r["data"]["id"])
        new = [m for m in msgs if m["id"] and m["id"] not in seen]
        if new:
            ledger.append_many(root, [(log_file(code), "msg/seen", "app", m) for m in new])
    return len(new)


def note_change(root: Path, code: str, kind: str, comment_id: str) -> None:
    """A Kiro Files "edited" / "deleted" change, kept as a new record (history unchanged)."""
    ledger.append(root, log_file(code), f"msg/{kind}", "app", {"id": comment_id})


def page(root: Path, code: str, *, before: int | None = None, after: int | None = None,
         thread: str | None = None, limit: int = PAGE_DEFAULT) -> dict:
    """At most *limit* messages (main room, or one *thread*: its first message and every
    message naming it), newest last. ``before``: older than that log seq (scroll up);
    ``after``: newer (the poll). Neither: the newest page."""
    limit = max(1, min(int(limit or PAGE_DEFAULT), PAGE_MAX))
    rows = [r for r in ledger.read(root, log_file(code)) if r["type"] == "msg/seen" and not r["data"].get("type")]
    if thread:
        rows = [r for r in rows if r["data"]["id"] == thread or r["data"].get("parent") == thread]
    else:
        rows = [r for r in rows if not r["data"].get("parent")]
    tail = ledger.tail_seq(root, log_file(code))
    if after is not None:
        rows = [r for r in rows if r["seq"] > after]
        sel = rows[:limit]
        # the poll's next mark: the last row returned, or the log's tail when nothing is new
        newer = sel[-1]["seq"] if len(rows) > limit else tail
        return {"rows": sel, "older": None, "newer": newer, "more_newer": len(rows) > limit}
    if before is not None:
        rows = [r for r in rows if r["seq"] < before]
    sel = rows[-limit:]
    older = sel[0]["seq"] if sel and len(rows) > limit else None
    return {"rows": sel, "older": older, "newer": tail, "more_newer": False}


def reset_cache() -> None:
    _cache.clear()
