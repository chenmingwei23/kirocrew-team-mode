"""Files on a result (teamapp/files.py): a Bot hands back 1-5 files with team_send, they
go to Kiro Space with `ks put`, the message holds pointers only, another owner gets
only the pointer, and every Bot is told how to say where work came from."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from types import SimpleNamespace

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

import pytest  # noqa: E402

from teamapp import crossowner, files, fold, identity, ledger, peer, pipe_kirospace, room_rules, send, simple  # noqa: E402

from test_simple_v1 import _joined  # noqa: E402

_spec = importlib.util.spec_from_file_location("team_mcp_server_files", APP / "mcp" / "server.py")
server = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(server)

PTR = {"artifact_id": "art_" + "a" * 32, "name": "README.md", "size": 22, "content_type": "text/markdown"}


def _fake_ks(tmp_path, monkeypatch):
    fake = APP / "tests" / "fake_ks.py"
    fake.chmod(0o755)
    monkeypatch.setenv("TEAM_MODE_KS", str(fake))
    monkeypatch.setenv("FAKE_KS_DIR", str(tmp_path / "space"))


def _posted(root, room):
    return [r["data"] for r in ledger.read(root, fold.channel_file(room)) if r["type"] == "message/posted"]


def test_paths_are_checked_before_anything_is_uploaded(tmp_path):
    ok = tmp_path / "README.md"
    ok.write_text("# hi\n")
    assert files.check_paths([str(ok)]) == [ok.resolve()]
    many = []
    for i in range(6):
        (tmp_path / f"f{i}.txt").write_text("x")
        many.append(str(tmp_path / f"f{i}.txt"))
    big = tmp_path / "big.bin"
    with open(big, "wb") as fh:
        fh.truncate(files.MAX_FILE_BYTES + 1)
    (tmp_path / ".aws").mkdir()
    (tmp_path / ".aws" / "notes.txt").write_text("k")
    (tmp_path / ".env").write_text("K=1")
    cases = {"too_many_files": many, "file_too_large": [str(big)], "file_path_not_absolute": ["README.md"],
             "file_not_found": [str(tmp_path / "nope.md")], "not_a_file": [str(tmp_path)],
             "file_looks_secret": [str(tmp_path / ".aws" / "notes.txt")], "bad_files": []}
    for code, paths in cases.items():
        with pytest.raises(files.FileError) as exc:
            files.check_paths(paths)
        assert exc.value.code == code, paths
    with pytest.raises(files.FileError):
        files.check_paths([str(tmp_path / ".env")])


def test_send_refuses_bad_pointers_and_writes_nothing(tmp_path):
    a, b = identity.register(tmp_path, "chat-a", "ada"), identity.register(tmp_path, "chat-b", "bo")
    g = send.open_group(tmp_path, a, "room", [a, b])["channel_id"]
    bad = [{**PTR, "artifact_id": "art_XYZ"}, {**PTR, "url": "https://evil"}, {**PTR, "name": "a/b"},
           {**PTR, "size": files.MAX_FILE_BYTES + 1}, {**PTR, "content_type": "text/html; x"}, [PTR, PTR]]
    for p in bad:
        res = send.post(tmp_path, a, channel_id=g, text="here", files=p if isinstance(p, list) else [p])
        assert res["status"] == "refused" and res["reason"] == "bad_file_pointer", p
    six = [{**PTR, "artifact_id": f"art_{i:032x}"} for i in range(6)]
    assert send.post(tmp_path, a, channel_id=g, text="here", files=six)["reason"] == "too_many_files"
    assert send.post(tmp_path, a, channel_id=g, text="x", kind="notice", files=[PTR])["reason"] == "files_need_result"
    assert _posted(tmp_path, g) == []
    assert send.post(tmp_path, a, channel_id=g, text="here", files=[PTR])["status"] == "accepted"
    assert _posted(tmp_path, g)[0]["files"] == [PTR]


def test_team_send_uploads_with_ks_and_posts_pointers_only(tmp_path, monkeypatch):
    _fake_ks(tmp_path, monkeypatch)
    root = tmp_path / "ledger"
    a, b = identity.register(root, "chat-a", "ada"), identity.register(root, "chat-b", "bo")
    g = send.open_group(root, a, "Docs room", [a, b])["channel_id"]
    peer.configure(root, "alice")
    simple.share(root, g)  # a shared room: its files go to Kiro Space
    send.post(root, "owner", channel_id=g, text="@bo write a README", mentions=[b])
    aid = next(iter(fold.fold_channel(root, g)["assignments"]))
    readme = tmp_path / "work" / "README.md"
    readme.parent.mkdir()
    readme.write_text("# Bake sale\n\nFrom Team Mode room Docs room, asked by @owner.\n")
    monkeypatch.setenv("KIROCREW_SESSION_LABEL", "chat-b")
    server.call("team_send", {"channel_id": g, "text": "On it", "answers": aid, "response": "take"}, root)
    # files on a take are refused before any upload
    res = server.call("team_send", {"channel_id": g, "text": "x", "answers": aid, "response": "take",
                                    "files": [str(readme)]}, root)
    assert res["reason"] == "files_need_result" and "README.md" not in (tmp_path / "space" / "index.json").read_text()
    res = server.call("team_send", {"channel_id": g, "text": "README attached", "answers": aid,
                                    "response": "result", "files": [str(readme)]}, root)
    assert res["status"] == "accepted"
    row = _posted(root, g)[-1]
    (ptr,) = row["files"]
    assert set(ptr) == set(files.KEYS) and ptr["name"] == "README.md" and ptr["content_type"] == "text/markdown"
    assert "Signature" not in str(row) and "# Bake sale" not in str(row)  # no bytes, no signed URL
    assert f"/Team Mode groups/Docs-room-{g} files/README.md" in (tmp_path / "space" / "index.json").read_text()
    # the reader Bot sees the pointer in its inbox, and in team_thread_read
    monkeypatch.setenv("KIROCREW_SESSION_LABEL", "chat-a")
    items = server.call("team_thread_read", {"channel_id": g}, root)["items"]
    assert items[-1]["files"] == [ptr]


def test_a_refused_post_names_the_uploaded_files(tmp_path, monkeypatch):
    _fake_ks(tmp_path, monkeypatch)
    root = tmp_path / "ledger"
    a, b = identity.register(root, "chat-a", "ada"), identity.register(root, "chat-b", "bo")
    g = send.open_group(root, a, "room", [a, b])["channel_id"]
    f = tmp_path / "out.md"
    f.write_text("x")
    monkeypatch.setenv("KIROCREW_SESSION_LABEL", "chat-b")
    res = server.call("team_send", {"channel_id": g, "text": "x", "reply_to": 999, "files": [str(f)]}, root)
    assert res["status"] == "refused" and len(res["files_not_posted"]) == 1


def test_another_owners_bot_hands_back_a_pointer_only(tmp_path, monkeypatch):
    s = _joined(tmp_path, monkeypatch)
    send.post(s.a, "owner", channel_id=s.room, text="@pike write a README", mentions=[s.pike])
    s.run()
    aid = next(a["assignment_id"] for a in fold.fold_channel(s.b, s.room)["assignments"].values()
               if a["to"] == s.pike)
    send.post(s.b, s.pike, channel_id=s.room, text="Taking it", answers=aid, response="take")
    s.run()
    readme = tmp_path / "README.md"
    readme.write_text("# Price list\n")
    (ptr,) = files.upload(s.room, "Bake sale", [readme])  # on Bob's machine, into Bob's Kiro Space
    send.post(s.b, s.pike, channel_id=s.room, text="README attached", answers=aid, response="result",
              files=[ptr])
    s.run()
    row = _posted(s.a, s.room)[-1]
    assert row["files"] == [ptr] and fold.fold_channel(s.a, s.room)["assignments"][aid]["state"] == "closed"
    assert "Price list" not in str(ledger.read(s.a, fold.channel_file(s.room)))  # Alice holds no bytes
    # a hub's copy with a forged pointer loses it on the way into the mirror
    assert files.clean_pointers([{**ptr, "url": "https://evil"}, ptr, "x"]) == [ptr]


def test_every_bot_is_told_how_to_name_where_work_came_from(tmp_path):
    lead = identity.register(tmp_path, "chat-a", "ada")
    g = send.open_group(tmp_path, "owner", "Bake sale", [lead])["channel_id"]
    text = room_rules.for_bot(tmp_path, g, "Bake sale")
    assert 'add one line to it: "From Team Mode room Bake sale, asked by @<who asked you>."' in text
    assert text.index("From Team Mode room") < text.index("<house-rules")  # a floor rule, before the room's own
    peer.configure(tmp_path, "alice")
    assert "(your own owner is @alice; never write @owner)" in room_rules.for_bot(tmp_path, g, "Bake sale")


def test_a_guest_bot_is_told_the_hosts_name(tmp_path, monkeypatch):
    s = _joined(tmp_path, monkeypatch)
    text = room_rules.for_bot(s.b, s.room, "Bake sale")
    assert "your own owner is @bob; the other owner who made this room is @alice" in text


def test_link_is_built_by_the_viewer(tmp_path):
    assert files.link("https://space.example/", PTR["artifact_id"]) == f"https://space.example/artifact/{PTR['artifact_id']}"
    assert files.link("https://space.example", "../x") == ""


def _no_ks(monkeypatch):
    """Any call to Kiro Space fails the test: a local room must not need ks at all."""
    def boom(*a, **k):
        raise AssertionError("ks was called")
    monkeypatch.delenv("TEAM_MODE_KS", raising=False)
    monkeypatch.setattr(pipe_kirospace, "_ks", boom)
    monkeypatch.setattr(pipe_kirospace, "find_ks", lambda: None)


def test_a_local_room_keeps_a_result_file_on_this_computer_without_ks(tmp_path, monkeypatch):
    _no_ks(monkeypatch)
    root = tmp_path / "ledger"
    bo = identity.register_bot(root, "bo", "member-bo")
    room = simple.create_room(root, "Bake sale", "alice")["room"]  # local is the default
    simple.set_bots(root, room, [bo], [])
    assert next(r for r in simple.view(root)["rooms"] if r["id"] == room)["mode"] == "local"
    send.post(root, "owner", channel_id=room, text="@bo write a README", mentions=[bo])
    aid = next(iter(fold.fold_channel(root, room)["assignments"]))
    readme = tmp_path / "work" / "README.md"
    readme.parent.mkdir()
    readme.write_text("# Bake sale\n")
    monkeypatch.setattr(server, "_caller", lambda r: bo)  # Bo's own chat calls the tool
    res = server.call("team_send", {"channel_id": room, "text": "README attached", "answers": aid,
                                    "response": "result", "files": [str(readme)]}, root)
    assert res["status"] == "accepted"
    (ptr,) = _posted(root, room)[-1]["files"]
    assert set(ptr) == set(files.LOCAL_KEYS) and ptr["name"] == "README.md" and ptr["content_type"] == "text/markdown"
    assert str(readme) not in str(ledger.read(root, fold.channel_file(room)))  # no path in the room
    kept = files.local_file(root, ptr["local_id"])
    assert kept.read_text() == "# Bake sale\n" and kept != readme.resolve()
    readme.write_text("changed later")
    assert files.local_file(root, ptr["local_id"]).read_text() == "# Bake sale\n"  # the handed-back copy
    assert files.local_file(root, "loc_" + "0" * 32) is None and files.local_file(root, "../x") is None


def test_a_local_room_becomes_shared_only_when_the_owner_agrees(tmp_path, monkeypatch):
    fake = APP / "tests" / "fake_ks.py"
    fake.chmod(0o755)
    monkeypatch.setenv("TEAM_MODE_KS", str(fake))
    monkeypatch.setenv("FAKE_KS_DIR", str(tmp_path / "space"))
    monkeypatch.setattr(simple, "_kick_scan", lambda known: None)  # no background invite scan
    root = tmp_path / "ledger"
    room = simple.create_room(root, "Bake sale", "alice")["room"]
    assert not (tmp_path / "space" / "index.json").exists()  # nothing made in Kiro Space
    with pytest.raises(simple.SimpleError) as exc:
        simple.invite(root, room, "bob")
    assert exc.value.code == "room_is_local" and peer.role(root, room) == ""
    assert simple.invite(root, room, "bob", share_room=True)["status"] == "accepted"
    assert next(r for r in simple.view(root)["rooms"] if r["id"] == room)["mode"] == "shared"
    assert peer.role(root, room) == "hub" and peer.fold(root)["docs"][room]


def test_a_local_file_never_goes_out_to_another_owner():
    loc = {"local_id": "loc_" + "b" * 32, "name": "notes.md", "size": 3, "content_type": "text/markdown"}
    assert files.check_pointers([loc, PTR]) == [loc, PTR]  # both may sit on a message here
    row = {"seq": 1, "type": "message/posted", "data": {"text": "x", "files": [loc, PTR]}}
    ctx = SimpleNamespace(scrub=SimpleNamespace(outbound=lambda t: SimpleNamespace(text=t)))
    assert crossowner._wire_row(ctx, row)["data"]["files"] == [PTR]
    assert files.clean_pointers([loc, PTR]) == [PTR]
