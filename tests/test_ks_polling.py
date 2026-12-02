"""Kiro Space polling stays small: a deleted document is not read again, a failing read
backs off, and a room that wound up is not polled (the 600-calls-a-minute limit, 2026-12-02)."""

from __future__ import annotations

import asyncio
import subprocess
import sys
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

from teamapp import crossowner, fold, identity, ledger, peer, pipe_kirospace, send  # noqa: E402


class _Calls(list):
    listed: list


def _fake(monkeypatch, rc: int, err: str, out: str = ""):
    calls = _Calls()

    def ks(args, stdin=None, timeout=60):
        if args[0] == "ls":  # the library listing: holds only what `listed` names
            return subprocess.CompletedProcess(["ks", *args], 0, "".join(f'{{"id": "{d}"}}\n' for d in listed), "")
        calls.append(args)
        return subprocess.CompletedProcess(["ks", *args], rc, out, err)
    listed: list[str] = []
    calls.listed = listed  # type: ignore[attr-defined]
    monkeypatch.setattr(pipe_kirospace, "_ks", ks)
    monkeypatch.setenv("TEAM_MODE_NO_WATCH", "1")
    return calls


def _clock(monkeypatch):
    t = [1000.0]
    monkeypatch.setattr(pipe_kirospace.time, "monotonic", lambda: t[0])
    return t


def test_a_deleted_document_stops_being_read(tmp_path, monkeypatch):
    calls = _fake(monkeypatch, 3, "ks cat: art_x: No such file or directory")
    t = _clock(monkeypatch)
    pipe = pipe_kirospace.KiroSpacePipe(tmp_path, "art_x")
    for _ in range(3):
        asyncio.run(pipe.read(""))  # within the backoff: one read only
    assert len(calls) == 1 and not pipe.gone
    for _ in range(20):
        t[0] += 400
        assert asyncio.run(pipe.read("")) == []
    assert len(calls) == pipe_kirospace.GONE_CONFIRM and pipe.gone  # confirmed, then never again


def test_no_such_file_for_a_document_still_in_the_library_is_not_gone(tmp_path, monkeypatch):
    calls = _fake(monkeypatch, 3, "ks cat: art_l: No such file or directory")
    calls.listed.append("art_l")
    t = _clock(monkeypatch)
    pipe = pipe_kirospace.KiroSpacePipe(tmp_path, "art_l")
    for _ in range(12):
        t[0] += 400
        asyncio.run(pipe.read(""))
    assert not pipe.gone and len(calls) == 12  # still read, at the capped backoff


def test_a_short_no_such_file_is_not_taken_for_a_deleted_document(tmp_path, monkeypatch):
    calls = _fake(monkeypatch, 3, "ks cat: art_z: No such file or directory")
    t = _clock(monkeypatch)
    pipe = pipe_kirospace.KiroSpacePipe(tmp_path, "art_z")
    asyncio.run(pipe.read(""))
    t[0] += 400
    asyncio.run(pipe.read(""))
    _fake(monkeypatch, 0, "", '{"team_mode": "group"}\n')
    t[0] += 400
    asyncio.run(pipe.read(""))
    assert len(calls) == 2 and not pipe.gone and pipe._missing == 0


def test_a_failing_read_backs_off_and_the_wait_has_a_cap(tmp_path, monkeypatch):
    calls = _fake(monkeypatch, 1, "600 API requests in 60 seconds")
    pipe = pipe_kirospace.KiroSpacePipe(tmp_path, "art_y")
    for _ in range(5):
        asyncio.run(pipe.read(""))
    assert len(calls) == 1 and not pipe.gone  # the next try waits 5 s
    assert [pipe_kirospace.backoff(n) for n in (1, 2, 3)] == [5.0, 10.0, 20.0]
    assert pipe_kirospace.backoff(50) == pipe_kirospace.BACKOFF_MAX_SECS


def test_a_room_that_wound_up_is_not_polled_and_a_new_empty_one_is(tmp_path):
    root = tmp_path / "ledger"
    peer.configure(root, "alice")
    sage = identity.register_bot(root, "sage", "member-sage")
    done = send.open_group(root, "owner", "Done", [sage])["channel_id"]
    fresh = send.open_group(root, "owner", "Fresh", [])["channel_id"]
    for room, doc in ((done, "art_done"), (fresh, "art_fresh")):
        ledger.append_many(root, [(peer.PEERS, "room/hosted", "app", {"room": room}),
                                  (peer.PEERS, "room/doc", "app", {"room": room, "doc": doc})])
    send.change_members(root, done, [], [sage])  # the owner took the last Bot out

    def keys():
        return [p for p, _ in crossowner.pipes_for(peer.fold(root), lambda kind, key: key, root)]
    assert keys() == ["art_fresh"]
    assert fold.room_over(fold.fold_channel(root, done)) and not fold.room_over(fold.fold_channel(root, fresh))
    # a deleted document: recorded once with one line in the room, then never polled
    assert crossowner.mark_doc_gone(root, fresh) and not crossowner.mark_doc_gone(root, fresh)
    assert keys() == []
    lines = [r["data"]["text"] for r in ledger.read(root, fold.channel_file(fresh)) if r["type"] == "message/posted"]
    assert lines == [crossowner.DOC_GONE_TEXT]


def test_run_loop_closes_the_pipe_of_a_room_that_wound_up(tmp_path, monkeypatch):
    root = tmp_path / "ledger"
    peer.configure(root, "alice")
    sage = identity.register_bot(root, "sage", "member-sage")
    g = send.open_group(root, "owner", "Room", [sage])["channel_id"]
    ledger.append_many(root, [(peer.PEERS, "room/hosted", "app", {"room": g}),
                              (peer.PEERS, "room/doc", "app", {"room": g, "doc": "art_g"})])

    class Pipe:
        key, gone, closed, reads = "art_g", False, 0, 0

        def ready(self):
            return True

        def close(self):
            self.closed += 1

        async def read(self, after):
            self.reads += 1
            return []

        async def post(self, text):
            return "ok"
    pipe = Pipe()
    stop = asyncio.Event()

    async def go():
        task = asyncio.create_task(crossowner.run_loop(None, root, lambda kind, key: pipe, stop, interval=0.01))
        await asyncio.sleep(0.1)
        send.change_members(root, g, [], [sage])
        await asyncio.sleep(0.1)
        seen = pipe.reads
        await asyncio.sleep(0.1)
        stop.set()
        await task
        return seen
    seen = asyncio.run(go())
    assert seen > 0 and pipe.reads == seen and pipe.closed == 1


def test_the_invite_scan_does_not_read_every_room_document_every_time():
    from teamapp import simple

    seen: dict = {}
    t = 2_000_000_000.0
    fresh = {"id": "art_a", "updated": "2033-05-18T03:33:00Z"}  # t is 03:33:20 that day
    assert simple._may_hold_invite(fresh, seen, t)            # new: read
    assert not simple._may_hold_invite(fresh, seen, t + 10)    # unchanged: wait
    assert simple._may_hold_invite(fresh, seen, t + 61)        # then again after a minute
    assert not simple._may_hold_invite(fresh, seen, t + 100)   # and the next wait is longer
    assert simple._may_hold_invite({**fresh, "updated": "2033-05-18T03:34:00Z"}, seen, t + 101)  # changed: now
    old = {"id": "art_b", "updated": "2033-05-01T00:00:00Z"}   # written long before any live invite
    assert not simple._may_hold_invite(old, seen, t)


def test_one_invite_scan_reads_at_most_a_few_documents_newest_first(monkeypatch):
    from teamapp import simple

    docs = [{"id": f"art_{i:02d}", "name": f"r{i}.room.txt", "updated": ""} for i in range(12)]
    read = []
    monkeypatch.setattr(simple, "_scan", {"at": 0.0, "running": False, "whoami": "", "docs": {}})
    monkeypatch.setattr(pipe_kirospace, "whoami", lambda: "bob")
    monkeypatch.setattr(pipe_kirospace, "room_docs", lambda: docs)
    monkeypatch.setattr(pipe_kirospace, "read_text", lambda d: read.append(d) or "")
    monkeypatch.setattr(simple.files, "web_base", lambda: "")
    simple._run_scan(set())
    assert len(read) == simple.SCAN_READS


def test_a_guest_who_leaves_still_sends_its_leave_so_the_host_room_can_wind_up(tmp_path, monkeypatch):
    sys.path.insert(0, str(APP / "tests"))
    from test_cross_owner import _ks_setup

    s = _ks_setup(tmp_path, monkeypatch)
    assert crossowner.admit(s.a, peer.self_id(s.b), s.g)["status"] == "accepted"
    s.run()
    assert s.rivet in fold.fold_channel(s.a, s.g)["members"]
    assert crossowner.leave(s.b, s.g)["status"] == "accepted"
    s.run()
    assert s.rivet not in fold.fold_channel(s.a, s.g)["members"]  # the leave reached the host


def test_an_append_that_reports_success_but_is_lost_is_sent_again(monkeypatch):
    doc: list[str] = []
    tees = []

    def ks(args, stdin=None, timeout=60):
        if args[:2] == ["tee", "-a"]:
            tees.append(stdin)
            if len(tees) > 1:  # the first append "succeeds" and is lost
                doc.append(stdin.rstrip("\n"))
            return subprocess.CompletedProcess(args, 0, "", "")
        return subprocess.CompletedProcess(args, 0, "".join(l + "\n" for l in doc), "")
    monkeypatch.setattr(pipe_kirospace, "_ks", ks)
    monkeypatch.setattr(pipe_kirospace.time, "sleep", lambda s: None)
    assert pipe_kirospace.append_line("art_q", '{"kind":"say"}') == "try-2"
    assert doc == ['{"kind":"say"}'] and len(tees) == 2
