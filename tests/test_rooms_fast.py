"""``GET /rooms`` reads my own state only, and making a room asks Kiro Files only what it must
(croom.room_list, croom.new), over tests/fake_kf.py with every call counted."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

import pytest  # noqa: E402

from teamapp import croom, kf, transport  # noqa: E402


@pytest.fixture
def counted(tmp_path, monkeypatch):
    fake = APP / "tests" / "fake_kf.py"
    fake.chmod(0o755)
    monkeypatch.setenv("TEAM_MODE_KS", str(fake))
    monkeypatch.setenv("FAKE_KF_DIR", str(tmp_path / "kf"))
    monkeypatch.setenv("FAKE_KF_USER", "alice")
    for c in (croom._list_cache, croom._doc_cache, croom._posted):
        c.clear()
    calls: list[str] = []
    real = kf.run

    def run(args, stdin="", timeout=kf.TIMEOUT):
        calls.append(args[0])
        return real(args, stdin, timeout)
    monkeypatch.setattr(kf, "run", run)
    later: list[tuple] = []  # background reads, run by the test when it wants them
    monkeypatch.setattr(croom, "_refresh_later", lambda root, g, need: later.append((root, g, need)))
    return {"root": tmp_path / "a" / "ledger", "data": tmp_path / "a", "calls": calls, "later": later, "fake": fake}


def test_room_list_calls_no_remote(counted):
    root, calls = counted["root"], counted["calls"]
    codes = [croom.new(root, "bob", f"room {i}", "sage")["code"] for i in range(3)]
    croom._facts.clear()  # as after a gateway restart: nothing kept yet
    croom._doc_cache.clear()
    calls.clear()
    got = croom.room_list(root, counted["data"])
    assert calls == []  # not one kiro-files call on the request
    assert sorted(r["code"] for r in got["rooms"]) == sorted(codes) and got["me"] == "alice"
    assert all(r["state"] == "waiting_share" for r in got["rooms"])
    assert len(counted["later"]) == 3  # each room is read again in the background instead


def test_background_read_lands_in_the_next_list(counted):
    root, calls = counted["root"], counted["calls"]
    code = croom.new(root, "bob", "room", "sage")["code"]
    g = croom.get(root, code)
    env = {**os.environ, "FAKE_KF_USER": "alice"}
    subprocess.run([str(counted["fake"]), "share", g["folder"], "bob", "--role", "editor"], env=env, check=True,
                   input="", text=True)
    croom._facts.clear()
    croom.room_list(root, counted["data"])
    for r, gg, need in counted["later"]:
        assert need is True  # the friend has not spoken: the share list is asked
        croom._read_facts(gg, need)  # what the background thread does
    calls.clear()
    got = croom.room_list(root, counted["data"])
    assert calls == [] and got["rooms"][0]["state"] == "waiting_friend"
    assert got["rooms"][0]["rules"]["text"]  # the default rules, read in the background


def test_new_room_asks_only_what_it_must(counted):
    root, calls = counted["root"], counted["calls"]
    made = croom.new(root, "bob", "room", "sage")
    # the sign-in, the folder, the document (its id from tee's own answer): no stat, no read back
    assert calls == ["whoami", "mkdir", "tee"]
    assert made["state"] == "waiting_share" and made["rules"]["text"] and made["transport"] == transport.KIRO_FILES
    calls.clear()
    croom.new(root, "bob", "room 2", "sage")
    assert calls == ["mkdir", "tee"]  # the sign-in is kept
