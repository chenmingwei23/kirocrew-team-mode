"""Extra rules for a group two owners share (``channel/shared`` row, cross-owner phase 1).

Who talks stays the Team Mode RFC model: every Bot reads the group and decides itself
whether and where to answer; an @ wakes the Bot it names. Nothing counts Bot posts:
the room's house rules (``room_rules.py``) tell Bots when to stay quiet, the bar raiser
steps in when a room looks stuck, and token budgets (one per room, one gateway total)
are what stop the spending.

* Markers. A reply whose last line is ``[PASS]`` posts nothing. A reply ending in
  ``[ASK HUMAN]`` is posted without the marker, with "Waiting for <name>." added, and
  then no Bot posts in that group until a person speaks (an answer to an @ still goes
  through). Both markers are cut from every stored and sent text.
* Labels. Who said a message is written by the app (``wake._wrap``: ``speaker=owner|
  other_owner|own_bot|outside_bot``), never read from the text. Square brackets in a
  shared group's text become round ones, so a text cannot forge a label or a marker.
* Another owner's Bot is data: it has no route to a card or a tool here
  (``crossowner`` admits text through ``send.post`` only).
"""

from __future__ import annotations

import re

from . import fold

_PASS = re.compile(r"\[\s*pass\s*\]", re.IGNORECASE)
_ASK = re.compile(r"\[\s*ask\s+human\s*\]", re.IGNORECASE)


def is_shared(rows: list[dict]) -> bool:
    return any(r["type"] == "channel/shared" for r in rows)


def is_person(by: object) -> bool:
    """The hub's owner (``owner``) or the other owner (``peer:P-x``)."""
    return by == fold.OWNER or str(by).startswith("peer:")


def marker(text: str) -> str:
    """``pass`` / ``ask_human`` / ``""`` from the reply's last non-empty line."""
    lines = [l for l in (text or "").strip().splitlines() if l.strip()]
    last = lines[-1].strip() if lines else ""
    if _PASS.fullmatch(last):
        return "pass"
    if _ASK.search(last):
        return "ask_human"
    return ""


def clean(text: str) -> str:
    """Cut both markers everywhere, then turn every square bracket into a round one."""
    text = _ASK.sub("", _PASS.sub("", text or ""))
    return text.replace("[", "(").replace("]", ")").strip()


def waiting(rows: list[dict]) -> bool:
    """True after a Bot's ``[ASK HUMAN]`` with no person's message since."""
    out = False
    for r in rows:
        if r["type"] != "message/posted":
            continue
        if is_person(r["by"]):
            out = False
        elif str(r["by"]).startswith("lead:") and r["data"].get("ask_human"):
            out = True
    return out


#: Bot messages one thread takes in a row with no person speaking in it. Past this, no Bot
#: posts in that thread until a person does (an answer to an @ still goes through, so a task
#: already given can be handed back). Two Bots cannot loop forever.
ROUND_CAP = 12


def rounds(rows: list[dict], thread: str | None) -> int:
    """Bot messages in *thread* (None = the main timeline) since a person last spoke there."""
    n = 0
    for r in rows:
        if r["type"] != "message/posted" or (r["data"].get("thread_id") or None) != (thread or None):
            continue
        if is_person(r["by"]):
            n = 0
        elif str(r["by"]).startswith("lead:"):
            n += 1
    return n


def refusal(rows: list[dict], now: float, thread: str | None = None) -> str:
    """Why a Bot may not post in this shared group now, or ``""``."""
    if waiting(rows):
        return "waiting_for_person"
    if rounds(rows, thread) >= ROUND_CAP:
        return "round_cap"
    return ""
