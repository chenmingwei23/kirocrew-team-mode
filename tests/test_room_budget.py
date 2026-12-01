"""Each room has its own token budget; the gateway total stays as the backstop.

* A room that used up its budget wakes nobody, and only that room says so:
  ``test_a_spent_room_stops_alone`` (drop the ``spent`` filter in ``wake._decide`` and
  it fails).
* The owner adds budget in the room and its Bots go on: ``test_add_budget_starts_the_room_again``.
* The gateway total still stops every room: ``test_gateway_total_is_the_backstop``.
"""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

from teamapp import fold, identity, ledger, limits, send, simple, wake  # noqa: E402

T0 = 1_000_000.0
ROOM = 2 * limits.COLD_WAKE_TOKENS


class _Ctx:
    spawn = None


def _two_rooms(root):
    a, b = (identity.register(root, f"chat-{i}", f"lead{i}") for i in range(2))
    g1 = send.open_group(root, a, "Offsite", [a, b], now=T0)["channel_id"]
    g2 = send.open_group(root, a, "Launch", [a, b], now=T0)["channel_id"]
    ledger.append(root, limits.CONTROL, "app/started", "app", {}, now=T0)
    # two cold wakes (one per Bot) spend a room (the owner may only lower the room budget)
    assert limits.set_limits(root, {"room_tokens_est": ROOM})["status"] == "accepted"
    return a, b, g1, g2


def _texts(root, cid):
    return [r["data"].get("text") for r in ledger.read(root, fold.channel_file(cid)) if r["type"] == "message/posted"]


def _woken_for(did, root, lead):
    seqs = [s for (lid, s) in did["dues"] if lid == lead]
    rows = {r["seq"]: r for r in ledger.read(root, fold.member_file(lead))}
    return [sorted(c["channel_id"] for c in rows[s]["data"]["summary"]["channels"]) for s in seqs]


def test_a_spent_room_stops_alone(tmp_path):
    a, b, g1, g2 = _two_rooms(tmp_path)
    send.post(tmp_path, "owner", channel_id=g1, text="@all plan the offsite", now=T0 + 1)
    did = asyncio.run(wake.tick(_Ctx(), tmp_path, now=T0 + 2))
    assert _woken_for(did, tmp_path, a) == [[g1]] and _woken_for(did, tmp_path, b) == [[g1]]
    assert limits.spent_rooms(tmp_path) == {g1}
    assert not limits.stopped(tmp_path)  # only the room, never the gateway
    asyncio.run(wake.tick(_Ctx(), tmp_path, now=T0 + 3))
    assert _texts(tmp_path, g1).count(limits.BUDGET_TEXT) == 1  # once per stop
    assert limits.BUDGET_TEXT not in _texts(tmp_path, g2)
    # the spent room wakes nobody; the other room still does
    send.post(tmp_path, "owner", channel_id=g1, text="still there?", now=T0 + 10)
    send.post(tmp_path, "owner", channel_id=g2, text="launch notes please", now=T0 + 10)
    did = asyncio.run(wake.tick(_Ctx(), tmp_path, now=T0 + 11))
    assert _woken_for(did, tmp_path, b) == [[g2]]
    rows = ledger.read(tmp_path, limits.CONTROL)
    charged = [r["data"]["rooms"] for r in rows if r["type"] == "budget/charged" and r["data"].get("rooms")]
    assert [sorted(c) for c in charged] == [[g1], [g1], [g2], [g2]]  # nothing for g1 once it was spent
    # a charge naming the spent room is refused and writes nothing
    n = len(rows)
    assert limits.charge(tmp_path, "secretary", rooms=[g1]) is False
    assert limits.charge_wake(tmp_path, b, T0 + 12, rooms=[g1]) is False
    assert len(ledger.read(tmp_path, limits.CONTROL)) == n


def test_add_budget_starts_the_room_again(tmp_path):
    a, b, g1, g2 = _two_rooms(tmp_path)
    send.post(tmp_path, "owner", channel_id=g1, text="go", now=T0 + 1)
    asyncio.run(wake.tick(_Ctx(), tmp_path, now=T0 + 2))
    assert simple.room_budget_today(tmp_path, g1, now=T0 + 3)["spent"] is True
    send.post(tmp_path, "owner", channel_id=g1, text="one more thing", now=T0 + 4)
    assert asyncio.run(wake.tick(_Ctx(), tmp_path, now=T0 + 5))["dues"] == []
    res = simple.add_budget(tmp_path, g1)
    assert res["status"] == "accepted" and res["spent"] is False
    assert res["cap"] == 2 * ROOM  # one more room budget on top
    did = asyncio.run(wake.tick(_Ctx(), tmp_path, now=T0 + 6))
    assert _woken_for(did, tmp_path, b) == [[g1]]
    with __import__("pytest").raises(simple.SimpleError):
        simple.add_budget(tmp_path, "G-nope")


def test_a_wake_for_two_rooms_is_split(tmp_path):
    a, b, g1, g2 = _two_rooms(tmp_path)
    limits.set_limits(tmp_path, {})  # back to the default room budget
    assert limits.charge_wake(tmp_path, b, T0, rooms=[g1, g2])
    u = limits.room_usage(ledger.read(tmp_path, limits.CONTROL))
    assert u[g1]["used"] + u[g2]["used"] == limits.COLD_WAKE_TOKENS
    assert u[g1]["cap"] == limits.ROOM_TOKENS_EST


def test_gateway_total_is_the_backstop(tmp_path):
    a, b, g1, g2 = _two_rooms(tmp_path)
    limits.set_limits(tmp_path, {"total_tokens_est": limits.COLD_WAKE_TOKENS - 1})
    send.post(tmp_path, "owner", channel_id=g1, text="go", now=T0 + 1)
    assert asyncio.run(wake.tick(_Ctx(), tmp_path, now=T0 + 2))["dues"] == []
    assert limits.stopped(tmp_path) and limits.stop_reason(tmp_path) == "budget"
    asyncio.run(wake.tick(_Ctx(), tmp_path, now=T0 + 3))
    assert limits.BUDGET_TEXT in _texts(tmp_path, g1) and limits.BUDGET_TEXT in _texts(tmp_path, g2)
    assert simple.budget_today(tmp_path, now=T0 + 4)["stopped"] is True
    # the room's Add budget also starts the gateway again when the backstop held it
    simple.add_budget(tmp_path, g2)
    assert not limits.stopped(tmp_path)
