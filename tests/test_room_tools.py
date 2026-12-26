"""The Bot side of remote rooms: team_room_* tools and room.message events through the MCP
server (mcp/server.py), over the fake kiro-files. Plus the transport switch."""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

import pytest  # noqa: E402

from teamapp import croom, transport  # noqa: E402

from test_croom import world  # noqa: E402,F401

_spec = importlib.util.spec_from_file_location("team_server", APP / "mcp" / "server.py")
srv = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(srv)


def _call(root, label, name, args, monkeypatch):
    monkeypatch.setattr(srv, "ROOT", root)
    monkeypatch.setenv("KIROCREW_SESSION_LABEL", label)
    monkeypatch.delenv("TEAM_MODE_FULL", raising=False)
    return srv.call(name, args, root)


def _rpc(root, label, msg, monkeypatch):
    monkeypatch.setattr(srv, "ROOT", root)
    monkeypatch.setenv("KIROCREW_SESSION_LABEL", label)
    return srv._handle(msg)


def test_bot_makes_joins_talks_and_is_woken(world, monkeypatch):  # noqa: F811
    a, b, as_user = world["a"], world["b"], world["as"]
    as_user("alice")
    made = _call(a, "dashboard:member-sage", "team_room_new", {"friend": "bob"}, monkeypatch)
    code = made["code"]
    assert "subscribe" in made and code in made["subscribe"]
    world["share"](croom.get(a, code)["folder"], "bob")
    as_user("bob")
    assert _call(b, "dashboard:member-pike", "team_room_join", {"code": code}, monkeypatch)["state"] == "live"
    first = _rpc(b, "dashboard:member-pike", {"jsonrpc": "2.0", "id": 1, "method": "events/poll",
                                             "params": {"name": "room.message", "arguments": {}, "cursor": None}},
                 monkeypatch)["result"]
    as_user("alice")
    sent = _call(a, "dashboard:member-sage", "team_room_send", {"room": code, "text": "@pike notes please"}, monkeypatch)
    assert sent["status"] == "accepted"
    as_user("bob")
    got = _rpc(b, "dashboard:member-pike", {"jsonrpc": "2.0", "id": 2, "method": "events/poll",
                                           "params": {"name": "room.message", "arguments": {},
                                                      "cursor": first["cursor"]}}, monkeypatch)["result"]
    assert [e["data"]["text"] for e in got["events"]] == ["@pike notes please"]
    read = _call(b, "dashboard:member-pike", "team_room_read", {"room": code}, monkeypatch)
    assert "Floor rules" in read["rules"] and read["owed"][0]["message_id"] == sent["id"]
    assert "</room-message>" in read["messages"][-1]["text"]  # another crew's words come fenced
    assert _call(b, "dashboard:member-pike", "team_room_list", {}, monkeypatch)["rooms"][0]["room"] == code
    # a Bot's own chat only: no label, no tools
    with pytest.raises(srv.ToolError):
        _call(b, "", "team_room_list", {}, monkeypatch)


def test_bot_slug_reads_memory_bound_slots():
    # core names a Bot's slot member-<slug>.memory-member-<slug>-<hex> now
    assert srv.bot_slug("dashboard:member-pike.memory-member-pike-966c8934c92f404b") == "pike"
    assert srv.bot_slug("dashboard:member-sage") == "sage"
    assert srv.bot_slug("dashboard:member-sage-2") == "sage"


def test_old_tools_hidden_and_unknown_transport(world, monkeypatch):  # noqa: F811
    monkeypatch.delenv("TEAM_MODE_FULL", raising=False)
    monkeypatch.delenv("TEAM_MODE_LEGACY", raising=False)
    names = [t["name"] for t in _rpc(world["a"], "x", {"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
                                     monkeypatch)["result"]["tools"]]
    assert names == ["team_room_new", "team_room_join", "team_room_list", "team_room_read", "team_room_wake",
                     "team_room_send"]
    world["as"]("alice")
    with pytest.raises(croom.RoomError, match="bad_transport"):
        croom.new(world["a"], "bob", bot="sage", via="carrier-pigeon")
    assert transport.get(None).name == "kiro-files"
    json.dumps(transport.get("kiro-files").share_command({"folder": "/Team Mode rooms/X", "friend": "bob"}))
