"""A Kiro Files room for many people (croom.py over tests/fake_kf.py): the folder's share is
who may join, a group share counts, an older document's ``For:`` line refuses nobody, a viewer
is refused, each person is listed once, and any one person's Stop all stops every crew."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

import pytest  # noqa: E402

from teamapp import croom, kf, rstore  # noqa: E402


@pytest.fixture
def world(tmp_path, monkeypatch):
    fake = APP / "tests" / "fake_kf.py"
    fake.chmod(0o755)
    monkeypatch.setenv("TEAM_MODE_KS", str(fake))
    monkeypatch.setenv("FAKE_KF_DIR", str(tmp_path / "kf"))
    monkeypatch.setenv("FAKE_KF_GROUPS", "crew=bob,carol")
    for c in (croom._list_cache, croom._doc_cache, croom._posted, croom._facts):
        c.clear()

    def as_user(u):
        monkeypatch.setenv("FAKE_KF_USER", u)
        for c in (croom._list_cache, croom._doc_cache, croom._facts, kf._who):
            c.clear()

    def share(folder, *who, role="editor"):  # what alice runs once in a terminal
        env = {**os.environ, "FAKE_KF_USER": "alice"}
        subprocess.run([str(fake), "share", folder, *who, "--role", role], env=env, check=True, input="", text=True)
    return {"root": lambda u: tmp_path / u / "ledger", "as": as_user, "share": share}


def test_everyone_the_folder_reaches_joins_and_one_stop_holds_for_all(world):
    as_user, root, share = world["as"], world["root"], world["share"]
    as_user("alice")
    code = croom.new(root("alice"), "bob", bot="sage")["code"]
    g = croom.get(root("alice"), code)
    assert "For:" not in kf.cat(g["doc"])  # a new room names no single guest
    # an older room's document: made for bob alone
    kf.ok(["tee", g["doc"]], stdin=croom.doc_text(code, "alice", "bob", g["title"], "", "slack"))
    share(g["folder"], "--group", "crew")
    share(g["folder"], "dave", role="viewer")
    as_user("alice")
    assert croom.view(root("alice"), code)["state"] == "waiting_friend"  # the group share counts

    as_user("dave")
    with pytest.raises(croom.RoomError, match="read_only"):
        croom.join(root("dave"), code, "dot")
    as_user("carol")  # not the For: person, in through the group
    assert croom.join(root("carol"), code, "cy")["state"] == "live"
    croom.send(root("carol"), code, "hello from carol", bot="cy")
    as_user("bob")
    croom.join(root("bob"), code, "pike")
    croom.send(root("bob"), code, "@cy and @alice/sage hi")

    as_user("alice")
    v = croom.view(root("alice"), code)
    people = [m["id"] for m in v["members"] if m["kind"] == "person"]
    assert v["state"] == "live" and sorted(people) == ["alice", "bob", "carol"]
    bob_msg = next(m for m in croom.page(root("alice"), code)["messages"] if m["by"] == "bob")
    assert bob_msg["mentions"] == ["carol/cy", "alice/sage"]

    as_user("carol")
    assert croom.stop_all(root("carol")) == 1
    for who, bot in (("alice", "sage"), ("bob", "pike")):
        as_user(who)
        croom.sync(root(who), code, 0.0)
        assert rstore.derived(root(who), code).stopped_by == "carol"
        with pytest.raises(croom.RoomError, match="stopped"):
            croom.send(root(who), code, "more", bot=bot)


def test_a_bare_mention_guesses_a_person_only_when_one_other_is_here(world):
    mem = [{"id": "alice", "kind": "person", "mine": True}, {"id": "bob", "kind": "person", "mine": False}]
    assert croom.resolve_mentions("@pike", mem, croom.only_other(mem)) == ["bob/pike"]
    mem.append({"id": "carol", "kind": "person", "mine": False})
    assert croom.resolve_mentions("@pike", mem, croom.only_other(mem)) == []
    assert croom.resolve_mentions("@carol/pike", mem, croom.only_other(mem)) == ["carol/pike"]


def test_each_person_is_listed_once():
    g = {"host_alias": "mingweic", "friend": "mingweic", "bots": ["lead"]}
    msgs = [{"kind": "person", "owner": "MingweiC", "by": "MingweiC"}]
    people = [m for m in croom.members(g, msgs, "mingweic") if m["kind"] == "person"]
    assert [(m["id"], m["mine"]) for m in people] == [("mingweic", True)]


def test_shared_with_reads_groups_and_leaves_out_viewers(monkeypatch):
    monkeypatch.setattr(kf, "ok", lambda *a, **k: (
        '{"entries":[{"principal":{"kind":"group","groupId":"kiro-core-team","groupType":"posix"},'
        '"role":"editor"},{"alias":"dave","role":"viewer"},{"alias":"bob","role":"editor"}],'
        '"effective":[{"principal":{"kind":"group","groupId":"kiro-core-team"},"role":"editor"}]}'))
    assert kf.shared_with("/x") == ["group:kiro-core-team", "bob"]
