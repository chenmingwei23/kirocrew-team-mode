import { jsxs, jsx, Fragment } from "react/jsx-runtime";
import { useState, useCallback, useEffect, useRef, useMemo, useLayoutEffect } from "react";
import { useAppApi } from "@kirocrew/app-sdk";
import { Btn, Input } from "@kirocrew/app-sdk/ui";
import { Plus, LogIn, ChevronDown, Check, Copy, X, Square, ExternalLink, ArrowDown, MessageSquare, ArrowUp, CircleCheck, Bot, User, Globe } from "lucide-react";
import { u as useBots } from "./useBots.mjs";
const css = '/* Team Mode one-screen room page. System font; every colour reads a host theme token, so\n   light and dark both work. Classes are prefixed rr- so nothing leaks into the host. */\n.rr { display: flex; flex-direction: column; flex: 1; height: 100%; min-height: 0; position: relative;\n  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; font-size: 14px; color: var(--text); background: var(--bg); }\n.rr * { box-sizing: border-box; }\n.rr button, .rr textarea, .rr select, .rr input { font-family: inherit; }\n.rr-grid { flex: 1; min-height: 0; display: flex; }\n.rr-spacer { flex: 1; }\n.rr-row { display: flex; align-items: center; gap: 8px; }\n.rr-muted { color: var(--muted); font-size: 12px; }\n.rr-empty { margin: auto; color: var(--muted); padding: 24px; }\n.rr-err { color: var(--danger-text, var(--danger)); font-size: 12.5px; }\n.rr-x { display: grid; place-items: center; width: 24px; height: 24px; border: 0; border-radius: var(--radius-sm); background: none; color: var(--muted); cursor: pointer; }\n.rr-x:hover { background: var(--bg-hover); color: var(--text); }\n\n/* left */\n.rr-rail { width: 240px; flex-shrink: 0; display: flex; flex-direction: column; border-right: 1px solid var(--border); }\n.rr-rooms { flex: 1; overflow-y: auto; padding: 10px 8px; display: flex; flex-direction: column; gap: 2px; }\n.rr-room { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 10px; border: 0; border-radius: var(--radius-md);\n  background: none; color: var(--text); text-align: left; cursor: pointer; font-size: 14px; }\n.rr-room:hover { background: var(--bg-hover); }\n.rr-room[aria-current="true"] { background: var(--accent-subtle); color: var(--text-strong); font-weight: 600; }\n.rr-room-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.rr-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--accent); flex-shrink: 0; }\n.rr-rail-acts { padding: 10px; border-top: 1px solid var(--border); display: flex; flex-direction: column; gap: 6px; }\n.rr-rail-acts > button { justify-content: center; }\n.rr-form { display: flex; flex-direction: column; gap: 8px; padding: 10px; margin-bottom: 4px; border: 1px solid var(--border);\n  border-radius: var(--radius-md); background: var(--bg-elevated); }\n.rr-form > button { justify-content: center; }\n.rr-select { padding: 7px 8px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--bg); color: var(--text); font-size: 13px; }\n\n/* middle */\n.rr-main { flex: 1; min-width: 0; display: flex; flex-direction: column; position: relative; }\n.rr-head { display: flex; align-items: center; gap: 10px; padding: 8px 14px; min-height: 50px; border-bottom: 1px solid var(--border); }\n.rr-title { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; border: 1px solid transparent; border-radius: var(--radius-sm);\n  background: none; color: var(--text-strong); font-size: 15px; font-weight: 600; cursor: pointer; }\n.rr-title:hover, .rr-title[aria-expanded="true"] { border-color: var(--border); background: var(--bg-hover); }\n.rr-heads { display: inline-flex; gap: 4px; }\n.rr-code { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border: 1px solid var(--border); border-radius: var(--radius-md);\n  background: var(--bg-elevated); color: var(--muted); font-size: 12px; cursor: pointer; }\n.rr-code:hover { border-color: var(--border-strong); color: var(--text); }\n.rr-code b { color: var(--text-strong); font-family: ui-monospace, monospace; letter-spacing: .06em; }\n\n.rr-av-wrap { position: relative; display: inline-flex; flex-shrink: 0; align-self: flex-start; height: 28px; }\n.rr-av { width: 28px; height: 28px; display: grid; place-items: center; border: 1px solid var(--border); color: var(--muted); background: var(--bg-elevated); }\n.rr-av.is-person { border-radius: 50%; }\n.rr-av.is-bot { border-radius: var(--radius-sm); color: var(--accent); }\n.rr-theirs { position: absolute; right: -4px; bottom: -4px; width: 14px; height: 14px; border-radius: 50%; display: grid; place-items: center;\n  background: var(--warn); color: var(--bg); box-shadow: 0 0 0 2px var(--bg); }\n\n.rr-banner { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; padding: 8px 14px; font-size: 13px; border-bottom: 1px solid var(--border);\n  background: var(--danger-subtle); color: var(--danger-text, var(--danger)); }\n.rr-banner.is-warn { background: var(--warn-subtle); color: var(--text); }\n.rr-banner.is-quiet { background: var(--bg-elevated); color: var(--muted); }\n.rr-link { display: inline-flex; align-items: center; gap: 4px; color: var(--accent); }\n.rr-cmd { font-family: ui-monospace, monospace; font-size: 12px; user-select: all; color: var(--text); }\n\n.rr-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 10px 0; }\n.rr-msg { display: flex; gap: 10px; padding: 6px 16px; }\n.rr-msg:hover, .rr-msg.is-active { background: var(--bg-hover); }\n.rr-msg-body { min-width: 0; flex: 1; }\n.rr-msg-head { display: flex; align-items: baseline; gap: 6px; color: var(--text-strong); }\n.rr-tag { font-size: 10.5px; font-weight: 600; padding: 0 5px; border-radius: 4px; background: var(--accent-subtle); color: var(--accent); }\n.rr-text { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.45; margin-top: 2px; }\n.rr-at { color: var(--accent); font-weight: 600; }\n.rr-file { display: inline-flex; align-items: center; gap: 4px; margin: 6px 6px 0 0; padding: 3px 8px; border: 1px solid var(--border);\n  border-radius: var(--radius-sm); font-size: 12.5px; color: var(--text); text-decoration: none; background: var(--bg-elevated); }\n.rr-replies { display: inline-flex; align-items: center; gap: 4px; margin-top: 4px; padding: 0; border: 0; background: none;\n  color: var(--accent); font-size: 12px; cursor: pointer; }\n.rr-replies.is-quiet { color: var(--muted); visibility: hidden; }\n.rr-msg:hover .rr-replies.is-quiet, .rr-replies.is-quiet:focus-visible { visibility: visible; }\n\n.rr-composer { padding: 8px 14px 10px; }\n.rr-box { display: flex; align-items: flex-end; gap: 8px; padding: 6px 6px 6px 12px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--bg-elevated); }\n.rr-box:focus-within { border-color: var(--accent); }\n.rr-box textarea { flex: 1; resize: none; border: 0; outline: none; background: none; color: var(--text); font-size: 14px; padding: 5px 0; max-height: 160px; }\n.rr-send { width: 30px; height: 30px; display: grid; place-items: center; border: 0; border-radius: var(--radius-sm); background: var(--accent); color: var(--accent-fg); cursor: pointer; }\n.rr-send:disabled { background: var(--bg-hover); color: var(--muted); cursor: default; }\n\n.rr-progress { display: flex; gap: 6px; padding: 8px 14px; border-top: 1px solid var(--border); overflow-x: auto; scrollbar-width: thin; }\n.rr-chip { display: inline-flex; align-items: center; gap: 6px; max-width: 280px; flex-shrink: 0; padding: 4px 10px; border: 1px solid var(--border);\n  border-radius: 999px; background: var(--bg-elevated); color: var(--text); font-size: 12.5px; cursor: pointer; }\n.rr-chip:hover { border-color: var(--border-strong); }\n.rr-chip b { white-space: nowrap; }\n.rr-chip-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); }\n.rr-chip.is-you { border-color: var(--danger); background: var(--danger-subtle); }\n.rr-chip.is-you b { color: var(--danger-text, var(--danger)); }\n.rr-chip.is-work b { color: var(--accent); }\n.rr-chip.is-wait b { color: var(--warn-text, var(--warn)); }\n.rr-chip.is-done b { color: var(--ok-text, var(--ok)); }\n\n/* right */\n.rr-thread { width: 360px; flex-shrink: 0; display: flex; flex-direction: column; border-left: 1px solid var(--border); background: var(--bg); }\n.rr-thread-head { padding: 10px 14px; min-height: 50px; border-bottom: 1px solid var(--border); }\n.rr-sep { margin: 6px 16px; padding-top: 6px; border-top: 1px solid var(--border); color: var(--muted); font-size: 12px; }\n\n/* settings */\n.rr-menu { position: absolute; top: 46px; left: 12px; z-index: 5; width: 360px; display: flex; flex-direction: column; gap: 10px; padding: 14px;\n  border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--bg-elevated); box-shadow: var(--shadow-lg); }\n.rr-label { font-weight: 600; font-size: 13px; }\n.rr-rules { width: 100%; resize: vertical; padding: 8px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg); color: var(--text); font-size: 13px; }\n.rr-off { color: var(--muted); font-size: 13px; }\n.rr-soon { font-size: 11px; padding: 1px 6px; border-radius: 999px; background: var(--bg-hover); color: var(--muted); }\n\n.rr-toast { position: absolute; bottom: 12px; left: 50%; transform: translateX(-50%); padding: 8px 14px; border-radius: var(--radius-md);\n  background: var(--danger-subtle); color: var(--danger-text, var(--danger)); font-size: 13px; }\n.rr-chip.is-done svg { color: var(--ok-text, var(--ok)); }\n\n/* paged lists (round 2): only a window of pages is in the DOM */\n.rr-scroll-wrap { flex: 1; min-height: 0; position: relative; display: flex; flex-direction: column; }\n.rr-more { padding: 8px 16px; color: var(--muted); font-size: 12px; text-align: center; }\n.rr-jump { position: absolute; right: 16px; bottom: 10px; display: inline-flex; align-items: center; gap: 4px; padding: 5px 12px;\n  border: 1px solid var(--border); border-radius: 999px; background: var(--bg-elevated); color: var(--accent); font-size: 12.5px;\n  cursor: pointer; box-shadow: var(--shadow-sm); }\n.rr-thread-root { max-height: 40%; overflow-y: auto; padding-top: 8px; }\n.rr-msg-head .rr-replies.is-quiet { margin: 0 0 0 auto; }\n';
const REASON = {
  bad_friend: "Type your friend's alias, like bob.",
  self_friend: "Type your friend's alias, not your own.",
  bad_code: "A room code looks like K7Q-29M.",
  no_such_room: "No room with that code is shared with you yet.",
  own_room: "You made this room. It is already on your list.",
  pick_a_bot: "Pick one of your Bots first.",
  not_signed_in: "Sign in first: run kiro-cli login in a terminal.",
  kiro_files_missing: "Install the kiro-files command first.",
  not_your_room: "Only the person who made the room can do that.",
  stopped: "All Bots are stopped. Resume them first.",
  round_cap: "This thread hit its round limit.",
  budget_spent: "This room's budget is used up. Add budget first.",
  text_too_long: "That message is too long.",
  empty_text: "Type something first."
};
function errorWords(err) {
  let body = null;
  try {
    body = typeof err?.body === "string" ? JSON.parse(err.body) : err?.body;
  } catch {
  }
  if (body?.advice) return body.advice;
  const reason = body?.reason || (String(err?.message || "").match(/"reason"\s*:\s*"([a-z_]+)"/) || [])[1] || "";
  return REASON[reason] || "That did not work. Try again.";
}
function threadKey(m) {
  const t = m?.thread || m?.parent || null;
  return t && t !== m.id ? t : null;
}
function memberOf(room, id) {
  const m = (room?.members || []).find((x) => x.id === id);
  if (m) return m;
  const [owner, slug] = String(id || "").split("/");
  return slug ? { id, kind: "bot", name: slug, owner, mine: false } : { id, kind: "person", name: owner || "Someone", mine: false };
}
function whoLine(m) {
  return m.kind === "bot" ? `${m.name} · ${m.owner}'s Bot` : m.name;
}
function chips(board, room) {
  const name = (id) => memberOf(room, id).name;
  const out = (board?.needs_you || []).map((n) => ({
    id: `you-${n.id}`,
    thread: threadKey(n) || n.id,
    stage: "you",
    label: "Needs you",
    text: n.text,
    ts: n.ts
  }));
  for (const r of board?.rows || []) {
    let stage = "open";
    let label = `Asked ${(r.to || []).map(name).join(", ")}`;
    if (r.state === "done") {
      stage = "done";
      label = "Done";
    } else if (r.state === "working") {
      stage = "work";
      label = `${(r.to || []).map(name).join(", ")} working`;
    } else if (r.state === "waiting" || r.state === "open" && r.waiting_on) {
      stage = "wait";
      label = r.waiting_on === "a person" ? "Waiting on a person" : `Waiting on ${r.waiting_on ? name(r.waiting_on) : "someone"}`;
    }
    out.push({ id: r.id, thread: r.thread || r.id, stage, label, text: r.ask, ts: r.updated });
  }
  return out;
}
function mentionParts(text, room) {
  const names = new Set((room?.members || []).map((m) => m.name.toLowerCase()));
  const out = [];
  let last = 0;
  for (const hit of String(text || "").matchAll(/@([\w.-]+)/g)) {
    if (!names.has(hit[1].toLowerCase())) continue;
    if (hit.index > last) out.push({ t: text.slice(last, hit.index) });
    out.push({ at: hit[0] });
    last = hit.index + hit[0].length;
  }
  if (last < String(text || "").length) out.push({ t: text.slice(last) });
  return out;
}
function clock(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
const PAGE = 50;
const MAX_PAGES = 3;
function empty() {
  return { pages: [], lo: 0, hi: -1, done: false, unseen: 0, ids: /* @__PURE__ */ new Set() };
}
function first(items, before) {
  return addNewest(empty(), items, before);
}
function addNewest(s, items, before) {
  const ids = new Set(s.ids);
  const page = { items: [], before: before ?? null };
  for (const m of items || []) if (!ids.has(m.id)) {
    ids.add(m.id);
    page.items.push(m);
  }
  const pages = [...s.pages, page];
  const hi = pages.length - 1;
  return { ...s, pages, ids, hi, lo: Math.max(0, hi - MAX_PAGES + 1), done: before == null };
}
function olderCursor(s) {
  return s.done || !s.pages.length ? null : s.pages[0].before;
}
function addOlder(s, items, before) {
  const ids = new Set(s.ids);
  const kept = (items || []).filter((m) => !ids.has(m.id) && ids.add(m.id));
  const pages = [{ items: kept, before: before ?? null }, ...s.pages];
  return { ...s, pages, ids, lo: 0, hi: Math.min(s.hi + 1, MAX_PAGES - 1), done: before == null };
}
function canUp(s) {
  return s.lo > 0;
}
function up(s) {
  if (!canUp(s)) return s;
  const lo = s.lo - 1;
  return { ...s, lo, hi: Math.min(s.hi, lo + MAX_PAGES - 1) };
}
function canDown(s) {
  return s.hi < s.pages.length - 1;
}
function down(s) {
  if (!canDown(s)) return s;
  const hi = s.hi + 1;
  return { ...s, hi, lo: Math.max(s.lo, hi - MAX_PAGES + 1), unseen: hi === s.pages.length - 1 ? 0 : s.unseen };
}
function bottom(s) {
  const hi = s.pages.length - 1;
  return { ...s, hi, lo: Math.max(0, hi - MAX_PAGES + 1), unseen: 0 };
}
function addLive(s, items) {
  if (!s.pages.length) return s;
  const ids = new Set(s.ids);
  const fresh = [];
  const known = /* @__PURE__ */ new Map();
  for (const m of items || []) {
    if (ids.has(m.id)) known.set(m.id, m);
    else {
      ids.add(m.id);
      fresh.push(m);
    }
  }
  let pages = s.pages;
  if (known.size) {
    pages = pages.map((p) => p.items.some((m) => known.has(m.id)) ? { ...p, items: p.items.map((m) => known.has(m.id) ? { ...m, replies: known.get(m.id).replies, result: known.get(m.id).result } : m) } : p);
  }
  if (!fresh.length) return { ...s, pages };
  const atBottom = s.hi === pages.length - 1;
  pages = [...pages];
  let last = { ...pages[pages.length - 1], items: [...pages[pages.length - 1].items] };
  pages[pages.length - 1] = last;
  for (const m of fresh) {
    if (last.items.length >= PAGE) {
      last = { items: [], before: null };
      pages.push(last);
    }
    last.items.push(m);
  }
  const out = { ...s, pages, ids };
  if (!atBottom) return { ...out, unseen: s.unseen + fresh.length };
  return { ...out, hi: pages.length - 1, lo: Math.max(s.lo, pages.length - MAX_PAGES) };
}
function countReplies(s, replies) {
  const seen = new Set(s.replied || []);
  const add = /* @__PURE__ */ new Map();
  for (const r of replies || []) {
    if (seen.has(r.id) || !s.ids.has(r.root)) continue;
    seen.add(r.id);
    add.set(r.root, (add.get(r.root) || 0) + 1);
  }
  if (!add.size) return s;
  const pages = s.pages.map((p) => p.items.some((m) => add.has(m.id)) ? { ...p, items: p.items.map((m) => add.has(m.id) ? { ...m, replies: (m.replies || 0) + add.get(m.id) } : m) } : p);
  return { ...s, pages, replied: seen };
}
function find(s, id) {
  if (!s || !s.ids.has(id)) return null;
  for (const p of s.pages) for (const m of p.items) if (m.id === id) return m;
  return null;
}
function shown(s) {
  const out = [];
  for (let i = s.lo; i <= s.hi; i += 1) out.push(...s.pages[i].items);
  return out;
}
const BASE = "/api/apps/team-mode";
const ROOMS_MS = 3e3;
const ROOM_MS = 2e3;
function usePoll(fn, ms, deps) {
  useEffect(() => {
    let live = true;
    const tick = () => {
      if (live && !document.hidden) fn();
    };
    tick();
    const id = setInterval(tick, ms);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, deps);
}
function RemoteApp() {
  const api = useAppApi();
  const [view, setView] = useState(null);
  const [error, setError] = useState("");
  const [current, setCurrent] = useState(null);
  const load = useCallback(async () => {
    try {
      setView(await api.get(`${BASE}/rooms`));
      setError("");
    } catch (e) {
      setError(errorWords(e));
    }
  }, [api]);
  usePoll(load, ROOMS_MS, [load]);
  const rooms = view?.rooms || [];
  const room = rooms.find((r) => r.code === current) || null;
  useEffect(() => {
    if (!room && rooms.length) setCurrent(rooms[0].code);
  }, [room, rooms]);
  return /* @__PURE__ */ jsxs("div", { className: "rr", "data-testid": "rr-page", children: [
    /* @__PURE__ */ jsx("style", { children: css }),
    !view ? /* @__PURE__ */ jsx("div", { className: "rr-empty", children: error || "Loading…" }) : /* @__PURE__ */ jsxs("div", { className: "rr-grid", children: [
      /* @__PURE__ */ jsx(Rail, { rooms, current, pick: setCurrent, api, reload: load, slack: view?.slack }),
      room ? /* @__PURE__ */ jsx(RoomView, { room, me: view.me, stopped: view.stopped, api, reload: load }, room.code) : /* @__PURE__ */ jsx("main", { className: "rr-main", children: /* @__PURE__ */ jsx("div", { className: "rr-empty", "data-testid": "rr-none", children: "No rooms yet." }) })
    ] }),
    view && error && /* @__PURE__ */ jsx("div", { className: "rr-toast", role: "alert", children: error })
  ] });
}
function Rail({ rooms, current, pick, api, reload, slack }) {
  const [form, setForm] = useState("");
  const done = async (r) => {
    setForm("");
    await reload();
    if (r?.code) pick(r.code);
  };
  return /* @__PURE__ */ jsxs("nav", { className: "rr-rail", "aria-label": "Rooms", children: [
    /* @__PURE__ */ jsx("div", { className: "rr-rooms", children: rooms.map((r) => /* @__PURE__ */ jsxs("button", { type: "button", className: "rr-room", "aria-current": r.code === current, onClick: () => pick(r.code), "data-testid": "rr-room", children: [
      /* @__PURE__ */ jsx("span", { className: "rr-room-name", children: r.title }),
      r.unread > 0 && r.code !== current && /* @__PURE__ */ jsx("span", { className: "rr-dot", role: "img", "aria-label": "New messages", "data-testid": "rr-unread" })
    ] }, r.code)) }),
    /* @__PURE__ */ jsxs("div", { className: "rr-rail-acts", children: [
      form === "new" && /* @__PURE__ */ jsx(RoomForm, { kind: "new", api, slack, onDone: done, onClose: () => setForm("") }),
      form === "join" && /* @__PURE__ */ jsx(RoomForm, { kind: "join", api, onDone: done, onClose: () => setForm("") }),
      /* @__PURE__ */ jsxs(Btn, { primary: true, onClick: () => setForm(form === "new" ? "" : "new"), "aria-expanded": form === "new", "data-testid": "rr-new", children: [
        /* @__PURE__ */ jsx(Plus, { size: 14 }),
        "New room"
      ] }),
      /* @__PURE__ */ jsxs(Btn, { onClick: () => setForm(form === "join" ? "" : "join"), "aria-expanded": form === "join", "data-testid": "rr-join", children: [
        /* @__PURE__ */ jsx(LogIn, { size: 14 }),
        "Join room"
      ] })
    ] })
  ] });
}
function RoomForm({ kind, api, slack, onDone, onClose }) {
  const { bots } = useBots(api);
  const [text, setText] = useState("");
  const [via, setVia] = useState("kiro-files");
  const [bot, setBot] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const usable = (bots || []).filter((b) => b.slot_key);
  useEffect(() => {
    if (!bot && usable.length) setBot(usable[0].slug);
  }, [bot, usable]);
  const isNew = kind === "new";
  const go = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const r = isNew ? await api.post(`${BASE}/rooms`, { friend: text.trim(), bot, transport: via }) : await api.post(`${BASE}/rooms/join`, { code: text.trim(), bot });
      onDone(r);
    } catch (ex) {
      setErr(errorWords(ex));
    } finally {
      setBusy(false);
    }
  };
  return /* @__PURE__ */ jsxs("form", { className: "rr-form", onSubmit: go, "data-testid": `rr-form-${kind}`, children: [
    /* @__PURE__ */ jsxs("div", { className: "rr-row", children: [
      /* @__PURE__ */ jsx("b", { children: isNew ? "New room" : "Join room" }),
      /* @__PURE__ */ jsx("span", { className: "rr-spacer" }),
      /* @__PURE__ */ jsx("button", { type: "button", className: "rr-x", "aria-label": "Close", onClick: onClose, children: /* @__PURE__ */ jsx(X, { size: 14 }) })
    ] }),
    /* @__PURE__ */ jsx(
      Input,
      {
        value: text,
        onChange: (e) => setText(e.target.value),
        autoFocus: true,
        placeholder: isNew ? "Friend's alias" : "Room code",
        "aria-label": isNew ? "Friend's alias" : "Room code",
        "data-testid": "rr-form-text"
      }
    ),
    bots && !usable.length ? /* @__PURE__ */ jsx("div", { className: "rr-err", children: "You have no Bots yet." }) : /* @__PURE__ */ jsx("select", { className: "rr-select", value: bot, onChange: (e) => setBot(e.target.value), "aria-label": "Your Bot", "data-testid": "rr-form-bot", children: usable.map((b) => /* @__PURE__ */ jsx("option", { value: b.slug, children: b.name }, b.slug)) }),
    isNew && /* @__PURE__ */ jsxs("select", { className: "rr-select", value: via, onChange: (e) => setVia(e.target.value), "aria-label": "Where the room lives", "data-testid": "rr-form-via", children: [
      /* @__PURE__ */ jsx("option", { value: "kiro-files", children: "Kiro Files" }),
      /* @__PURE__ */ jsx("option", { value: "slack", disabled: !slack?.ready, children: slack?.ready ? "Slack" : "Slack (set a Slack token first, see HOWTO)" })
    ] }),
    err && /* @__PURE__ */ jsx("div", { className: "rr-err", role: "alert", "data-testid": "rr-form-err", children: err }),
    /* @__PURE__ */ jsx(Btn, { primary: true, type: "submit", disabled: busy || !text.trim() || !bot, "data-testid": "rr-form-go", children: isNew ? "New room" : "Join room" })
  ] });
}
function listPath(code, thread) {
  const room = `${BASE}/rooms/${encodeURIComponent(code)}`;
  return thread ? `${room}/threads/${encodeURIComponent(thread)}` : `${room}/messages`;
}
async function fetchPage(api, code, { thread, before, after } = {}) {
  const q = new URLSearchParams({ limit: String(PAGE) });
  if (before != null) q.set("before", String(before));
  if (after != null) q.set("after", String(after));
  const r = await api.get(`${listPath(code, thread)}?${q}`);
  return { items: r.messages || [], before: r.older ?? null, newer: r.newer ?? null, more: !!r.more_newer };
}
async function fetchNewer(api, code, thread, after) {
  const items = [];
  let at = after;
  for (let i = 0; i < 4; i += 1) {
    const p = await fetchPage(api, code, { thread, after: at });
    items.push(...p.items);
    at = p.newer ?? at;
    if (!p.more) break;
  }
  return { items, newer: at };
}
function usePaged(api, code, thread) {
  const [list, setList] = useState(null);
  const loading = useRef(false);
  const newer = useRef(null);
  useEffect(() => {
    let live = true;
    setList(null);
    newer.current = null;
    if (thread === void 0) return void 0;
    fetchPage(api, code, { thread }).then((p) => {
      if (!live) return;
      newer.current = p.newer;
      setList(first(p.items, p.before));
    }).catch(() => {
      if (live) setList(first([], null));
    });
    return () => {
      live = false;
    };
  }, [api, code, thread]);
  const poll = useCallback(async () => {
    if (thread === void 0 || newer.current == null) return [];
    const at = newer.current;
    const r = await fetchNewer(api, code, thread, at);
    if (newer.current !== at) return [];
    newer.current = r.newer;
    if (r.items.length) setList((s) => s ? addLive(s, r.items) : s);
    return r.items;
  }, [api, code, thread]);
  const refresh = useCallback(async () => {
    if (thread === void 0) return;
    const p = await fetchPage(api, code, { thread });
    setList((s) => s ? addLive(s, p.items) : s);
  }, [api, code, thread]);
  const older = useCallback(async () => {
    const before = list && olderCursor(list);
    if (!before || loading.current) return;
    loading.current = true;
    try {
      const p = await fetchPage(api, code, { thread, before });
      setList((s) => s && olderCursor(s) === before ? addOlder(s, p.items, p.before) : s);
    } catch {
    } finally {
      loading.current = false;
    }
  }, [api, code, thread, list]);
  return { list, setList, older, poll, refresh };
}
const REFRESH_EVERY = 5;
function useRoom(api, code, thread, me) {
  const main = usePaged(api, code, null);
  const side = usePaged(api, code, thread || void 0);
  const [board, setBoard] = useState(null);
  const tick = useRef(0);
  const load = useCallback(async () => {
    try {
      const b = api.get(`${BASE}/rooms/${encodeURIComponent(code)}/board`);
      tick.current += 1;
      await (tick.current % REFRESH_EVERY === 0 ? main.refresh() : main.poll());
      const got = await side.poll();
      const replies = got.filter(threadKey).map((m) => ({ id: m.id, root: threadKey(m) }));
      if (replies.length) main.setList((s) => s ? countReplies(s, replies) : s);
      setBoard(await b);
    } catch {
    }
  }, [api, code, main.poll, main.refresh, side.poll]);
  usePoll(load, ROOM_MS, [load]);
  const add = useCallback((r, text) => {
    if (!r?.id) return;
    const t = r.thread && r.thread !== r.id ? r.thread : null;
    const m = { id: r.id, thread: t, by: me, ts: Date.now(), text, mentions: [], replies: 0 };
    if (t) {
      side.setList((s) => s && thread === t ? addLive(s, [m]) : s);
      main.setList((s) => s ? countReplies(s, [{ id: m.id, root: t }]) : s);
    } else main.setList((s) => s ? addLive(s, [m]) : s);
  }, [me, thread]);
  return { main, side, board, load, add };
}
function RoomView({ room, me, stopped, api, reload }) {
  const [thread, setThread] = useState(null);
  const { main, side, board, load, add } = useRoom(api, room.code, thread, me);
  useEffect(() => {
    if (room.unread > 0) api.post(`${BASE}/rooms/${encodeURIComponent(room.code)}/read`, {}).catch(() => {
    });
  }, [api, room.code, room.unread]);
  const [menu, setMenu] = useState(false);
  const [copied, setCopied] = useState(false);
  const readOnly = room.state === "removed";
  const copy = () => navigator.clipboard?.writeText(room.code).then(() => {
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }).catch(() => {
  });
  const openThread = setThread;
  const send = async (text, root) => {
    add(await api.post(`${BASE}/rooms/${encodeURIComponent(room.code)}/messages`, root ? { text, thread: root } : { text }), text);
    load();
  };
  return /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsxs("main", { className: "rr-main", children: [
      /* @__PURE__ */ jsxs("header", { className: "rr-head", children: [
        /* @__PURE__ */ jsxs("button", { type: "button", className: "rr-title", "aria-expanded": menu, "aria-haspopup": "dialog", onClick: () => setMenu(!menu), "data-testid": "rr-title", children: [
          room.title,
          /* @__PURE__ */ jsx(ChevronDown, { size: 14 })
        ] }),
        /* @__PURE__ */ jsx(Heads, { room }),
        /* @__PURE__ */ jsx("span", { className: "rr-spacer" }),
        /* @__PURE__ */ jsxs("button", { type: "button", className: "rr-code", onClick: copy, title: "Copy the room code", "data-testid": "rr-code", children: [
          "Room code ",
          /* @__PURE__ */ jsx("b", { children: room.code }),
          copied ? /* @__PURE__ */ jsx(Check, { size: 13 }) : /* @__PURE__ */ jsx(Copy, { size: 13 })
        ] })
      ] }),
      menu && /* @__PURE__ */ jsx(Settings, { room, stopped, api, reload, onClose: () => setMenu(false) }),
      (stopped || room.stopped_by) && /* @__PURE__ */ jsx("div", { className: "rr-banner", "data-testid": "rr-stopped", children: room.stopped_by ? `${room.stopped_by} stopped all Bots.` : "All Bots are stopped." }),
      room.state === "waiting_share" && /* @__PURE__ */ jsx(ShareStep, { room }),
      room.state === "waiting_friend" && /* @__PURE__ */ jsxs("div", { className: "rr-banner is-quiet", "data-testid": "rr-waiting", children: [
        "Waiting for ",
        room.friend,
        " to join."
      ] }),
      /* @__PURE__ */ jsx(
        Paged,
        {
          paged: main,
          testid: "rr-messages",
          empty: "No messages yet.",
          row: (m) => /* @__PURE__ */ jsx(Message, { m, room, onThread: setThread, active: m.id === thread }, m.id)
        }
      ),
      /* @__PURE__ */ jsx(Composer, { disabled: readOnly, onSend: (t) => send(t), placeholder: "Message. Type @ to call a Bot." }),
      /* @__PURE__ */ jsx(Progress, { board, room, onOpen: openThread })
    ] }),
    thread && /* @__PURE__ */ jsx(
      Thread,
      {
        rootId: thread,
        root: find(main.list, thread) || find(side.list, thread),
        paged: side,
        room,
        disabled: readOnly,
        onSend: (t) => send(t, thread),
        onClose: () => setThread(null)
      },
      thread
    )
  ] });
}
function Avatar({ m }) {
  return /* @__PURE__ */ jsxs("span", { className: "rr-av-wrap", title: whoLine(m), children: [
    /* @__PURE__ */ jsx("span", { className: `rr-av ${m.kind === "bot" ? "is-bot" : "is-person"}`, children: m.kind === "bot" ? /* @__PURE__ */ jsx(Bot, { size: 14 }) : /* @__PURE__ */ jsx(User, { size: 14 }) }),
    m.kind === "bot" && m.mine === false && /* @__PURE__ */ jsx("span", { className: "rr-theirs", role: "img", "aria-label": `From ${m.owner}'s crew`, "data-testid": "rr-theirs", children: /* @__PURE__ */ jsx(Globe, { size: 9 }) })
  ] });
}
function Heads({ room }) {
  return /* @__PURE__ */ jsx("span", { className: "rr-heads", "data-testid": "rr-heads", children: (room.members || []).map((m) => /* @__PURE__ */ jsx(Avatar, { m }, m.id)) });
}
function ShareStep({ room }) {
  return /* @__PURE__ */ jsxs("div", { className: "rr-banner is-warn", "data-testid": "rr-share", children: [
    /* @__PURE__ */ jsxs("span", { children: [
      "Share this room with ",
      /* @__PURE__ */ jsx("b", { children: room.friend }),
      " in ",
      room.transport === "slack" ? "Slack" : "Kiro Files",
      ", then send them the room code."
    ] }),
    room.doc_url && /* @__PURE__ */ jsxs("a", { className: "rr-link", href: room.doc_url, target: "_blank", rel: "noreferrer", children: [
      "Open in ",
      room.transport === "slack" ? "Slack" : "Kiro Files",
      " ",
      /* @__PURE__ */ jsx(ExternalLink, { size: 12 })
    ] }),
    room.share_command && /* @__PURE__ */ jsx("code", { className: "rr-cmd", children: room.share_command })
  ] });
}
function Text({ text, room }) {
  return /* @__PURE__ */ jsx("div", { className: "rr-text", children: mentionParts(text, room).map((p, i) => p.at ? /* @__PURE__ */ jsx("b", { className: "rr-at", children: p.at }, i) : /* @__PURE__ */ jsx("span", { children: p.t }, i)) });
}
function Message({ m, room, onThread, active }) {
  const who = memberOf(room, m.by);
  return /* @__PURE__ */ jsxs("div", { className: `rr-msg ${active ? "is-active" : ""}`, "data-testid": "rr-msg", children: [
    /* @__PURE__ */ jsx(Avatar, { m: who }),
    /* @__PURE__ */ jsxs("div", { className: "rr-msg-body", children: [
      /* @__PURE__ */ jsxs("div", { className: "rr-msg-head", children: [
        /* @__PURE__ */ jsx("b", { children: who.name }),
        who.kind === "bot" && /* @__PURE__ */ jsx("span", { className: "rr-tag", children: "Bot" }),
        who.kind === "bot" && /* @__PURE__ */ jsx("span", { className: "rr-muted", children: who.owner }),
        /* @__PURE__ */ jsx("span", { className: "rr-muted", children: clock(m.ts) }),
        onThread && !(m.replies > 0) && /* @__PURE__ */ jsxs("button", { type: "button", className: "rr-replies is-quiet", onClick: () => onThread(m.id), children: [
          /* @__PURE__ */ jsx(MessageSquare, { size: 12 }),
          "Reply"
        ] })
      ] }),
      /* @__PURE__ */ jsx(Text, { text: m.text, room }),
      m.files?.map((f) => /* @__PURE__ */ jsxs("a", { className: "rr-file", href: f.url, target: "_blank", rel: "noreferrer", children: [
        f.name,
        /* @__PURE__ */ jsx(ExternalLink, { size: 11 })
      ] }, f.url)),
      onThread && m.replies > 0 && /* @__PURE__ */ jsxs("button", { type: "button", className: "rr-replies", onClick: () => onThread(m.id), "data-testid": "rr-replies", children: [
        /* @__PURE__ */ jsx(MessageSquare, { size: 12 }),
        m.replies,
        " ",
        m.replies === 1 ? "reply" : "replies"
      ] })
    ] })
  ] });
}
const EDGE = 400;
function Paged({ paged, row, testid, empty: none, hide }) {
  const { list, setList, older } = paged;
  const ref = useRef(null);
  const anchor = useRef(null);
  const stick = useRef(true);
  const moving = useRef(false);
  const items = useMemo(() => list ? shown(list).filter((m) => m.id !== hide) : [], [list, hide]);
  const save = () => {
    const el = ref.current;
    if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 4 && !canDown(list);
    for (const c of el.children) {
      if (c.offsetTop + c.offsetHeight > el.scrollTop) {
        anchor.current = { id: c.dataset.id, top: c.offsetTop - el.scrollTop };
        break;
      }
    }
  };
  useLayoutEffect(() => {
    const el = ref.current;
    moving.current = false;
    if (!el || !list) return;
    if (stick.current) {
      el.scrollTop = el.scrollHeight;
      return;
    }
    const a = anchor.current && el.querySelector(`[data-id="${CSS.escape(anchor.current.id)}"]`);
    if (a) el.scrollTop = a.offsetTop - anchor.current.top;
  }, [items]);
  const onScroll = () => {
    const el = ref.current;
    if (!el || !list || moving.current) {
      save();
      return;
    }
    save();
    if (el.scrollTop < EDGE) {
      if (canUp(list)) {
        moving.current = true;
        setList(up);
      } else if (olderCursor(list)) older();
    } else if (el.scrollHeight - el.scrollTop - el.clientHeight < EDGE && canDown(list)) {
      moving.current = true;
      setList(down);
    }
  };
  const jump = () => {
    stick.current = true;
    setList(bottom);
  };
  return /* @__PURE__ */ jsxs("div", { className: "rr-scroll-wrap", children: [
    /* @__PURE__ */ jsxs("div", { className: "rr-scroll", ref, onScroll, "data-testid": testid, "data-pages": list ? list.hi - list.lo + 1 : 0, children: [
      list && olderCursor(list) && list.lo === 0 && /* @__PURE__ */ jsx("div", { className: "rr-more", "data-id": "__more", children: "Loading earlier messages…" }),
      list && !items.length && /* @__PURE__ */ jsx("div", { className: "rr-empty", "data-id": "__none", children: none }),
      items.map((m) => /* @__PURE__ */ jsx("div", { "data-id": m.id, children: row(m) }, m.id))
    ] }),
    list && (list.unseen > 0 || canDown(list)) && /* @__PURE__ */ jsxs("button", { type: "button", className: "rr-jump", onClick: jump, "data-testid": "rr-jump", children: [
      /* @__PURE__ */ jsx(ArrowDown, { size: 14 }),
      list.unseen > 0 ? `${list.unseen} new` : "Latest"
    ] })
  ] });
}
function Composer({ disabled, onSend, placeholder }) {
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const go = async () => {
    const t = text.trim();
    if (!t || disabled) return;
    setText("");
    setErr("");
    try {
      await onSend(t);
    } catch (e) {
      setText((x) => x || t);
      setErr(errorWords(e));
    }
  };
  return /* @__PURE__ */ jsxs("div", { className: "rr-composer", children: [
    err && /* @__PURE__ */ jsxs("div", { className: "rr-err", role: "alert", "data-testid": "rr-send-err", children: [
      "Not sent: ",
      err
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "rr-box", children: [
      /* @__PURE__ */ jsx(
        "textarea",
        {
          rows: 1,
          value: text,
          disabled,
          placeholder,
          "aria-label": "Message",
          "data-testid": "rr-input",
          onChange: (e) => setText(e.target.value),
          onKeyDown: (e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              go();
            }
          }
        }
      ),
      /* @__PURE__ */ jsx("button", { type: "button", className: "rr-send", "aria-label": "Send", disabled: disabled || !text.trim(), onClick: go, children: /* @__PURE__ */ jsx(ArrowUp, { size: 16 }) })
    ] })
  ] });
}
function Progress({ board, room, onOpen }) {
  const list = useMemo(() => chips(board, room), [board, room]);
  if (!list.length) return null;
  return /* @__PURE__ */ jsx("div", { className: "rr-progress", "aria-label": "Progress", "data-testid": "rr-progress", children: list.map((c) => /* @__PURE__ */ jsxs(
    "button",
    {
      type: "button",
      className: `rr-chip is-${c.stage}`,
      title: `${c.text} · ${clock(c.ts)}`,
      onClick: () => onOpen(c.thread),
      "data-testid": "rr-chip",
      "data-stage": c.stage,
      children: [
        c.stage === "done" && /* @__PURE__ */ jsx(CircleCheck, { size: 14, "aria-hidden": "true" }),
        /* @__PURE__ */ jsx("b", { children: c.label }),
        /* @__PURE__ */ jsx("span", { className: "rr-chip-text", children: c.text })
      ]
    },
    c.id
  )) });
}
function Thread({ rootId, root, paged, room, disabled, onSend, onClose }) {
  useEffect(() => {
    const k = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const n = root?.replies ?? 0;
  return /* @__PURE__ */ jsxs("aside", { className: "rr-thread", "aria-label": "Thread", "data-testid": "rr-thread", children: [
    /* @__PURE__ */ jsxs("div", { className: "rr-row rr-thread-head", children: [
      /* @__PURE__ */ jsx("b", { children: "Thread" }),
      /* @__PURE__ */ jsx("span", { className: "rr-spacer" }),
      /* @__PURE__ */ jsx("button", { type: "button", className: "rr-x", "aria-label": "Close thread", onClick: onClose, children: /* @__PURE__ */ jsx(X, { size: 14 }) })
    ] }),
    root && /* @__PURE__ */ jsx("div", { className: "rr-thread-root", children: /* @__PURE__ */ jsx(Message, { m: root, room }) }),
    /* @__PURE__ */ jsxs("div", { className: "rr-sep", children: [
      n,
      " ",
      n === 1 ? "reply" : "replies"
    ] }),
    /* @__PURE__ */ jsx(
      Paged,
      {
        paged,
        testid: "rr-thread-list",
        empty: "No replies yet.",
        hide: rootId,
        row: (m) => /* @__PURE__ */ jsx(Message, { m, room })
      }
    ),
    /* @__PURE__ */ jsx(Composer, { disabled, onSend, placeholder: "Reply" })
  ] });
}
const tokens = (n) => n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : `${Math.round((n || 0) / 1e3)}k`;
function Settings({ room, stopped, api, reload, onClose }) {
  const r = room.rules || { text: "", editable: false, max: 2e3 };
  const b = room.budget || { used: 0, cap: 0 };
  const [rules, setRules] = useState(r.text);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const box = useRef(null);
  useEffect(() => {
    const k = (e) => {
      if (e.key === "Escape") onClose();
    };
    const out = (e) => {
      if (box.current && !box.current.contains(e.target) && !e.target.closest?.('[data-testid="rr-title"]')) onClose();
    };
    window.addEventListener("keydown", k);
    window.addEventListener("mousedown", out);
    return () => {
      window.removeEventListener("keydown", k);
      window.removeEventListener("mousedown", out);
    };
  }, [onClose]);
  const run = async (fn) => {
    setBusy(true);
    setErr("");
    try {
      await fn();
      await reload();
    } catch (e) {
      setErr(errorWords(e));
    } finally {
      setBusy(false);
    }
  };
  const settings = (body) => run(() => api.put(`${BASE}/rooms/${encodeURIComponent(room.code)}/settings`, body));
  return /* @__PURE__ */ jsxs("div", { className: "rr-menu", role: "dialog", "aria-label": "Room settings", ref: box, "data-testid": "rr-menu", children: [
    /* @__PURE__ */ jsx("label", { className: "rr-label", htmlFor: "rr-rules", children: "Room rules" }),
    /* @__PURE__ */ jsx(
      "textarea",
      {
        id: "rr-rules",
        className: "rr-rules",
        rows: 5,
        value: rules,
        maxLength: r.max,
        disabled: !r.editable,
        onChange: (e) => setRules(e.target.value),
        "data-testid": "rr-rules"
      }
    ),
    r.editable && /* @__PURE__ */ jsxs("div", { className: "rr-row", children: [
      /* @__PURE__ */ jsxs("span", { className: "rr-muted", children: [
        rules.length,
        "/",
        r.max
      ] }),
      /* @__PURE__ */ jsx("span", { className: "rr-spacer" }),
      /* @__PURE__ */ jsx(Btn, { disabled: busy || rules === r.text, onClick: () => settings({ rules }), "data-testid": "rr-rules-save", children: "Save" })
    ] }),
    /* @__PURE__ */ jsxs("label", { className: "rr-row rr-off", "data-testid": "rr-wake", children: [
      /* @__PURE__ */ jsx("input", { type: "checkbox", checked: !!room.wake_filter?.on, disabled: !room.wake_filter?.ready, readOnly: true }),
      "Check before waking a Bot",
      !room.wake_filter?.ready && /* @__PURE__ */ jsx("span", { className: "rr-soon", children: "Coming soon" })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "rr-row", "data-testid": "rr-rounds", children: [
      /* @__PURE__ */ jsx("span", { children: "Rounds per thread" }),
      /* @__PURE__ */ jsx("span", { className: "rr-spacer" }),
      /* @__PURE__ */ jsx("span", { className: "rr-muted", children: room.rounds?.cap ?? "—" })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "rr-row", "data-testid": "rr-budget", children: [
      /* @__PURE__ */ jsxs("span", { children: [
        "Budget ",
        tokens(b.used),
        " / ",
        tokens(b.cap),
        " tokens"
      ] }),
      /* @__PURE__ */ jsx("span", { className: "rr-spacer" }),
      /* @__PURE__ */ jsxs(Btn, { disabled: busy, onClick: () => settings({ add_budget: true }), "data-testid": "rr-add-budget", children: [
        /* @__PURE__ */ jsx(Plus, { size: 12 }),
        "Add budget"
      ] })
    ] }),
    err && /* @__PURE__ */ jsx("div", { className: "rr-err", role: "alert", children: err }),
    /* @__PURE__ */ jsxs("div", { className: "rr-row", children: [
      stopped ? /* @__PURE__ */ jsx(Btn, { disabled: busy, onClick: () => run(() => api.post(`${BASE}/resume`, {})), "data-testid": "rr-resume", children: "Resume all Bots" }) : /* @__PURE__ */ jsxs(Btn, { danger: true, disabled: busy, onClick: () => run(() => api.post(`${BASE}/stop`, {})), "data-testid": "rr-stop", children: [
        /* @__PURE__ */ jsx(Square, { size: 12 }),
        "Stop all Bots"
      ] }),
      /* @__PURE__ */ jsx("span", { className: "rr-spacer" }),
      !room.host && room.state !== "removed" && /* @__PURE__ */ jsx(
        Btn,
        {
          disabled: busy,
          onClick: () => run(() => api.post(`${BASE}/rooms/${encodeURIComponent(room.code)}/leave`, {})),
          "data-testid": "rr-leave",
          children: "Leave room"
        }
      )
    ] })
  ] });
}
export {
  RemoteApp as default
};
