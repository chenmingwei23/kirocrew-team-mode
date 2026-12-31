import { jsx, jsxs, Fragment } from "react/jsx-runtime";
import { useState, useEffect, useRef, useCallback, useMemo, useLayoutEffect } from "react";
import { useAppApi } from "@kirocrew/app-sdk";
import { Input, Btn } from "@kirocrew/app-sdk/ui";
import { Bot, Globe, Plus, LogIn, X, MessageSquare, Hash, Menu, ChevronDown, Check, Copy, Settings as Settings$1, Square, ExternalLink, ArrowDown, CircleCheck, ChevronRight, Link2, FileText, RotateCw, AtSign, SendHorizontal, ChevronUp, ChevronLeft } from "lucide-react";
import { u as useBots } from "./useBots.mjs";
const tokensCss = `/* Team Mode room page: the one place for colour, space, type size, radius, shadow and motion.
   Every component file reads these --rr-* variables and nothing else for its look.
   Colours start from the host theme's own tokens (--bg, --text, --accent ...), so any host
   palette works; the two sets below tune what must differ between a dark and a light page.
   The host marks the theme on <html data-theme="...-dark|...-light">. Dark is the default. */
.rr {
  /* type */
  --rr-font: var(--font-body, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif);
  --rr-mono: var(--mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  --rr-fs-title: 17px;
  --rr-fs: 15px;
  --rr-fs-sm: 13px;
  --rr-fs-xs: 12px;
  --rr-fs-2xs: 11px;           /* hover time, New label */
  --rr-fs-tag: 10px;           /* BOT tag, 600 caps */
  --rr-fs-hero: 22px;
  --rr-lh: 1.47;              /* 15px/22px */

  /* space */
  --rr-s1: 4px;
  --rr-s2: 8px;
  --rr-s3: 12px;
  --rr-s4: 16px;
  --rr-s5: 20px;
  --rr-pad: var(--rr-s5);      /* left/right padding of a message row */
  --rr-gutter: 36px;           /* avatar column */
  --rr-gap: 10px;              /* avatar to text */
  --rr-head-h: 52px;           /* header height, rail and thread match it */
  --rr-rail-w: 248px;
  --rr-thread-w: 400px;

  /* radius */
  --rr-r-xs: 3px;              /* tags, inline code, @ pill */
  --rr-r-sm: 6px;              /* buttons, rail rows, icon buttons */
  --rr-r: 8px;                 /* box, file card, hover bar, @ list */
  --rr-r-lg: 8px;
  --rr-r-xl: 12px;             /* dialogs, intro tile */
  --rr-av-r: .22;              /* avatar radius = size x this */
  --rr-r-pill: 999px;

  /* colour: surfaces and lines */
  --rr-bg: var(--bg);
  --rr-raise: var(--bg-elevated, var(--bg));
  --rr-text: var(--text);
  --rr-text-strong: var(--text-strong, var(--text));
  --rr-muted: var(--muted);
  /* quiet text that must still read at 4.5:1 on the rail (a room with nothing new) */
  --rr-muted-strong: color-mix(in srgb, var(--rr-muted) 70%, var(--rr-text));
  --rr-line: var(--border);
  --rr-line-strong: var(--border-strong, var(--border));
  --rr-accent: var(--accent);
  --rr-on-accent: var(--accent-fg, #fff);
  --rr-accent-soft: var(--accent-subtle, color-mix(in srgb, var(--accent) 14%, transparent));
  --rr-danger: var(--danger, #e5484d);
  --rr-danger-text: var(--danger-text, var(--rr-danger));
  --rr-ok: var(--ok, #2f9e6b);
  --rr-ok-text: var(--ok-text, var(--rr-ok));

  /* motion */
  --rr-ease: cubic-bezier(.2, .8, .2, 1);
  --rr-fast: .12s;
  --rr-mid: .2s;

  /* dark set (default) */
  color-scheme: dark;
  --rr-rail: color-mix(in srgb, var(--bg) 94%, var(--text) 6%);
  --rr-hover: color-mix(in srgb, var(--text) 6%, transparent);
  --rr-press: color-mix(in srgb, var(--text) 10%, transparent);
  --rr-warn: var(--warn, #d9a21b);
  --rr-warn-text: var(--warn-text, var(--rr-warn));
  --rr-warn-soft: color-mix(in srgb, var(--rr-warn) 13%, transparent);
  --rr-danger-soft: color-mix(in srgb, var(--rr-danger) 13%, transparent);
  --rr-ok-soft: color-mix(in srgb, var(--rr-ok) 15%, transparent);
  --rr-av-l1: 58%;             /* avatar gradient lightness, top */
  --rr-av-l2: 44%;             /* and bottom */
  --rr-bot-ink: 66%;           /* a Bot avatar's glyph lightness */
  --rr-shadow: 0 1px 2px rgb(0 0 0 / .25), 0 4px 14px rgb(0 0 0 / .25);
  --rr-shadow-lg: 0 10px 32px rgb(0 0 0 / .45), 0 1px 3px rgb(0 0 0 / .3);
  --rr-scrim: rgb(0 0 0 / .45);
  --rr-ring: 0 0 0 2px var(--rr-bg), 0 0 0 4px color-mix(in srgb, var(--rr-accent) 75%, transparent);
}

/* light set */
:root[data-theme$="light"] .rr {
  color-scheme: light;
  --rr-rail: color-mix(in srgb, var(--bg) 96%, var(--text) 4%);
  --rr-hover: color-mix(in srgb, var(--text) 4%, transparent);
  --rr-press: color-mix(in srgb, var(--text) 8%, transparent);
  --rr-danger-soft: color-mix(in srgb, var(--rr-danger) 9%, transparent);
  --rr-ok-soft: color-mix(in srgb, var(--rr-ok) 11%, transparent);
  --rr-av-l1: 56%;
  --rr-av-l2: 42%;
  --rr-bot-ink: 40%;
  --rr-shadow: 0 1px 2px rgb(16 24 40 / .06), 0 4px 14px rgb(16 24 40 / .08);
  --rr-shadow-lg: 0 10px 32px rgb(16 24 40 / .16), 0 1px 3px rgb(16 24 40 / .1);
  --rr-scrim: rgb(0 0 0 / .45);
}

/* narrow screens: tighter rows, smaller avatars */
.rr.is-narrow {
  --rr-pad: 14px;
  --rr-gutter: 32px;
}
`;
const baseCss = '/* Shared by every part of the room page: the root, small atoms (icon button, kbd, avatar),\n   page states (loading, error), the toast, and all motion. Values come from tokens.css. */\n.rr {\n  display: flex; flex-direction: column; flex: 1; height: 100%; min-height: 0; position: relative; overflow: hidden;\n  font-family: var(--rr-font); font-size: var(--rr-fs); line-height: var(--rr-lh); color: var(--rr-text); background: var(--rr-bg);\n  -webkit-font-smoothing: antialiased;\n}\n.rr * { box-sizing: border-box; }\n.rr button, .rr textarea, .rr select, .rr input { font-family: inherit; }\n.rr :focus-visible { outline: none; box-shadow: var(--rr-ring); }\n.rr kbd { font-family: var(--rr-font); font-size: var(--rr-fs-2xs); padding: 0 var(--rr-s1); border: 1px solid var(--rr-line); border-bottom-width: 2px;\n  border-radius: var(--rr-s1); background: var(--rr-raise); color: var(--rr-muted); }\n.rr code { font-family: var(--rr-mono); font-size: .88em; padding: 1px 5px; border-radius: var(--rr-s1); background: var(--rr-press); }\n.rr-grid { flex: 1; min-height: 0; display: flex; position: relative; }\n.rr-main { flex: 1; min-width: 0; display: flex; flex-direction: column; position: relative; }\n.rr-spacer { flex: 1; }\n.rr-row { display: flex; align-items: center; gap: var(--rr-s2); }\n.rr-muted { color: var(--rr-muted); font-size: var(--rr-fs-xs); font-weight: 400; }\n.rr-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }\n.rr-empty { margin: auto; color: var(--rr-muted); padding: 24px; text-align: center; }\n.rr-err { color: var(--rr-danger-text); font-size: var(--rr-fs-sm); }\n.rr-ok { color: var(--rr-ok-text); }\n.rr-bad { color: var(--rr-danger-text); }\n\n.rr-icon { display: inline-grid; place-items: center; flex-shrink: 0; width: 30px; height: 30px; padding: 0; border: 0; border-radius: var(--rr-r);\n  background: none; color: var(--rr-muted); cursor: pointer; transition: background-color var(--rr-fast), color var(--rr-fast); }\n.rr-icon.is-sm { width: 26px; height: 26px; border-radius: var(--rr-r-sm); }\n.rr-icon:hover:not(:disabled), .rr-icon[aria-expanded="true"] { background: var(--rr-press); color: var(--rr-text-strong); }\n.rr-icon:disabled { opacity: .45; cursor: default; }\n\n/* avatars: a person is coloured initials, a Bot a tinted tile with a Bot glyph */\n.rr-av-wrap { --av: 36px; position: relative; display: inline-flex; flex-shrink: 0; width: var(--av); height: var(--av); }\n.rr.is-narrow .rr-av-wrap { --av: 32px; }\n.rr-av { --h: 260; width: 100%; height: 100%; display: grid; place-items: center; border-radius: calc(var(--av) * var(--rr-av-r));\n  font-size: calc(var(--av) * .38); font-weight: 700; letter-spacing: .01em; color: #fff; user-select: none;\n  background: linear-gradient(145deg, hsl(var(--h) 62% var(--rr-av-l1)), hsl(calc(var(--h) + 24) 58% var(--rr-av-l2))); }\n.rr-av.is-bot { background: color-mix(in srgb, hsl(var(--h) 60% 52%) 18%, var(--rr-raise)); color: hsl(var(--h) 62% var(--rr-bot-ink));\n  border: 1px solid color-mix(in srgb, hsl(var(--h) 60% 52%) 35%, transparent); }\n.rr-theirs { position: absolute; right: -3px; bottom: -3px; width: 15px; height: 15px; border-radius: 50%; display: grid; place-items: center;\n  background: var(--rr-warn); color: #1b1300; box-shadow: 0 0 0 2px var(--rr-bg); }\n\n/* page states */\n.rr-state { margin: auto; display: flex; flex-direction: column; align-items: center; gap: var(--rr-s2); max-width: 340px; padding: 32px; text-align: center; }\n.rr-state b { font-size: var(--rr-fs-title); color: var(--rr-text-strong); }\n.rr-state-icon { width: 52px; height: 52px; display: grid; place-items: center; border-radius: var(--rr-r-xl); margin-bottom: var(--rr-s1);\n  background: var(--rr-accent-soft); color: var(--rr-accent); }\n.rr-state-icon.is-danger { background: var(--rr-danger-soft); color: var(--rr-danger); }\n.rr-skel { display: block; height: 12px; border-radius: var(--rr-r-sm); background: var(--rr-press); position: relative; overflow: hidden; }\n.rr-skel::after { content: ""; position: absolute; inset: 0; transform: translateX(-100%);\n  background: linear-gradient(90deg, transparent, var(--rr-hover), transparent); animation: rr-shimmer 1.4s infinite; }\n.rr-skel-room { height: 14px; margin: 9px var(--rr-s3); }\n.rr-skel-list { padding: 18px var(--rr-pad); display: flex; flex-direction: column; gap: 22px; }\n.rr-skel-row { display: flex; gap: var(--rr-gap); }\n.rr-skel-av { width: 36px; height: 36px; border-radius: 9px; flex-shrink: 0; }\n.rr-skel-lines { flex: 1; display: flex; flex-direction: column; gap: 9px; padding-top: 3px; }\n\n/* toast */\n.rr-toast { position: absolute; bottom: 86px; left: 50%; transform: translateX(-50%); z-index: 40; display: inline-flex; align-items: center; gap: 10px;\n  padding: var(--rr-s2) var(--rr-s2) var(--rr-s2) 14px; border: 1px solid var(--rr-line); border-radius: var(--rr-r-lg); background: var(--rr-raise);\n  color: var(--rr-text); font-size: var(--rr-fs-sm); box-shadow: var(--rr-shadow-lg); animation: rr-rise var(--rr-mid) var(--rr-ease); }\n.rr-toast-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--rr-danger); }\n.rr-toast-btn { border: 0; background: var(--rr-press); color: var(--rr-text-strong); font-size: var(--rr-fs-xs); font-weight: 700; padding: var(--rr-s1) 10px;\n  border-radius: var(--rr-r-sm); cursor: pointer; }\n\n/* note (D4): a short dark pill 16px above the box, 2 s */\n.rr-note-wrap { position: relative; height: 0; z-index: 12; }\n.rr-note { position: absolute; left: 50%; bottom: var(--rr-s4); transform: translateX(-50%); height: 36px; display: inline-flex; align-items: center;\n  padding: 0 var(--rr-s4); border-radius: var(--rr-r); background: var(--rr-text-strong); color: var(--rr-bg); font-size: var(--rr-fs-sm); font-weight: 600;\n  white-space: nowrap; box-shadow: var(--rr-shadow-lg); animation: rr-rise .16s var(--rr-ease); }\n\n/* B2: the message a task chip opened flashes once */\n.rr-flash > .rr-msg { animation: rr-flash 1.2s var(--rr-ease); }\n@keyframes rr-flash { 0%, 40% { background: var(--rr-warn-soft); } }\n\n/* motion: only where it says something (a new row, a panel arriving, work in progress) */\n@keyframes rr-shimmer { to { transform: translateX(100%); } }\n@keyframes rr-arrive { from { opacity: 0; transform: translateY(6px); } }\n@keyframes rr-pop { from { opacity: 0; transform: translateY(4px) scale(.98); } }\n@keyframes rr-rise { from { opacity: 0; transform: translate(-50%, 6px); } }\n@keyframes rr-slide { from { opacity: .4; transform: translateX(16px); } }\n@keyframes rr-drawer { from { transform: translateX(-100%); } }\n@keyframes rr-fade { from { opacity: 0; } }\n@keyframes rr-turn { to { transform: rotate(360deg); } }\n@keyframes rr-breathe { 50% { opacity: .35; } }\n@media (prefers-reduced-motion: reduce) {\n  .rr *, .rr *::before, .rr *::after { animation: none !important; transition: none !important; }\n}\n';
const roomListCss = '/* RoomList: the left column (a drawer on narrow screens), New room and Join room.\n   UI-REVIEW S1-S7, D1. Rows are 28px, 15px; unread rows are bold and bright with a count;\n   the open room is the only solid colour in the rail. */\n.rr-rail {\n  /* a room name with nothing new: between --rr-muted and --rr-text, so it reads at 4.5:1 or\n     more on both themes (measured 6.5:1 dark, 8:1 light) and still sits below unread rows (S4) */\n  --rr-room-ink: var(--rr-muted-strong, color-mix(in srgb, var(--rr-muted) 70%, var(--rr-text)));\n  width: var(--rr-rail-w); flex-shrink: 0; display: flex; flex-direction: column; background: var(--rr-rail); border-right: 1px solid var(--rr-line);\n}\n.rr-rail-head { display: flex; align-items: center; gap: 2px; height: var(--rr-head-h); flex-shrink: 0; padding: 0 10px 0 var(--rr-s4); border-bottom: 1px solid var(--rr-line); }\n.rr-rail-head b { font-size: 16px; font-weight: 700; color: var(--rr-text-strong); letter-spacing: -.01em; }\n.rr-rail-head .rr-icon { width: 28px; height: 28px; border-radius: var(--rr-r-sm); }\n.rr-section { display: flex; align-items: center; gap: 6px; padding: 14px var(--rr-s4) var(--rr-s1); font-size: var(--rr-fs-xs); font-weight: 600; color: var(--rr-muted); }\n.rr-section-n { font-weight: 500; opacity: .8; }\n.rr-rooms { flex: 1; overflow-y: auto; padding: 2px var(--rr-s2) 10px; display: flex; flex-direction: column; gap: 1px; scrollbar-width: thin; }\n\n/* one room row */\n.rr-room { display: flex; align-items: center; gap: var(--rr-s2); width: 100%; min-height: 28px; padding: 3px var(--rr-s2) 3px 10px; border: 0;\n  border-radius: var(--rr-r-sm); background: none; color: var(--rr-room-ink); text-align: left; cursor: pointer; font-size: var(--rr-fs);\n  font-weight: 400; line-height: 22px; transition: background-color var(--rr-fast), color var(--rr-fast); }\n.rr-room:hover { background: var(--rr-hover); color: var(--rr-text); }\n.rr-room:active { background: var(--rr-press); }\n.rr-room-icon { display: grid; place-items: center; width: 16px; flex-shrink: 0; color: var(--rr-muted); }\n.rr-room-name { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n/* the room code, only when two rows share a name: the name keeps its width, the code is cut first */\n.rr-room-code { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;\n  font-family: var(--rr-mono); font-size: var(--rr-fs-xs); font-weight: 400; color: var(--rr-muted); letter-spacing: .02em; }\n.rr-room:not(:has(.rr-room-code)) .rr-room-name { flex: 1 1 auto; }\n\n/* unread: bright and bold, with a quiet count on the right */\n.rr-room.is-unread { color: var(--rr-text-strong); font-weight: 600; }\n.rr-room.is-unread .rr-room-icon { color: var(--rr-text-strong); }\n.rr-badge { min-width: 18px; height: 18px; padding: 0 5px; margin-left: auto; display: inline-grid; place-items: center; border-radius: 9px; flex-shrink: 0;\n  background: var(--rr-press); color: var(--rr-text-strong); font-size: var(--rr-fs-2xs); font-weight: 700;\n  line-height: 1; font-variant-numeric: tabular-nums; }\n/* R3: an ordinary unread count is neutral. Red is for Needs you only; the rooms list has no\n   per-room Needs you or "mentions me" count yet (backend gap in UI-POLISH.md), so no row is red.\n   shortcut: neutral for every row; add a red variant once the room carries that count. */\n\n/* the open room: the one solid colour in the rail (S3); its code hides, the header names it */\n.rr-room[aria-current="true"] { background: var(--rr-accent); color: var(--rr-on-accent); font-weight: 600; }\n.rr-room[aria-current="true"] .rr-room-icon { color: inherit; opacity: .85; }\n.rr-room[aria-current="true"] .rr-room-code { display: none; }\n\n/* no rooms yet */\n.rr-rail-empty { display: flex; flex-direction: column; align-items: flex-start; gap: var(--rr-s1); margin: var(--rr-s2) var(--rr-s1); padding: var(--rr-s3);\n  border: 1px dashed var(--rr-line-strong); border-radius: var(--rr-r); color: var(--rr-muted); font-size: var(--rr-fs-sm); line-height: 1.4; }\n.rr-rail-empty b { color: var(--rr-text-strong); font-size: var(--rr-fs); font-weight: 600; }\n.rr-rail-empty-icon { display: grid; place-items: center; width: 30px; height: 30px; margin-bottom: 2px; border-radius: var(--rr-r);\n  background: var(--rr-accent-soft); color: var(--rr-accent); }\n.rr-rail-empty-acts { display: flex; align-items: center; gap: 6px; margin-top: 2px; }\n.rr-link { padding: 0; border: 0; background: none; color: var(--rr-accent); font-size: var(--rr-fs-sm); font-weight: 600; cursor: pointer; }\n.rr-link:hover { text-decoration: underline; }\n\n.rr-rail-foot { padding: 10px var(--rr-s4); border-top: 1px solid var(--rr-line); display: flex; align-items: center; gap: 3px; }\n.rr.is-narrow .rr-rail-foot { display: none; }\n\n/* New room / Join room: a centred dialog over the page (D1); inside the drawer, over the drawer */\n.rr-dialog-wrap { position: absolute; inset: 0; z-index: 35; display: grid; place-items: start center; padding: 12vh var(--rr-s3) var(--rr-s3);\n  background: var(--rr-scrim); animation: rr-fade var(--rr-mid); }\n.rr-form { width: min(440px, 100%); display: flex; flex-direction: column; gap: var(--rr-s3); padding: var(--rr-s5); border: 1px solid var(--rr-line);\n  border-radius: var(--rr-r-xl); background: var(--rr-raise); box-shadow: var(--rr-shadow-lg); animation: rr-pop .16s var(--rr-ease); }\n.rr-form-head b { font-size: var(--rr-fs-title); font-weight: 700; color: var(--rr-text-strong); }\n.rr-form > button { justify-content: center; }\n.rr-form-hint { color: var(--rr-muted); font-size: var(--rr-fs-sm); margin-top: -8px; }\n.rr-field { display: flex; flex-direction: column; gap: var(--rr-s1); font-size: var(--rr-fs-xs); font-weight: 600; color: var(--rr-muted); }\n.rr-field i { font-style: normal; font-weight: 400; }\n.rr-field.is-bad input { border-color: var(--rr-danger); }\n.rr-form-acts { display: flex; justify-content: flex-end; gap: var(--rr-s2); margin-top: var(--rr-s1); }\n.rr-select { padding: 7px var(--rr-s2); border: 1px solid var(--rr-line); border-radius: var(--rr-r-sm); background: var(--rr-bg); color: var(--rr-text); font-size: var(--rr-fs-sm); }\n\n/* drawer (narrow) */\n.rr-rail.is-drawer { position: absolute; z-index: 30; top: 0; bottom: 0; left: 0; width: min(var(--rr-rail-w), 86%); box-shadow: var(--rr-shadow-lg);\n  animation: rr-drawer var(--rr-mid) var(--rr-ease); }\n.rr-scrim { position: absolute; inset: 0; z-index: 25; border: 0; padding: 0; background: var(--rr-scrim); animation: rr-fade var(--rr-mid); cursor: default; }\n';
const roomHeaderCss = `/* RoomHeader: the room's name bar, its banners (stopped, share, waiting) and the settings menu. */
.rr-head { display: flex; align-items: center; gap: var(--rr-s2); height: var(--rr-head-h); flex-shrink: 0; padding: 0 var(--rr-s3) 0 14px;
  border-bottom: 1px solid var(--rr-line); }
.rr-title { display: inline-flex; align-items: center; gap: var(--rr-s1); min-width: 0; padding: var(--rr-s1) var(--rr-s2); border: 0; border-radius: var(--rr-r);
  background: none; color: var(--rr-text-strong); font-size: var(--rr-fs-title); font-weight: 700; letter-spacing: -.01em; cursor: pointer; }
.rr-title:hover, .rr-title[aria-expanded="true"] { background: var(--rr-press); }
.rr-title-hash { color: var(--rr-muted); flex-shrink: 0; }
.rr-title-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rr-where { font-size: 11.5px; font-weight: 600; color: var(--rr-muted); padding: 1px var(--rr-s2); border: 1px solid var(--rr-line); border-radius: var(--rr-r-pill); white-space: nowrap; }
.rr-heads { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 var(--rr-s2) 0 var(--rr-s1); border: 1px solid var(--rr-line); border-radius: var(--rr-r);
  background: none; color: var(--rr-muted); cursor: pointer; font-size: var(--rr-fs-sm); font-weight: 600; }
.rr-heads:hover { background: var(--rr-hover); color: var(--rr-text); }
.rr-heads-stack { display: inline-flex; }
.rr-heads-stack > .rr-av-wrap + .rr-av-wrap { margin-left: -6px; }
/* the first face sits on top, so its initials are never covered */
.rr-heads-stack > .rr-av-wrap:nth-child(1) { z-index: 3; }
.rr-heads-stack > .rr-av-wrap:nth-child(2) { z-index: 2; }
.rr-heads-stack > .rr-av-wrap:nth-child(3) { z-index: 1; }
.rr-heads-stack .rr-av.is-person { font-size: 10px; }
.rr-heads-stack .rr-av { box-shadow: 0 0 0 2px var(--rr-bg); }
.rr-heads-n { font-variant-numeric: tabular-nums; }
.rr.is-narrow .rr-heads-stack > .rr-av-wrap:nth-child(n + 3) { display: none; }
.rr-code { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 var(--rr-s2); border: 1px solid var(--rr-line); border-radius: var(--rr-r-sm);
  background: none; color: var(--rr-muted); cursor: pointer; white-space: nowrap; flex-shrink: 0; }
.rr-code:hover { background: var(--rr-hover); color: var(--rr-text); }
.rr-code b { color: var(--rr-text-strong); font-family: var(--rr-mono); font-size: var(--rr-fs-sm); font-weight: 700; letter-spacing: .06em; }
.rr.is-narrow .rr-code { width: 30px; padding: 0; justify-content: center; border-color: transparent; }
.rr-title-chev { color: var(--rr-muted); flex-shrink: 0; }

/* banners */
.rr-banner { display: flex; align-items: center; flex-wrap: wrap; gap: var(--rr-s2); padding: var(--rr-s2) var(--rr-pad); font-size: var(--rr-fs-sm); font-weight: 600;
  border-bottom: 1px solid var(--rr-line); background: var(--rr-danger-soft); color: var(--rr-danger-text); }
.rr-banner-sub { font-weight: 400; color: var(--rr-muted); }
.rr-banner.is-stop { min-height: 36px; padding-top: var(--rr-s1); padding-bottom: var(--rr-s1); flex-wrap: nowrap; }
.rr-banner.is-stop b { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rr.is-narrow .rr-banner.is-stop .rr-banner-sub { display: none; }
.rr-banner-btn { height: 24px; padding: 0 var(--rr-s3); border: 1px solid color-mix(in srgb, var(--rr-danger) 50%, transparent); border-radius: var(--rr-r-sm);
  background: var(--rr-bg); color: var(--rr-danger-text); font-size: var(--rr-fs-xs); font-weight: 700; cursor: pointer; flex-shrink: 0; }
.rr-banner-btn:hover:not(:disabled) { background: var(--rr-danger); color: #fff; border-color: var(--rr-danger); }
.rr-banner-btn.is-quiet { display: inline-flex; align-items: center; gap: 5px; border-color: var(--rr-line-strong); color: var(--rr-text); font-weight: 600; }
.rr-banner-btn.is-quiet:hover:not(:disabled) { background: var(--rr-press); color: var(--rr-text-strong); border-color: var(--rr-line-strong); }
.rr-banner.is-warn { background: var(--rr-warn-soft); color: var(--rr-text); font-weight: 400; }
.rr-banner.is-quiet { background: var(--rr-hover); color: var(--rr-muted); font-weight: 400; }
.rr-link { display: inline-flex; align-items: center; gap: var(--rr-s1); color: var(--rr-accent); font-weight: 600; }
.rr-cmd { font-family: var(--rr-mono); font-size: var(--rr-fs-xs); user-select: all; color: var(--rr-text); }

/* settings */
.rr-menu { position: absolute; top: 48px; left: var(--rr-s3); z-index: 15; width: 360px; max-width: calc(100% - 24px); max-height: calc(100% - 64px); overflow-y: auto;
  display: flex; flex-direction: column; gap: 14px; padding: var(--rr-s4); border: 1px solid var(--rr-line); border-radius: var(--rr-r-lg); background: var(--rr-raise);
  box-shadow: var(--rr-shadow-lg); animation: rr-pop .14s var(--rr-ease); }
.rr-menu-head b { font-size: 16px; color: var(--rr-text-strong); }
.rr-menu-sec { display: flex; flex-direction: column; gap: var(--rr-s2); }
.rr-menu-foot { padding-top: var(--rr-s3); border-top: 1px solid var(--rr-line); }
.rr-member { display: flex; align-items: center; gap: var(--rr-s2); font-size: var(--rr-fs-sm); }
.rr-label { font-weight: 700; font-size: var(--rr-fs-xs); color: var(--rr-muted); text-transform: uppercase; letter-spacing: .05em; }
.rr-rules { width: 100%; resize: vertical; padding: var(--rr-s2) 10px; border: 1px solid var(--rr-line); border-radius: var(--rr-r); background: var(--rr-bg); color: var(--rr-text);
  font-size: var(--rr-fs-sm); line-height: 1.45; }
.rr-off { color: var(--rr-muted); font-size: var(--rr-fs-sm); }
.rr-stop-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; width: 100%; height: 32px; border: 1px solid var(--rr-danger);
  border-radius: var(--rr-r-sm); background: none; color: var(--rr-danger-text); font-size: var(--rr-fs-sm); font-weight: 600; cursor: pointer; }
.rr-stop-btn:hover:not(:disabled) { background: var(--rr-danger-soft); }
.rr-confirm { display: flex; flex-direction: column; gap: var(--rr-s2); padding: 10px var(--rr-s3); border: 1px solid color-mix(in srgb, var(--rr-danger) 45%, transparent);
  border-radius: var(--rr-r); background: var(--rr-danger-soft); font-size: var(--rr-fs-sm); }
.rr-meter { height: 6px; border-radius: 3px; background: var(--rr-press); overflow: hidden; }
.rr-meter span { display: block; height: 100%; border-radius: 3px; background: var(--rr-accent); transition: width .3s var(--rr-ease); }
`;
const messageListCss = `/* MessageList: the scrolled list (paged), rows, grouping, day and New lines, hover actions,
   file cards, the thread link and the room's first screen. Sizes follow UI-REVIEW section 2. */
.rr-scroll-wrap { flex: 1; min-height: 0; position: relative; display: flex; flex-direction: column; }
.rr-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: var(--rr-s2) 0 var(--rr-s4); scrollbar-width: thin; overscroll-behavior: contain; }
.rr-arrive { animation: rr-arrive .32s var(--rr-ease); }

/* a row: a block starts with 8px above and 4px below; a continuation has 2px each side */
.rr-msg { position: relative; display: flex; gap: var(--rr-gap); padding: var(--rr-s2) var(--rr-pad) var(--rr-s1); transition: background-color .08s; outline: none; }
.rr-msg.is-cont { padding-top: 2px; padding-bottom: 2px; }
.rr-msg:hover, .rr-msg:focus-within { background: var(--rr-hover); }
.rr-msg.is-active { background: var(--rr-accent-soft); }
.rr-msg.is-me { background: var(--rr-warn-soft); box-shadow: inset 2px 0 0 var(--rr-warn); }
.rr-msg:focus-visible { box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--rr-accent) 70%, transparent); }
.rr-msg.is-me:focus-visible { box-shadow: inset 2px 0 0 var(--rr-warn), inset 0 0 0 2px color-mix(in srgb, var(--rr-accent) 70%, transparent); }
.rr-gutter { width: var(--rr-gutter); flex-shrink: 0; display: flex; justify-content: flex-end; padding-top: 2px; }
.rr-msg.is-cont .rr-gutter { padding-top: 0; }
.rr-hover-time { visibility: hidden; font-size: var(--rr-fs-2xs); color: var(--rr-muted); line-height: 22px; white-space: nowrap; }
.rr-msg:hover .rr-hover-time, .rr-msg:focus-within .rr-hover-time { visibility: visible; }
.rr-msg-body { min-width: 0; flex: 1; }

/* name line: name 15/700, a quiet BOT tag (owner in its tooltip), 12px time */
.rr-msg-head { display: flex; align-items: baseline; flex-wrap: wrap; column-gap: 6px; line-height: 22px; }
.rr-name { font-weight: 700; color: var(--rr-text-strong); font-size: var(--rr-fs); }
.rr-tag { align-self: center; height: 16px; font-size: var(--rr-fs-tag); font-weight: 600; line-height: 16px; padding: 0 var(--rr-s1); border-radius: var(--rr-r-xs);
  background: var(--rr-press); color: var(--rr-muted); text-transform: uppercase; letter-spacing: .04em; cursor: default; }
.rr-time { font-size: var(--rr-fs-xs); color: var(--rr-muted); cursor: default; }
.rr-time:hover { text-decoration: underline; }
.rr-result { align-self: center; display: inline-flex; align-items: center; gap: 3px; font-size: var(--rr-fs-2xs); font-weight: 600; padding: 0 6px; line-height: 16px;
  border-radius: var(--rr-r-pill); color: var(--rr-ok-text); background: var(--rr-ok-soft); }

/* text: 15/22; inline code 13px mono; long links break */
.rr-text { white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; font-size: var(--rr-fs); line-height: 22px; color: var(--rr-text); }
.rr-text code { font-size: 13px; }
.rr-at { color: var(--rr-accent); font-weight: 500; padding: 0 2px; border-radius: var(--rr-r-xs); background: var(--rr-accent-soft); }
.rr-at.is-me { color: var(--rr-warn-text); background: var(--rr-warn-soft); }

/* hover actions: a small bar on the row's top right, over the row above; it does not move layout */
.rr-tools { position: absolute; top: -14px; right: var(--rr-pad); height: 32px; display: flex; align-items: center; gap: 0; padding: 1px;
  border: 1px solid var(--rr-line); border-radius: var(--rr-r); background: var(--rr-raise); box-shadow: var(--rr-shadow);
  opacity: 0; pointer-events: none; transform: translateY(2px); transition: opacity var(--rr-fast) var(--rr-ease), transform var(--rr-fast) var(--rr-ease); z-index: 3; }
.rr-msg:hover .rr-tools, .rr-msg:focus-within .rr-tools { opacity: 1; pointer-events: auto; transform: none; }
.rr-tool { position: relative; width: 28px; height: 28px; display: grid; place-items: center; border: 0; border-radius: var(--rr-r-sm); background: none;
  color: var(--rr-muted); cursor: pointer; }
.rr-tool:hover, .rr-tool:focus-visible { background: var(--rr-press); color: var(--rr-text-strong); }
.rr-tip { position: absolute; top: calc(100% + 6px); right: 0; z-index: 4; display: inline-flex; align-items: center; gap: 6px; padding: 0 var(--rr-s2); height: 26px;
  border-radius: var(--rr-r-sm); background: var(--rr-text-strong); color: var(--rr-bg); font-size: var(--rr-fs-xs); font-weight: 600; white-space: nowrap;
  opacity: 0; pointer-events: none; transition: opacity var(--rr-fast) var(--rr-ease); box-shadow: var(--rr-shadow); }
.rr-tip kbd { background: none; color: inherit; opacity: .7; border-color: currentColor; }
.rr-tool:hover .rr-tip, .rr-tool:focus-visible .rr-tip { opacity: 1; transition-delay: .25s; }

/* thread link under a message: one 28px line, a box on hover */
.rr-replies { display: inline-flex; align-items: center; gap: 6px; height: 28px; margin: 2px 0 0 -6px; padding: 0 var(--rr-s2) 0 6px; min-width: 240px;
  border: 1px solid transparent; border-radius: var(--rr-r-sm); background: none; color: var(--rr-accent); font-size: var(--rr-fs-sm); cursor: pointer; text-align: left; }
.rr-replies b { font-weight: 600; }
.rr-replies-more { margin-left: auto; display: inline-flex; align-items: center; gap: 2px; color: var(--rr-muted); font-size: var(--rr-fs-sm); opacity: 0; transition: opacity var(--rr-fast); }
.rr-replies:hover { border-color: var(--rr-line); background: var(--rr-raise); }
.rr-replies:hover .rr-replies-more, .rr-replies:focus-visible .rr-replies-more { opacity: 1; }

/* file cards: 56px high, up to 360px wide */
.rr-files { display: flex; flex-wrap: wrap; gap: var(--rr-s2); margin-top: var(--rr-s1); }
.rr-file { display: flex; align-items: center; gap: var(--rr-s3); width: min(100%, 360px); height: 56px; padding: var(--rr-s2) var(--rr-s3); border: 1px solid var(--rr-line);
  border-radius: var(--rr-r); background: var(--rr-raise); color: var(--rr-text); text-decoration: none; transition: border-color var(--rr-fast); }
.rr-file:hover { border-color: var(--rr-line-strong); }
.rr-file-icon { width: 36px; height: 36px; display: grid; place-items: center; flex-shrink: 0; border-radius: var(--rr-r); background: var(--rr-accent-soft); color: var(--rr-accent); }
.rr-file-meta { min-width: 0; flex: 1; display: flex; flex-direction: column; }
.rr-file-meta b { font-size: 14px; font-weight: 600; line-height: 20px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--rr-text-strong); }
.rr-file-meta span { font-size: var(--rr-fs-xs); line-height: 16px; color: var(--rr-muted); }
.rr-file-go { color: var(--rr-muted); flex-shrink: 0; opacity: 0; transition: opacity var(--rr-fast); }
.rr-file:hover .rr-file-go, .rr-file:focus-visible .rr-file-go { opacity: 1; }

/* day line and New line. shortcut: the day pill does not stick to the top (M5) because each
   row is its own wrapper, so a sticky pill would stick for one message only and draw its line
   through it; making it stick needs rows grouped per day in the list markup. */
.rr-day { position: relative; display: flex; justify-content: center; margin: var(--rr-s3) 0 var(--rr-s1); }
.rr-day::before { content: ""; position: absolute; left: 0; right: 0; top: 50%; border-top: 1px solid var(--rr-line); }
.rr-day span { position: relative; height: 24px; display: inline-flex; align-items: center; padding: 0 14px; border: 1px solid var(--rr-line);
  border-radius: var(--rr-r-pill); background: var(--rr-bg); font-size: var(--rr-fs-xs); font-weight: 600; color: var(--rr-text-strong); }
.rr-new { position: relative; display: flex; justify-content: flex-end; margin: var(--rr-s1) 0 0; padding: 0 var(--rr-pad); height: 16px; }
.rr-new::before { content: ""; position: absolute; left: 0; right: 0; top: 50%; border-top: 1px solid var(--rr-danger); }
.rr-new span { position: relative; padding: 0 var(--rr-s1) 0 6px; background: var(--rr-bg); color: var(--rr-danger); font-size: var(--rr-fs-2xs); font-weight: 700; line-height: 16px; }

/* the room's first screen */
.rr-intro { padding: 32px var(--rr-pad) var(--rr-s4); display: flex; flex-direction: column; align-items: flex-start; gap: var(--rr-s2); }
.rr-intro-icon { width: 48px; height: 48px; display: grid; place-items: center; border-radius: var(--rr-r-xl); background: var(--rr-accent-soft); color: var(--rr-accent); }
.rr-intro h2 { margin: var(--rr-s1) 0 0; font-size: var(--rr-fs-hero); line-height: 28px; font-weight: 700; color: var(--rr-text-strong); letter-spacing: -.01em; }
.rr-intro-say { margin: 0; font-size: 14px; line-height: 20px; color: var(--rr-muted); }
.rr-intro-people { display: flex; flex-wrap: wrap; gap: 6px; margin: var(--rr-s1) 0; }
.rr-person { display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 10px 0 4px; border: 1px solid var(--rr-line); border-radius: var(--rr-r-pill);
  font-size: var(--rr-fs-sm); font-weight: 600; color: var(--rr-text); }
.rr-intro-try { font: inherit; font-family: var(--rr-mono); font-size: 13px; padding: 1px 6px; border: 1px solid var(--rr-line); border-radius: var(--rr-r-xs);
  background: var(--rr-press); color: var(--rr-text); cursor: pointer; }
.rr-intro-try:hover { border-color: var(--rr-accent); color: var(--rr-text-strong); }
.rr-scroll > .rr-empty { margin: auto 0 0; padding: 0; text-align: left; }
.rr-scroll > .rr-empty:not(:has(.rr-intro)) { margin: auto; padding: 24px; text-align: center; font-size: var(--rr-fs-sm); }

/* an older page loading: two skeleton rows */
.rr-more-rows { padding: var(--rr-s3) var(--rr-pad) var(--rr-s1); display: flex; flex-direction: column; gap: var(--rr-s4); }

/* jump to latest: a pill in the middle of the list's bottom edge */
.rr-jump { position: absolute; left: 50%; bottom: var(--rr-s3); transform: translateX(-50%); z-index: 4; display: inline-flex; align-items: center; gap: 6px; height: 32px;
  padding: 0 14px; border: 0; border-radius: var(--rr-r-pill); background: var(--rr-accent); color: var(--rr-on-accent); font-size: var(--rr-fs-sm); font-weight: 600;
  cursor: pointer; box-shadow: var(--rr-shadow); animation: rr-rise .18s var(--rr-ease); white-space: nowrap; }
`;
const composerCss = "/* Composer: the message box, its bottom bar and the @ list. One frame only: the box draws the\n   border, the textarea inside draws none (no second ring on focus). */\n.rr-composer { padding: 0 var(--rr-pad) 14px; flex-shrink: 0; }\n.rr-send-err { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; font-size: var(--rr-fs-xs); line-height: 16px; color: var(--rr-danger-text); }\n.rr-retry { display: inline-flex; align-items: center; gap: var(--rr-s1); padding: 0 var(--rr-s1); height: 20px; border: 0; border-radius: var(--rr-r-xs); background: none;\n  color: var(--rr-danger-text); font-size: var(--rr-fs-xs); font-weight: 600; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }\n.rr-retry:hover { background: var(--rr-danger-soft); }\n\n.rr-box { position: relative; display: flex; flex-direction: column; min-height: 80px; border: 1px solid var(--rr-line-strong); border-radius: var(--rr-r);\n  background: var(--rr-raise); transition: border-color var(--rr-fast); }\n.rr-box:focus-within { border-color: var(--rr-accent); }\n.rr-box.is-off { opacity: .6; }\n.rr-box textarea, .rr-box textarea:focus, .rr-box textarea:focus-visible { border: 0; outline: none; box-shadow: none; }\n.rr-box textarea { display: block; width: 100%; resize: none; background: none; color: var(--rr-text); font-size: var(--rr-fs); line-height: 22px;\n  padding: 9px 12px 0; margin: 0; min-height: 44px; max-height: 40vh; overflow-y: auto; }\n.rr-box textarea::placeholder { color: var(--rr-muted); }\n\n/* bottom bar: @ on the left, the key hint (focused and empty only), send on the right */\n.rr-box-bar { height: 36px; display: flex; align-items: center; gap: var(--rr-s2); padding: 0 var(--rr-s1); margin-top: auto; }\n.rr-box-btn { width: 28px; height: 28px; display: grid; place-items: center; flex-shrink: 0; padding: 0; border: 0; border-radius: var(--rr-r-sm); background: none;\n  color: var(--rr-muted); cursor: pointer; transition: background-color var(--rr-fast), color var(--rr-fast); }\n.rr-box-btn:hover:not(:disabled) { background: var(--rr-press); color: var(--rr-text-strong); }\n.rr-box-btn:disabled { opacity: .45; cursor: default; }\n.rr-box-hint { font-size: var(--rr-fs-xs); color: var(--rr-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; opacity: 0; transition: opacity var(--rr-fast); }\n.rr-box.is-empty:focus-within .rr-box-hint { opacity: 1; }\n.rr.is-narrow .rr-box-hint { display: none; }\n.rr-send { width: 28px; height: 28px; display: grid; place-items: center; flex-shrink: 0; padding: 0; border: 0; border-radius: var(--rr-r-sm); background: var(--rr-accent);\n  color: var(--rr-on-accent); cursor: pointer; transition: background-color var(--rr-fast), color var(--rr-fast); }\n.rr-send:disabled { background: none; color: var(--rr-muted); cursor: default; }\n\n/* @ list: sits on the box's top edge, 320px wide, 36px rows, up to 6 rows then scrolls */\n.rr-at-list { position: absolute; left: 0; bottom: calc(100% + var(--rr-s1)); z-index: 10; width: 320px; max-width: 100%; margin: 0; padding: var(--rr-s1); list-style: none;\n  max-height: calc(6 * 36px + 2 * var(--rr-s1) + 2px); overflow-y: auto; border: 1px solid var(--rr-line); border-radius: var(--rr-r); background: var(--rr-raise);\n  box-shadow: var(--rr-shadow-lg); animation: rr-pop var(--rr-fast) var(--rr-ease); }\n.rr-at-opt { display: flex; align-items: center; gap: var(--rr-s2); height: 36px; padding: 0 var(--rr-s2); border-radius: var(--rr-r-sm); cursor: pointer; }\n.rr-at-opt b { font-size: 14px; font-weight: 600; color: var(--rr-text-strong); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n.rr-at-note { font-size: var(--rr-fs-xs); color: var(--rr-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n.rr-at-opt.is-on { background: var(--rr-press); }\n\n/* M13: an 18px line under the box while a Bot works on this room */\n.rr-working { display: flex; align-items: center; gap: 6px; height: 18px; margin-top: 2px; padding-left: 2px; font-size: var(--rr-fs-xs); color: var(--rr-muted); }\n.rr-dots { display: inline-flex; gap: 3px; }\n.rr-dots i { width: 4px; height: 4px; border-radius: 50%; background: currentColor; animation: rr-dot 1.2s ease-in-out infinite; }\n.rr-dots i:nth-child(2) { animation-delay: .15s; }\n.rr-dots i:nth-child(3) { animation-delay: .3s; }\n@keyframes rr-dot { 0%, 60%, 100% { transform: none; opacity: .5; } 30% { transform: translateY(-3px); opacity: 1; } }\n";
const progressCss = '/* ProgressRow: one 40px line of task chips under the box, Needs you first (B1). */\n.rr-progress { position: relative; display: flex; align-items: center; gap: 6px; height: 40px; padding: 0 var(--rr-pad); border-top: 1px solid var(--rr-line);\n  flex-shrink: 0; }\n.rr-progress-label { font-size: var(--rr-fs-2xs); font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: var(--rr-muted); margin-right: var(--rr-s1);\n  flex-shrink: 0; }\n.rr-progress-ruler { position: absolute; left: 0; top: 0; visibility: hidden; pointer-events: none; display: flex; gap: 6px; white-space: nowrap; }\n.rr-chip { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; height: 26px; padding: 0 10px 0 9px; border: 1px solid var(--rr-line);\n  border-radius: var(--rr-r-pill); background: none; color: var(--rr-text); font-size: var(--rr-fs-xs); cursor: pointer;\n  transition: border-color var(--rr-fast), background-color var(--rr-fast); }\n.rr-chip:hover { border-color: var(--rr-line-strong); background: var(--rr-hover); }\n.rr-chip b { white-space: nowrap; font-weight: 600; }\n.rr-chip-text { max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--rr-muted); }\n.rr-chip-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--rr-muted); flex-shrink: 0; }\n.rr-chip.is-you { border-color: var(--rr-danger); background: var(--rr-danger-soft); }\n.rr-chip.is-you b { color: var(--rr-danger-text); }\n.rr-chip.is-you .rr-chip-dot { background: var(--rr-danger); }\n.rr-chip.is-work b { color: var(--rr-accent); }\n.rr-chip.is-work .rr-chip-dot { background: var(--rr-accent); animation: rr-breathe 1.6s ease-in-out infinite; }\n.rr-chip.is-wait b { color: var(--rr-warn-text); }\n.rr-chip.is-wait .rr-chip-dot { background: var(--rr-warn); }\n.rr-chip.is-done b, .rr-chip.is-done svg { color: var(--rr-ok-text); }\n.rr-chip.is-stopped b { color: var(--rr-muted); }\n.rr-chip.is-more { color: var(--rr-muted); }\n.rr-chip.is-more[aria-expanded="true"] { background: var(--rr-press); color: var(--rr-text-strong); }\n\n/* the "+N more" list, opening upward */\n.rr-more-wrap { position: relative; flex-shrink: 0; }\n.rr-more-list { position: absolute; bottom: calc(100% + 8px); right: 0; z-index: 12; width: 360px; max-width: calc(100vw - 32px); max-height: 320px; overflow-y: auto;\n  display: flex; flex-direction: column; gap: 2px; padding: 6px; border: 1px solid var(--rr-line); border-radius: var(--rr-r); background: var(--rr-raise);\n  box-shadow: var(--rr-shadow-lg); animation: rr-pop var(--rr-fast) var(--rr-ease); }\n.rr-chip.is-row { width: 100%; height: 32px; border-radius: var(--rr-r-sm); border-color: transparent; justify-content: flex-start; }\n.rr-chip.is-row .rr-chip-text { max-width: none; flex: 1; min-width: 0; text-align: left; }\n.rr-chip.is-row.is-you { border-color: transparent; }\n';
const threadCss = `/* ThreadPanel: the right column (UI-REVIEW T1-T3, N2).
   Wide: a 400px column. 901-1100px: floats over the room with a shadow. Narrow: covers it. */
.rr-thread { --rr-pad: var(--rr-s4); width: var(--rr-thread-w); flex-shrink: 0; display: flex; flex-direction: column; min-height: 0;
  border-left: 1px solid var(--rr-line); background: var(--rr-bg); animation: rr-slide var(--rr-mid) var(--rr-ease); }
@media (max-width: 1100px) and (min-width: 901px) {
  .rr-thread:not(.is-overlay) { position: absolute; z-index: 20; top: 0; right: 0; bottom: 0; box-shadow: var(--rr-shadow-lg); }
}
.rr-thread.is-overlay { position: absolute; inset: 0; z-index: 20; width: auto; border-left: 0; animation-name: rr-sheet; }
@keyframes rr-sheet { from { transform: translateX(100%); } }

/* head: "Thread  #room" and close, the same 52px as the room's header */
.rr-thread-head { display: flex; align-items: center; gap: var(--rr-s1); height: var(--rr-head-h); flex-shrink: 0; padding: 0 10px 0 var(--rr-s4);
  border-bottom: 1px solid var(--rr-line); }
.rr-thread.is-overlay .rr-thread-head { padding-left: 6px; }
.rr-thread-title { display: flex; align-items: baseline; gap: var(--rr-s2); min-width: 0; }
.rr-thread-title b { font-size: 16px; font-weight: 700; color: var(--rr-text-strong); flex-shrink: 0; }
.rr-thread-room { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--rr-muted); font-size: var(--rr-fs-xs); }
.rr-thread-head .rr-icon { width: 28px; height: 28px; border-radius: var(--rr-r-sm); }
.rr-thread-back { display: inline-flex; align-items: center; gap: 2px; height: 30px; padding: 0 10px 0 4px; margin-right: var(--rr-s1); border: 0;
  border-radius: var(--rr-r-sm); background: none; color: var(--rr-accent); font-size: var(--rr-fs); font-weight: 600; cursor: pointer; }
.rr-thread-back:hover { background: var(--rr-hover); }

/* the thread's first message: on top, its own scroll when it is long */
.rr-thread-root { max-height: 40%; overflow-y: auto; padding: var(--rr-s2) 0 var(--rr-s1); flex-shrink: 0; }
.rr-thread-root .rr-tools { top: var(--rr-s1); }
.rr-thread-gone { margin: 0 var(--rr-pad); padding: 10px var(--rr-s3); border-radius: var(--rr-r); background: var(--rr-hover);
  color: var(--rr-muted); font-size: var(--rr-fs-sm); }

/* "3 replies": the same line and pill as a day line in the room */
.rr-thread-sep { position: relative; display: flex; align-items: center; flex-shrink: 0; margin: 4px var(--rr-pad) 6px; }
.rr-thread-sep::after { content: ""; flex: 1; margin-left: 10px; border-top: 1px solid var(--rr-line); }
.rr-thread-sep span { padding: 1px 10px; border: 1px solid var(--rr-line); border-radius: var(--rr-r-pill); background: var(--rr-bg);
  color: var(--rr-muted); font-size: var(--rr-fs-xs); font-weight: 600; white-space: nowrap; }

/* no replies yet */
.rr-thread-empty { display: flex; flex-direction: column; align-items: center; gap: var(--rr-s1); margin: auto; padding: 24px var(--rr-pad); max-width: 280px;
  text-align: center; color: var(--rr-muted); font-size: var(--rr-fs-sm); line-height: 1.4; }
.rr-thread-empty b { color: var(--rr-text-strong); font-size: var(--rr-fs); font-weight: 600; }
.rr-thread-empty-icon { display: grid; place-items: center; width: 36px; height: 36px; margin-bottom: 2px; border-radius: var(--rr-r);
  background: var(--rr-accent-soft); color: var(--rr-accent); }
.rr-scroll > .rr-empty:has(.rr-thread-empty) { margin: auto; padding: 0; text-align: center; }
`;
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
const GROUP_MS = 5 * 60 * 1e3;
function dayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}
function dayLabel(ms, now = Date.now()) {
  if (!ms) return "";
  const k = dayKey(ms);
  if (k === dayKey(now)) return "Today";
  if (k === dayKey(now - 864e5)) return "Yesterday";
  const d = new Date(ms);
  const o = { weekday: "short", month: "short", day: "numeric" };
  if (d.getFullYear() !== new Date(now).getFullYear()) o.year = "numeric";
  return d.toLocaleDateString("en-US", o);
}
function layout(items, { firstUnread = null, now = Date.now(), after = null } = {}) {
  const out = [];
  let prev = null;
  for (const m of items || []) {
    const sameDay = prev ? dayKey(prev.ts) === dayKey(m.ts) : after != null && dayKey(after) === dayKey(m.ts);
    const day = sameDay ? "" : dayLabel(m.ts, now);
    const unread = !!firstUnread && m.id === firstUnread;
    const cont = !!prev && sameDay && !unread && prev.by === m.by && m.ts - prev.ts < GROUP_MS && !(prev.replies > 0) && !prev.files?.length;
    out.push({ m, day, unread, cont });
    prev = m;
  }
  return out;
}
function firstUnreadId(items, unread) {
  const list = items || [];
  if (!(unread > 0) || !list.length) return null;
  return list[Math.max(0, list.length - unread)].id;
}
function initials(name) {
  const w = String(name || "?").replace(/[^\p{L}\p{N} ._-]/gu, "").split(/[\s._-]+/).filter(Boolean);
  if (!w.length) return "?";
  return (w.length > 1 ? w[0][0] + w[1][0] : w[0].slice(0, 2)).toUpperCase().slice(0, 2);
}
function hue(id) {
  let h = 0;
  for (const c of String(id || "")) h = (h * 31 + c.codePointAt(0)) % 360;
  return h;
}
function mentionAt(text, caret) {
  const s = String(text || "");
  const upTo = s.slice(0, caret);
  const hit = upTo.match(/(^|\s)@([\w.-]*)$/);
  if (!hit) return null;
  const start = upTo.length - hit[2].length - 1;
  let end = caret;
  while (end < s.length && /[\w.-]/.test(s[end])) end += 1;
  return { query: hit[2], start, end };
}
function mentionOptions(room, query, limit = 8) {
  const q = String(query || "").toLowerCase();
  const all = (room?.members || []).filter((m) => m.name && !(m.kind === "person" && m.mine));
  const fit = all.filter((m) => !q || m.name.toLowerCase().includes(q) || (m.owner || "").toLowerCase().startsWith(q));
  const score = (m) => (m.name.toLowerCase().startsWith(q) ? 0 : 1) * 2 + (m.kind === "bot" ? 0 : 1);
  return fit.sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name)).slice(0, limit);
}
function applyMention(text, at, member) {
  const s = String(text || "");
  const ins = `@${member.name} `;
  const after = s.slice(at.end).replace(/^ /, "");
  return { text: s.slice(0, at.start) + ins + after, caret: at.start + ins.length };
}
const escapeRe = (s) => s.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&");
function mentionsMe(m, room, me) {
  if (!m || !me || m.by === me) return false;
  if ((m.mentions || []).includes(me)) return true;
  const mine = (room?.members || []).filter((x) => x.kind === "person" && x.id === me).map((x) => x.name);
  return mine.some((n) => new RegExp("(^|\\s)@" + escapeRe(n) + "(?![\\w.-])", "i").test(m.text || ""));
}
function draftKey(code, thread) {
  return `${code}:${thread || ""}`;
}
function timeLabel(ms) {
  if (!ms) return "";
  return new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}
function fullTime(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  return `${d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })}, ${timeLabel(ms)}`;
}
function startsBlock(r, lit) {
  return !r.cont || !!lit;
}
function isMyAt(at, room, me) {
  const mine = (room?.members || []).find((x) => x.id === me);
  return !!mine && String(at || "").replace(/^@/, "").toLowerCase() === mine.name.toLowerCase();
}
function mentionNote(m) {
  if (m.kind === "bot") return `${m.owner}'s Bot`;
  return m.mine ? "you" : "person";
}
function botLine(m) {
  return `${m.name} · ${m.owner}'s Bot${m.mine === false ? ", from their crew" : ""}`;
}
function jumpLabel(unseen) {
  if (unseen > 0) return `${unseen} new message${unseen === 1 ? "" : "s"}`;
  return "Jump to latest";
}
function messageLink(href, code, id) {
  return `${String(href || "").split("#")[0]}#room=${encodeURIComponent(code)}&msg=${encodeURIComponent(id)}`;
}
function readMessageLink(hash) {
  const q = new URLSearchParams(String(hash || "").replace(/^#/, ""));
  const room = q.get("room");
  return room ? { room, msg: q.get("msg") || null } : null;
}
function composerKey(e, { open = false, pick = 0, count = 0 } = {}) {
  if (open && count > 0) {
    if (e.key === "ArrowDown") return { do: "move", pick: (pick + 1) % count };
    if (e.key === "ArrowUp") return { do: "move", pick: (pick + count - 1) % count };
    if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey) return { do: "choose" };
    if (e.key === "Escape") return { do: "close" };
  }
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) return { do: "send" };
  return null;
}
function fileKind(name) {
  const m = String(name || "").match(/\.([a-z0-9]{1,6})$/i);
  return m ? m[1].toUpperCase() : "FILE";
}
function workingBots(board, room) {
  const out = [];
  for (const r of board?.rows || []) {
    if (r.state !== "working") continue;
    for (const id of r.to || []) {
      const m = memberOf(room, id);
      if (m.kind === "bot" && !out.includes(m.name)) out.push(m.name);
    }
  }
  return out;
}
function workingWords(names) {
  const n = names.length;
  if (n === 1) return `${names[0]} is working…`;
  if (n === 2) return `${names[0]} and ${names[1]} are working…`;
  return `${names[0]}, ${names[1]} and ${n - 2} more are working…`;
}
const RANK = { you: 0, work: 1, stopped: 1, wait: 2, open: 3, done: 4 };
function orderChips(list) {
  return (list || []).map((c, i) => [c, i]).sort((a, b) => (RANK[a[0].stage] ?? 9) - (RANK[b[0].stage] ?? 9) || a[1] - b[1]).map(([c]) => c);
}
function fitCount(widths, room, gap, moreW) {
  const n = widths.length;
  const total = widths.reduce((s, w) => s + w, 0) + gap * Math.max(0, n - 1);
  if (total <= room) return n;
  let used = 0;
  for (let i = 0; i < n; i += 1) {
    const next = used + (i ? gap : 0) + widths[i];
    if (next + gap + moreW > room) return Math.max(1, i);
    used = next;
  }
  return n;
}
function otherPerson(room, me) {
  const names = (room?.members || []).filter((m) => m.kind === "person" && !m.mine && m.name).map((m) => m.name);
  if (names.length) return names.length > 2 ? `${names.slice(0, 2).join(", ")} +${names.length - 2}` : names.join(", ");
  const alias = room?.host === false ? room?.host_alias : room?.friend;
  return alias || "";
}
function defaultTitle(room) {
  const t = String(room?.title || "").trim();
  if (!t) return true;
  const a = room?.host_alias || "";
  const f = room?.friend || "";
  return t === `${a} + ${f}` || t === `${f} + ${a}` || /^[\w.@-]+ \+ [\w.@-]*$/.test(t);
}
function myName(room, me) {
  const p = (room?.members || []).find((m) => m.kind === "person" && m.mine);
  return p?.name || (room?.host ? room?.host_alias || "" : room?.friend || "");
}
function roomName(room, who) {
  if (!defaultTitle(room)) return room.title.trim();
  const me = myName(room);
  const other = otherPerson(room);
  if (other && other !== me) return other;
  if (other === me && me) return `${me} (you)`;
  return room?.title?.trim() || room?.code || "";
}
function roomRows(rooms, me) {
  const names = (rooms || []).map((r) => roomName(r));
  const n = /* @__PURE__ */ new Map();
  for (const x of names) n.set(x, (n.get(x) || 0) + 1);
  const out = {};
  (rooms || []).forEach((r, i) => {
    out[r.code] = { name: names[i], code: n.get(names[i]) > 1 ? r.code : "" };
  });
  return out;
}
function unreadText(n) {
  const k = Math.max(0, Math.floor(Number(n) || 0));
  if (!k) return "";
  return k > 99 ? "99+" : String(k);
}
function replyText(n) {
  const k = Math.max(0, Math.floor(Number(n) || 0));
  if (!k) return "No replies yet";
  return `${k} ${k === 1 ? "reply" : "replies"}`;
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
async function copyText(text, { nav = globalThis.navigator, doc = globalThis.document } = {}) {
  const s = String(text ?? "");
  try {
    if (nav?.clipboard?.writeText) {
      await nav.clipboard.writeText(s);
      return true;
    }
  } catch {
  }
  return copyByTextarea(s, doc);
}
function copyByTextarea(s, doc) {
  if (!doc?.createElement || !doc.body) return false;
  const prev = doc.activeElement;
  const ta = doc.createElement("textarea");
  ta.value = s;
  ta.setAttribute("readonly", "");
  ta.setAttribute("aria-hidden", "true");
  ta.style.position = "fixed";
  ta.style.top = "0";
  ta.style.left = "-9999px";
  ta.style.opacity = "0";
  doc.body.appendChild(ta);
  let ok = false;
  try {
    ta.select();
    ta.setSelectionRange?.(0, s.length);
    ok = !!doc.execCommand?.("copy");
  } catch {
    ok = false;
  }
  doc.body.removeChild(ta);
  prev?.focus?.();
  return ok;
}
const BASE = "/api/apps/team-mode";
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
function useMedia(q) {
  const get = () => typeof window !== "undefined" && !!window.matchMedia?.(q).matches;
  const [on, setOn] = useState(get);
  useEffect(() => {
    const mq = window.matchMedia?.(q);
    if (!mq) return void 0;
    const f = () => setOn(mq.matches);
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, [q]);
  return on;
}
function Avatar({ m, size = 36 }) {
  return (
    // a message avatar (36) takes its size from the CSS, so the narrow rule (32px) can win
    /* @__PURE__ */ jsxs("span", { className: "rr-av-wrap", title: whoLine(m), style: size === 36 ? void 0 : { "--av": `${size}px` }, children: [
      /* @__PURE__ */ jsx("span", { className: `rr-av ${m.kind === "bot" ? "is-bot" : "is-person"}`, style: { "--h": hue(m.id) }, "aria-hidden": "true", children: m.kind === "bot" ? /* @__PURE__ */ jsx(Bot, { size: Math.round(size * 0.5) }) : initials(m.name) }),
      m.kind === "bot" && m.mine === false && size >= 24 && /* @__PURE__ */ jsx("span", { className: "rr-theirs", role: "img", "aria-label": `From ${m.owner}'s crew`, "data-testid": "rr-theirs", children: /* @__PURE__ */ jsx(Globe, { size: 9 }) })
    ] })
  );
}
function useNote() {
  const [text, setText] = useState("");
  const timer = useRef(null);
  const say = useCallback((t) => {
    clearTimeout(timer.current);
    setText(t);
    timer.current = setTimeout(() => setText(""), 2e3);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [text, say];
}
function Note({ text }) {
  return /* @__PURE__ */ jsx("div", { className: "rr-note-wrap", "aria-live": "polite", children: text && /* @__PURE__ */ jsx("div", { className: "rr-note", role: "status", "data-testid": "rr-note", children: text }) });
}
function useCopy(ms = 1500) {
  const [shown2, setShown] = useState(null);
  const timer = useRef(null);
  const copy = useCallback(async (key, text) => {
    const ok = await copyText(text);
    clearTimeout(timer.current);
    setShown({ key, ok });
    timer.current = setTimeout(() => setShown(null), ms);
    return ok;
  }, [ms]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [shown2, copy];
}
function SkeletonRows() {
  return /* @__PURE__ */ jsx("div", { className: "rr-skel-list", "aria-hidden": "true", children: [[68, 40], [52, 85], [74, 60]].map(([a, b], i) => /* @__PURE__ */ jsxs("div", { className: "rr-skel-row", children: [
    /* @__PURE__ */ jsx("span", { className: "rr-skel rr-skel-av" }),
    /* @__PURE__ */ jsxs("div", { className: "rr-skel-lines", children: [
      /* @__PURE__ */ jsx("span", { className: "rr-skel", style: { width: `${a / 3}%` } }),
      /* @__PURE__ */ jsx("span", { className: "rr-skel", style: { width: `${b}%` } })
    ] })
  ] }, i)) });
}
const ROOM_MS = 2e3;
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
function RoomList({ rooms, current, pick, api, reload, slack, onClose }) {
  const [form, setForm] = useState("");
  const done = async (r) => {
    setForm("");
    await reload();
    if (r?.code) pick(r.code);
  };
  const labels = useMemo(() => roomRows(rooms), [rooms]);
  useEffect(() => {
    if (!form) return void 0;
    const k = (e) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        setForm("");
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [form]);
  return /* @__PURE__ */ jsxs("nav", { className: `rr-rail ${onClose ? "is-drawer" : ""}`, "aria-label": "Rooms", children: [
    /* @__PURE__ */ jsxs("div", { className: "rr-rail-head", children: [
      /* @__PURE__ */ jsx("b", { children: "Team Mode" }),
      /* @__PURE__ */ jsx("span", { className: "rr-spacer" }),
      /* @__PURE__ */ jsx(
        "button",
        {
          type: "button",
          className: "rr-icon",
          title: "New room",
          "aria-label": "New room",
          "aria-expanded": form === "new",
          onClick: () => setForm(form === "new" ? "" : "new"),
          "data-testid": "rr-new",
          children: /* @__PURE__ */ jsx(Plus, { size: 16 })
        }
      ),
      /* @__PURE__ */ jsx(
        "button",
        {
          type: "button",
          className: "rr-icon",
          title: "Join room",
          "aria-label": "Join room",
          "aria-expanded": form === "join",
          onClick: () => setForm(form === "join" ? "" : "join"),
          "data-testid": "rr-join",
          children: /* @__PURE__ */ jsx(LogIn, { size: 15 })
        }
      ),
      onClose && /* @__PURE__ */ jsx("button", { type: "button", className: "rr-icon", "aria-label": "Close the room list", onClick: onClose, children: /* @__PURE__ */ jsx(X, { size: 15 }) })
    ] }),
    form && /* @__PURE__ */ jsx("div", { className: "rr-dialog-wrap", onMouseDown: (e) => {
      if (e.target === e.currentTarget) setForm("");
    }, "data-testid": "rr-dialog", children: /* @__PURE__ */ jsx(RoomForm, { kind: form, api, slack, onDone: done, onClose: () => setForm("") }, form) }),
    /* @__PURE__ */ jsxs("div", { className: "rr-section", children: [
      "Rooms",
      /* @__PURE__ */ jsx("span", { className: "rr-section-n", children: rooms.length })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "rr-rooms", children: [
      rooms.map((r) => {
        const on = r.code === current;
        const n = on ? "" : unreadText(r.unread);
        const { name, code } = labels[r.code] || { name: r.title, code: "" };
        return /* @__PURE__ */ jsxs(
          "button",
          {
            type: "button",
            className: `rr-room ${n ? "is-unread" : ""}`,
            "aria-current": on,
            onClick: () => pick(r.code),
            "data-testid": "rr-room",
            title: `${r.title} · ${r.code}`,
            children: [
              /* @__PURE__ */ jsx("span", { className: "rr-room-icon", "aria-hidden": "true", children: r.transport === "slack" ? /* @__PURE__ */ jsx(MessageSquare, { size: 16 }) : /* @__PURE__ */ jsx(Hash, { size: 16 }) }),
              /* @__PURE__ */ jsx("span", { className: "rr-room-name", "data-testid": "rr-room-name", children: name }),
              code && /* @__PURE__ */ jsx("span", { className: "rr-room-code", "data-testid": "rr-room-code", children: code }),
              n && /* @__PURE__ */ jsx("span", { className: "rr-badge", role: "img", "aria-label": `${r.unread} new messages`, "data-testid": "rr-unread", children: n })
            ]
          },
          r.code
        );
      }),
      !rooms.length && /* @__PURE__ */ jsxs("div", { className: "rr-rail-empty", "data-testid": "rr-rail-empty", children: [
        /* @__PURE__ */ jsx("span", { className: "rr-rail-empty-icon", "aria-hidden": "true", children: /* @__PURE__ */ jsx(Hash, { size: 18 }) }),
        /* @__PURE__ */ jsx("b", { children: "No rooms yet" }),
        /* @__PURE__ */ jsx("span", { children: "A room is you and the people you share it with, each with their Bots." }),
        /* @__PURE__ */ jsxs("span", { className: "rr-rail-empty-acts", children: [
          /* @__PURE__ */ jsx("button", { type: "button", className: "rr-link", onClick: () => setForm("new"), children: "New room" }),
          /* @__PURE__ */ jsx("span", { "aria-hidden": "true", children: "·" }),
          /* @__PURE__ */ jsx("button", { type: "button", className: "rr-link", onClick: () => setForm("join"), children: "Join room" })
        ] })
      ] })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "rr-rail-foot rr-muted", children: [
      /* @__PURE__ */ jsx("kbd", { children: "Alt" }),
      " ",
      /* @__PURE__ */ jsx("kbd", { children: "↑" }),
      " ",
      /* @__PURE__ */ jsx("kbd", { children: "↓" }),
      " switch rooms"
    ] })
  ] });
}
function RoomForm({ kind, api, slack, onDone, onClose }) {
  const { bots } = useBots(api);
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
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
      const r = isNew ? await api.post(`${BASE}/rooms`, { friend: text.trim(), bot, transport: via, ...title.trim() ? { title: title.trim() } : {} }) : await api.post(`${BASE}/rooms/join`, { code: text.trim(), bot });
      onDone(r);
    } catch (ex) {
      setErr(errorWords(ex));
    } finally {
      setBusy(false);
    }
  };
  return /* @__PURE__ */ jsxs(
    "form",
    {
      className: "rr-form",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": isNew ? "New room" : "Join room",
      onSubmit: go,
      onKeyDown: (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
      },
      "data-testid": `rr-form-${kind}`,
      children: [
        /* @__PURE__ */ jsxs("div", { className: "rr-row rr-form-head", children: [
          /* @__PURE__ */ jsx("b", { children: isNew ? "New room" : "Join room" }),
          /* @__PURE__ */ jsx("span", { className: "rr-spacer" }),
          /* @__PURE__ */ jsx("button", { type: "button", className: "rr-icon is-sm", "aria-label": "Close", onClick: onClose, children: /* @__PURE__ */ jsx(X, { size: 14 }) })
        ] }),
        /* @__PURE__ */ jsx("span", { className: "rr-form-hint", children: isNew ? "Start with one person; share it with more later." : "Paste the code you were sent." }),
        isNew && /* @__PURE__ */ jsxs("label", { className: "rr-field", children: [
          /* @__PURE__ */ jsxs("span", { children: [
            "Room name ",
            /* @__PURE__ */ jsx("i", { children: "(optional)" })
          ] }),
          /* @__PURE__ */ jsx(
            Input,
            {
              value: title,
              onChange: (e) => setTitle(e.target.value),
              autoFocus: true,
              maxLength: 80,
              placeholder: "Release notes",
              "aria-label": "Room name",
              "data-testid": "rr-form-title"
            }
          )
        ] }),
        /* @__PURE__ */ jsxs("label", { className: `rr-field ${err ? "is-bad" : ""}`, children: [
          /* @__PURE__ */ jsx("span", { children: isNew ? "Friend's alias" : "Room code" }),
          /* @__PURE__ */ jsx(
            Input,
            {
              value: text,
              onChange: (e) => setText(e.target.value),
              autoFocus: !isNew,
              placeholder: isNew ? "bob" : "K7Q-29M",
              "aria-label": isNew ? "Friend's alias" : "Room code",
              "data-testid": "rr-form-text"
            }
          )
        ] }),
        bots && !usable.length ? /* @__PURE__ */ jsx("div", { className: "rr-err", children: "You have no Bots yet." }) : /* @__PURE__ */ jsxs("label", { className: "rr-field", children: [
          /* @__PURE__ */ jsx("span", { children: "Your Bot" }),
          /* @__PURE__ */ jsx("select", { className: "rr-select", value: bot, onChange: (e) => setBot(e.target.value), "aria-label": "Your Bot", "data-testid": "rr-form-bot", children: usable.map((b) => /* @__PURE__ */ jsx("option", { value: b.slug, children: b.name }, b.slug)) })
        ] }),
        isNew && /* @__PURE__ */ jsxs("label", { className: "rr-field", children: [
          /* @__PURE__ */ jsx("span", { children: "Where the room lives" }),
          /* @__PURE__ */ jsxs("select", { className: "rr-select", value: via, onChange: (e) => setVia(e.target.value), "aria-label": "Where the room lives", "data-testid": "rr-form-via", children: [
            /* @__PURE__ */ jsx("option", { value: "kiro-files", children: "Kiro Files" }),
            /* @__PURE__ */ jsx("option", { value: "slack", disabled: !slack?.ready, children: slack?.ready ? "Slack" : "Slack (set a Slack token first, see HOWTO)" })
          ] })
        ] }),
        err && /* @__PURE__ */ jsx("div", { className: "rr-err", role: "alert", "data-testid": "rr-form-err", children: err }),
        /* @__PURE__ */ jsxs("div", { className: "rr-form-acts", children: [
          /* @__PURE__ */ jsx(Btn, { type: "button", onClick: onClose, "data-testid": "rr-form-cancel", children: "Cancel" }),
          /* @__PURE__ */ jsx(Btn, { primary: true, type: "submit", disabled: busy || !text.trim() || !bot, "data-testid": "rr-form-go", children: isNew ? "Create room" : "Join room" })
        ] })
      ]
    }
  );
}
function RoomHeader({ room, stopped, api, reload, narrow, openRail, say }) {
  const [menu, setMenu] = useState(false);
  const [shown2, copyIt] = useCopy();
  const copied = shown2?.ok === true;
  const [busy, setBusy] = useState(false);
  const copy = () => copyIt("code", room.code).then((ok) => say?.(ok ? "Room code copied" : `Couldn't copy. The room code is ${room.code}`));
  const resume = async () => {
    setBusy(true);
    try {
      await api.post(`${BASE}/resume`, {});
      await reload();
    } catch (e) {
      say?.(errorWords(e));
    } finally {
      setBusy(false);
    }
  };
  const where = room.transport === "slack" ? "Slack" : "Kiro Files";
  return /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsxs("header", { className: "rr-head", children: [
      narrow && /* @__PURE__ */ jsx("button", { type: "button", className: "rr-icon", "aria-label": "Rooms", title: "Rooms", onClick: openRail, "data-testid": "rr-rail-open", children: /* @__PURE__ */ jsx(Menu, { size: 17 }) }),
      /* @__PURE__ */ jsxs(
        "button",
        {
          type: "button",
          className: "rr-title",
          "aria-expanded": menu,
          "aria-haspopup": "dialog",
          onClick: () => setMenu(!menu),
          "data-testid": "rr-title",
          title: `${room.title} · room settings`,
          children: [
            /* @__PURE__ */ jsx(Hash, { size: 17, className: "rr-title-hash", "aria-hidden": "true" }),
            /* @__PURE__ */ jsx("span", { className: "rr-title-text", children: room.title }),
            /* @__PURE__ */ jsx(ChevronDown, { size: 15, className: "rr-title-chev" })
          ]
        }
      ),
      !narrow && /* @__PURE__ */ jsx("span", { className: "rr-where", title: `This room lives in ${where}`, children: where }),
      /* @__PURE__ */ jsx("span", { className: "rr-spacer" }),
      /* @__PURE__ */ jsx(Heads, { room, onClick: () => setMenu(true) }),
      /* @__PURE__ */ jsxs(
        "button",
        {
          type: "button",
          className: "rr-code",
          onClick: copy,
          title: `Room code ${room.code}: copy it and send it to your friend`,
          "aria-label": `Copy the room code ${room.code}`,
          "data-testid": "rr-code",
          children: [
            !narrow && /* @__PURE__ */ jsx("b", { children: room.code }),
            copied ? /* @__PURE__ */ jsx(Check, { size: 14, className: "rr-ok" }) : /* @__PURE__ */ jsx(Copy, { size: 14 })
          ]
        }
      ),
      /* @__PURE__ */ jsx("button", { type: "button", className: "rr-icon", "aria-label": "Room settings", title: "Room settings", "aria-expanded": menu, onClick: () => setMenu(!menu), children: /* @__PURE__ */ jsx(Settings$1, { size: 17 }) })
    ] }),
    menu && /* @__PURE__ */ jsx(Settings, { room, stopped, api, reload, onClose: () => setMenu(false) }),
    (stopped || room.stopped_by) && /* @__PURE__ */ jsxs("div", { className: "rr-banner is-stop", role: "status", "data-testid": "rr-stopped", children: [
      /* @__PURE__ */ jsx(Square, { size: 14, "aria-hidden": "true" }),
      /* @__PURE__ */ jsx("b", { children: room.stopped_by ? `${room.stopped_by} stopped all Bots in this room.` : "All Bots in this room are stopped." }),
      /* @__PURE__ */ jsx("span", { className: "rr-banner-sub", children: "Messages still reach people." }),
      /* @__PURE__ */ jsx("span", { className: "rr-spacer" }),
      stopped && /* @__PURE__ */ jsx("button", { type: "button", className: "rr-banner-btn", disabled: busy, onClick: resume, "data-testid": "rr-banner-resume", children: "Resume" })
    ] }),
    room.state === "waiting_share" && /* @__PURE__ */ jsx(ShareStep, { room, say }),
    room.state === "waiting_friend" && /* @__PURE__ */ jsx("div", { className: "rr-banner is-quiet", "data-testid": "rr-waiting", children: room.transport === "slack" ? `Waiting for ${room.friend} to join.` : "Shared. Waiting for someone to join with the room code." })
  ] });
}
function Heads({ room, onClick }) {
  const all = room.members || [];
  return /* @__PURE__ */ jsxs("button", { type: "button", className: "rr-heads", onClick, title: all.map(whoLine).join("\n"), "aria-label": `${all.length} members`, "data-testid": "rr-heads", children: [
    /* @__PURE__ */ jsx("span", { className: "rr-heads-stack", children: all.slice(0, 3).map((m) => /* @__PURE__ */ jsx(Avatar, { m, size: 24 }, m.id)) }),
    /* @__PURE__ */ jsx("span", { className: "rr-heads-n", children: all.length })
  ] });
}
function ShareStep({ room, say }) {
  const where = room.transport === "slack" ? "Slack" : "Kiro Files";
  const copy = () => copyText(room.share_command).then((ok) => say?.(ok ? "Share command copied" : "Couldn't copy. Hover the button to see the command"));
  return /* @__PURE__ */ jsxs("div", { className: "rr-banner is-warn", "data-testid": "rr-share", children: [
    /* @__PURE__ */ jsxs("span", { children: [
      "Share this room with ",
      /* @__PURE__ */ jsx("b", { children: room.friend }),
      " in ",
      where,
      room.transport === "slack" ? "" : " (and anyone else, or a group, as Editor)",
      ", then send them the room code."
    ] }),
    /* @__PURE__ */ jsx("span", { className: "rr-spacer" }),
    room.doc_url && /* @__PURE__ */ jsxs("a", { className: "rr-link", href: room.doc_url, target: "_blank", rel: "noreferrer", children: [
      "Open in ",
      where,
      " ",
      /* @__PURE__ */ jsx(ExternalLink, { size: 12 })
    ] }),
    room.share_command && /* @__PURE__ */ jsxs(
      "button",
      {
        type: "button",
        className: "rr-banner-btn is-quiet",
        onClick: copy,
        title: room.share_command,
        "aria-label": "Copy the share command for a terminal",
        "data-testid": "rr-share-copy",
        children: [
          /* @__PURE__ */ jsx(Copy, { size: 12 }),
          "Copy command"
        ]
      }
    )
  ] });
}
const tokens = (n) => n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : `${Math.round((n || 0) / 1e3)}k`;
function Settings({ room, stopped, api, reload, onClose }) {
  const r = room.rules || { text: "", editable: false, max: 2e3 };
  const b = room.budget || { used: 0, cap: 0 };
  const [rules, setRules] = useState(r.text);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sure, setSure] = useState(false);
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
  const pct = b.cap ? Math.min(100, Math.round(b.used / b.cap * 100)) : 0;
  return /* @__PURE__ */ jsxs("div", { className: "rr-menu", role: "dialog", "aria-label": "Room settings", ref: box, "data-testid": "rr-menu", children: [
    /* @__PURE__ */ jsxs("div", { className: "rr-row rr-menu-head", children: [
      /* @__PURE__ */ jsxs("b", { children: [
        "#",
        room.title
      ] }),
      /* @__PURE__ */ jsx("span", { className: "rr-spacer" }),
      /* @__PURE__ */ jsx("button", { type: "button", className: "rr-icon is-sm", "aria-label": "Close settings", onClick: onClose, children: /* @__PURE__ */ jsx(X, { size: 14 }) })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "rr-menu-sec", children: [
      /* @__PURE__ */ jsx("span", { className: "rr-label", children: "Members" }),
      (room.members || []).map((m) => /* @__PURE__ */ jsxs("div", { className: "rr-member", children: [
        /* @__PURE__ */ jsx(Avatar, { m, size: 24 }),
        /* @__PURE__ */ jsx("b", { children: m.name }),
        /* @__PURE__ */ jsx("span", { className: "rr-muted", children: m.kind === "bot" ? `Bot · ${m.owner}` : m.mine ? "you" : "person" })
      ] }, m.id))
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "rr-menu-sec", children: [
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
      ] })
    ] }),
    room.wake_filter?.ready && /* @__PURE__ */ jsxs("label", { className: "rr-row rr-off", "data-testid": "rr-wake", children: [
      /* @__PURE__ */ jsx("input", { type: "checkbox", checked: !!room.wake_filter?.on, readOnly: true }),
      "Check before waking a Bot"
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "rr-menu-sec", "data-testid": "rr-budget", children: [
      /* @__PURE__ */ jsxs("div", { className: "rr-row", children: [
        /* @__PURE__ */ jsxs("span", { children: [
          "Budget ",
          /* @__PURE__ */ jsx("b", { children: tokens(b.used) }),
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
      /* @__PURE__ */ jsx("div", { className: "rr-meter", role: "meter", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": pct, "aria-label": "Budget used", children: /* @__PURE__ */ jsx("span", { style: { width: `${pct}%` } }) })
    ] }),
    err && /* @__PURE__ */ jsx("div", { className: "rr-err", role: "alert", children: err }),
    !room.host && room.state !== "removed" && /* @__PURE__ */ jsxs("div", { className: "rr-row", children: [
      /* @__PURE__ */ jsx("span", { className: "rr-spacer" }),
      /* @__PURE__ */ jsx(
        Btn,
        {
          disabled: busy,
          onClick: () => run(() => api.post(`${BASE}/rooms/${encodeURIComponent(room.code)}/leave`, {})),
          "data-testid": "rr-leave",
          children: "Leave room"
        }
      )
    ] }),
    /* @__PURE__ */ jsx("div", { className: "rr-menu-foot", children: stopped ? /* @__PURE__ */ jsx(Btn, { disabled: busy, onClick: () => run(() => api.post(`${BASE}/resume`, {})), "data-testid": "rr-resume", children: "Resume all Bots" }) : !sure ? /* @__PURE__ */ jsxs("button", { type: "button", className: "rr-stop-btn", disabled: busy, onClick: () => setSure(true), "data-testid": "rr-stop", children: [
      /* @__PURE__ */ jsx(Square, { size: 12 }),
      "Stop all Bots"
    ] }) : /* @__PURE__ */ jsxs("div", { className: "rr-confirm", role: "group", "aria-label": "Confirm stop", children: [
      /* @__PURE__ */ jsx("span", { children: "Stop every Bot in every room? Nobody's Bot wakes until someone resumes." }),
      /* @__PURE__ */ jsxs("div", { className: "rr-row", children: [
        /* @__PURE__ */ jsx("span", { className: "rr-spacer" }),
        /* @__PURE__ */ jsx(Btn, { disabled: busy, onClick: () => setSure(false), "data-testid": "rr-stop-cancel", children: "Cancel" }),
        /* @__PURE__ */ jsxs(Btn, { danger: true, disabled: busy, autoFocus: true, onClick: () => run(() => api.post(`${BASE}/stop`, {})).then(() => setSure(false)), "data-testid": "rr-stop-confirm", children: [
          /* @__PURE__ */ jsx(Square, { size: 12 }),
          "Stop all Bots"
        ] })
      ] })
    ] }) })
  ] });
}
const EDGE = 400;
function MessageList({ paged, row, testid, empty: none, hide, newLine = null, after = null }) {
  const { list, setList, older } = paged;
  const ref = useRef(null);
  const anchor = useRef(null);
  const stick = useRef(true);
  const moving = useRef(false);
  const seen = useRef(null);
  const newest = useRef(0);
  const [away, setAway] = useState(false);
  const [awayNew, setAwayNew] = useState(0);
  const [newGone, setNewGone] = useState(false);
  useEffect(() => {
    if (!newLine || newGone) return void 0;
    const f = (e) => {
      if (e.key === "Escape") setNewGone(true);
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [newLine, newGone]);
  const items = useMemo(() => list ? shown(list).filter((m) => m.id !== hide) : [], [list, hide]);
  const rows = useMemo(() => layout(items, { firstUnread: newGone ? null : newLine, after }), [items, newLine, newGone, after]);
  const fresh = /* @__PURE__ */ new Set();
  if (seen.current && stick.current) {
    for (const m of items) if (!seen.current.has(m.id)) fresh.add(m.id);
  }
  const save = () => {
    const el = ref.current;
    if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 4 && !canDown(list);
    for (const c of el.children) {
      if (!c.dataset.id || c.dataset.id.startsWith("__")) continue;
      if (c.offsetTop + c.offsetHeight > el.scrollTop) {
        anchor.current = { id: c.dataset.id, top: c.offsetTop - el.scrollTop };
        break;
      }
    }
  };
  const settling = useRef(true);
  const place = () => {
    const el = ref.current;
    if (!el || !list) return;
    const max = el.scrollHeight - el.clientHeight;
    const nl = newLine && el.querySelector('[data-testid="rr-new-line"]');
    el.scrollTop = !nl || nl.offsetTop - 16 >= max ? max : Math.max(0, nl.offsetTop - 64);
    stick.current = el.scrollTop >= max - 4 && !canDown(list);
  };
  useEffect(() => {
    const el = ref.current;
    if (!el) return void 0;
    const settle = () => {
      settling.current = false;
    };
    const opts = { passive: true };
    for (const ev of ["wheel", "touchstart", "pointerdown", "keydown"]) el.addEventListener(ev, settle, opts);
    return () => {
      for (const ev of ["wheel", "touchstart", "pointerdown", "keydown"]) el.removeEventListener(ev, settle, opts);
    };
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    moving.current = false;
    if (list && seen.current && !stick.current) {
      const late = items.filter((m) => !seen.current.has(m.id) && m.ts > newest.current).length;
      if (late) setAwayNew((n) => n + late);
    }
    if (items.length) newest.current = Math.max(newest.current, items.at(-1).ts || 0);
    if (list) seen.current = /* @__PURE__ */ new Set([...seen.current || [], ...items.map((m) => m.id)]);
    if (!el || !list) return;
    if (settling.current) {
      place();
      return;
    }
    if (stick.current) {
      el.scrollTop = el.scrollHeight;
      return;
    }
    const a = anchor.current && el.querySelector(`[data-id="${CSS.escape(anchor.current.id)}"]`);
    if (a) el.scrollTop = a.offsetTop - anchor.current.top;
  }, [rows]);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return void 0;
    const keep = () => {
      if (settling.current) place();
      else if (stick.current) el.scrollTop = el.scrollHeight;
    };
    const ro = new ResizeObserver(keep);
    ro.observe(el);
    for (const c of el.children) ro.observe(c);
    return () => ro.disconnect();
  }, [rows]);
  const onScroll = () => {
    const el = ref.current;
    if (el && list) {
      const far = el.scrollHeight - el.scrollTop - el.clientHeight > el.clientHeight;
      if (far !== away) setAway(far);
      if (!far && awayNew && !canDown(list)) setAwayNew(0);
    }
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
    setAway(false);
    setAwayNew(0);
    setList(bottom);
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  };
  const unseen = (list?.unseen || 0) + awayNew;
  return /* @__PURE__ */ jsxs("div", { className: "rr-scroll-wrap", children: [
    /* @__PURE__ */ jsxs(
      "div",
      {
        className: "rr-scroll",
        ref,
        onScroll,
        "data-testid": testid,
        "data-pages": list ? list.hi - list.lo + 1 : 0,
        role: "log",
        "aria-live": "polite",
        "aria-relevant": "additions",
        "aria-busy": !list,
        children: [
          !list && /* @__PURE__ */ jsx(SkeletonRows, {}),
          list && olderCursor(list) && list.lo === 0 && /* @__PURE__ */ jsxs("div", { className: "rr-more", "data-id": "__more", "data-testid": "rr-more", children: [
            /* @__PURE__ */ jsx("span", { className: "rr-sr", children: "Loading earlier messages…" }),
            /* @__PURE__ */ jsx(OlderRows, {})
          ] }),
          list && !olderCursor(list) && list.lo === 0 && items.length > 0 && typeof none !== "string" && /* @__PURE__ */ jsx("div", { "data-id": "__intro", children: none }),
          list && !items.length && /* @__PURE__ */ jsx("div", { className: "rr-empty", "data-id": "__none", children: none }),
          rows.map((r) => /* @__PURE__ */ jsx("div", { "data-id": r.m.id, className: fresh.has(r.m.id) ? "rr-arrive" : void 0, children: row(r) }, r.m.id))
        ]
      }
    ),
    list && (unseen > 0 || canDown(list) || away) && /* @__PURE__ */ jsxs("button", { type: "button", className: "rr-jump", onClick: jump, "data-testid": "rr-jump", children: [
      /* @__PURE__ */ jsx(ArrowDown, { size: 14 }),
      jumpLabel(unseen)
    ] })
  ] });
}
function OlderRows() {
  return /* @__PURE__ */ jsx("div", { className: "rr-more-rows", "aria-hidden": "true", children: [[22, 70], [16, 48]].map(([a, b], i) => /* @__PURE__ */ jsxs("div", { className: "rr-skel-row", children: [
    /* @__PURE__ */ jsx("span", { className: "rr-skel rr-skel-av" }),
    /* @__PURE__ */ jsxs("div", { className: "rr-skel-lines", children: [
      /* @__PURE__ */ jsx("span", { className: "rr-skel", style: { width: `${a}%` } }),
      /* @__PURE__ */ jsx("span", { className: "rr-skel", style: { width: `${b}%` } })
    ] })
  ] }, i)) });
}
function fillBox(code, text) {
  window.dispatchEvent(new CustomEvent("rr-fill", { detail: { code, text } }));
}
function Intro({ room }) {
  const bots = (room.members || []).filter((m) => m.kind === "bot");
  const ask = bots.length ? `@${bots[0].name} what can you do?` : "";
  return /* @__PURE__ */ jsxs("div", { className: "rr-intro", "data-testid": "rr-intro", children: [
    /* @__PURE__ */ jsx("div", { className: "rr-intro-icon", children: /* @__PURE__ */ jsx(Hash, { size: 24 }) }),
    /* @__PURE__ */ jsxs("h2", { children: [
      "This is the very beginning of ",
      /* @__PURE__ */ jsxs("b", { children: [
        "#",
        room.title
      ] })
    ] }),
    /* @__PURE__ */ jsx("p", { className: "rr-intro-say", children: "Everyone here sees every message. A Bot only wakes when someone types its name with @." }),
    /* @__PURE__ */ jsx("div", { className: "rr-intro-people", children: (room.members || []).map((m) => /* @__PURE__ */ jsxs("span", { className: "rr-person", children: [
      /* @__PURE__ */ jsx(Avatar, { m, size: 18 }),
      m.name
    ] }, m.id)) }),
    ask && /* @__PURE__ */ jsxs("p", { className: "rr-intro-say", children: [
      "Try: ",
      /* @__PURE__ */ jsx(
        "button",
        {
          type: "button",
          className: "rr-intro-try",
          onClick: () => fillBox(room.code, ask),
          "data-testid": "rr-intro-try",
          title: "Put this in the message box",
          children: ask
        }
      )
    ] })
  ] });
}
function Text({ text, room, me }) {
  return /* @__PURE__ */ jsx("div", { className: "rr-text", children: mentionParts(text, room).map((p, i) => p.at ? /* @__PURE__ */ jsx("span", { className: `rr-at ${isMyAt(p.at, room, me) ? "is-me" : ""}`, children: p.at }, i) : /* @__PURE__ */ jsx("span", { children: p.t }, i)) });
}
const shortTime = (ms) => timeLabel(ms).replace(/ [AP]M$/, "");
function Message({ r, room, me, onThread, active }) {
  const { m, day, unread } = r;
  const who = memberOf(room, m.by);
  const [copyState, copy] = useCopy(1200);
  const copied = copyState?.ok ? copyState.key : "";
  const failed = copyState && !copyState.ok ? copyState.key : "";
  const copyText2 = () => copy("text", m.text || "");
  const copyLink = () => copy("link", messageLink(window.location.href, room.code, m.id));
  const lit = mentionsMe(m, room, me);
  const cont = !startsBlock(r, lit);
  const onKey = (e) => {
    if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "r" && onThread) {
      e.preventDefault();
      onThread(m.id);
    } else if (k === "c") {
      e.preventDefault();
      copyText2();
    }
  };
  const when = new Date(m.ts).toISOString();
  return /* @__PURE__ */ jsxs(Fragment, { children: [
    day && /* @__PURE__ */ jsx("div", { className: "rr-day", role: "separator", "aria-label": day, children: /* @__PURE__ */ jsx("span", { children: day }) }),
    unread && /* @__PURE__ */ jsx("div", { className: "rr-new", role: "separator", "aria-label": "New messages", "data-testid": "rr-new-line", children: /* @__PURE__ */ jsx("span", { children: "New" }) }),
    /* @__PURE__ */ jsxs(
      "div",
      {
        className: `rr-msg ${cont ? "is-cont" : ""} ${active ? "is-active" : ""} ${lit ? "is-me" : ""}`,
        "data-testid": "rr-msg",
        "data-cont": cont ? "1" : "0",
        tabIndex: 0,
        onKeyDown: onKey,
        children: [
          /* @__PURE__ */ jsx("div", { className: "rr-gutter", children: cont ? /* @__PURE__ */ jsx("time", { className: "rr-hover-time", dateTime: when, title: fullTime(m.ts), children: shortTime(m.ts) }) : /* @__PURE__ */ jsx(Avatar, { m: who }) }),
          /* @__PURE__ */ jsxs("div", { className: "rr-msg-body", children: [
            !cont && /* @__PURE__ */ jsxs("div", { className: "rr-msg-head", children: [
              /* @__PURE__ */ jsx("b", { className: "rr-name", children: who.name }),
              who.kind === "bot" && /* @__PURE__ */ jsx("span", { className: "rr-tag", title: botLine(who), "data-testid": "rr-bot-tag", children: "Bot" }),
              /* @__PURE__ */ jsx("time", { className: "rr-time", dateTime: when, title: fullTime(m.ts), children: timeLabel(m.ts) }),
              m.result && /* @__PURE__ */ jsxs("span", { className: "rr-result", children: [
                /* @__PURE__ */ jsx(CircleCheck, { size: 12 }),
                "Result"
              ] })
            ] }),
            /* @__PURE__ */ jsx(Text, { text: m.text, room, me }),
            m.files?.length > 0 && /* @__PURE__ */ jsx("div", { className: "rr-files", children: m.files.map((f) => /* @__PURE__ */ jsx(FileCard, { f }, f.url)) }),
            onThread && m.replies > 0 && /* @__PURE__ */ jsxs("button", { type: "button", className: "rr-replies", onClick: () => onThread(m.id), "data-testid": "rr-replies", children: [
              /* @__PURE__ */ jsx(MessageSquare, { size: 14, "aria-hidden": "true" }),
              /* @__PURE__ */ jsxs("b", { children: [
                m.replies,
                " ",
                m.replies === 1 ? "reply" : "replies"
              ] }),
              /* @__PURE__ */ jsxs("span", { className: "rr-replies-more", children: [
                "View thread",
                /* @__PURE__ */ jsx(ChevronRight, { size: 13, "aria-hidden": "true" })
              ] })
            ] })
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "rr-tools", role: "toolbar", "aria-label": "Message actions", children: [
            onThread && /* @__PURE__ */ jsx(Tool, { label: "Reply in thread", keys: "R", onClick: () => onThread(m.id), testid: "rr-reply", children: /* @__PURE__ */ jsx(MessageSquare, { size: 16 }) }),
            /* @__PURE__ */ jsx(Tool, { label: copied === "text" ? "Copied" : failed === "text" ? "Couldn't copy" : "Copy text", keys: "C", onClick: copyText2, testid: "rr-copy", children: copied === "text" ? /* @__PURE__ */ jsx(Check, { size: 16, className: "rr-ok" }) : failed === "text" ? /* @__PURE__ */ jsx(X, { size: 16, className: "rr-bad" }) : /* @__PURE__ */ jsx(Copy, { size: 16 }) }),
            /* @__PURE__ */ jsx(Tool, { label: copied === "link" ? "Link copied" : failed === "link" ? "Couldn't copy" : "Copy link", onClick: copyLink, testid: "rr-copy-link", children: copied === "link" ? /* @__PURE__ */ jsx(Check, { size: 16, className: "rr-ok" }) : failed === "link" ? /* @__PURE__ */ jsx(X, { size: 16, className: "rr-bad" }) : /* @__PURE__ */ jsx(Link2, { size: 16 }) })
          ] })
        ]
      }
    )
  ] });
}
function Tool({ label, keys, onClick, testid, children }) {
  return /* @__PURE__ */ jsxs("button", { type: "button", className: "rr-tool", "aria-label": label, onClick, "data-testid": testid, "aria-keyshortcuts": keys, children: [
    children,
    /* @__PURE__ */ jsxs("span", { className: "rr-tip", role: "tooltip", children: [
      label,
      keys && /* @__PURE__ */ jsx("kbd", { children: keys })
    ] })
  ] });
}
function FileCard({ f }) {
  return /* @__PURE__ */ jsxs("a", { className: "rr-file", href: f.url, target: "_blank", rel: "noreferrer", title: `Open ${f.name}`, "data-testid": "rr-file", children: [
    /* @__PURE__ */ jsx("span", { className: "rr-file-icon", "aria-hidden": "true", children: /* @__PURE__ */ jsx(FileText, { size: 18 }) }),
    /* @__PURE__ */ jsxs("span", { className: "rr-file-meta", children: [
      /* @__PURE__ */ jsx("b", { children: f.name }),
      /* @__PURE__ */ jsxs("span", { children: [
        fileKind(f.name),
        " · Open in Kiro Files"
      ] })
    ] }),
    /* @__PURE__ */ jsx(ExternalLink, { size: 14, className: "rr-file-go", "aria-hidden": "true" })
  ] });
}
const drafts = /* @__PURE__ */ new Map();
function Composer({ disabled, onSend, placeholder, room, draft, working }) {
  const [text, setTextRaw] = useState(() => drafts.get(draft) || "");
  const setText = (v) => setTextRaw((x) => {
    const n = typeof v === "function" ? v(x) : v;
    drafts.set(draft, n);
    return n;
  });
  const [err, setErr] = useState(null);
  const [at, setAt] = useState(null);
  const [pick, setPick] = useState(0);
  const box = useRef(null);
  const options = useMemo(() => at ? mentionOptions(room, at.query) : [], [at, room]);
  const open = !!at && options.length > 0;
  const caretTo = useRef(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (caretTo.current != null) {
      el.focus();
      el.setSelectionRange(caretTo.current, caretTo.current);
      caretTo.current = null;
    }
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, Math.round(window.innerHeight * 0.4))}px`;
  }, [text]);
  useEffect(() => {
    if (open) document.getElementById(`${listId}-${pick}`)?.scrollIntoView?.({ block: "nearest" });
  });
  useEffect(() => {
    const f = (e) => {
      if (disabled || draft !== draftKey(e.detail?.code)) return;
      caretTo.current = e.detail.text.length;
      setText(e.detail.text);
    };
    window.addEventListener("rr-fill", f);
    return () => window.removeEventListener("rr-fill", f);
  }, [draft, disabled]);
  const look = (el) => {
    setAt(mentionAt(el.value, el.selectionStart ?? el.value.length));
    setPick(0);
  };
  const choose = (mem) => {
    if (!at) return;
    const r = applyMention(text, at, mem);
    caretTo.current = r.caret;
    setText(r.text);
    setAt(null);
  };
  const send = async (t) => {
    if (!t || disabled) return;
    setErr(null);
    setAt(null);
    try {
      await onSend(t);
    } catch (e) {
      setText((x) => x || t);
      setErr({ words: errorWords(e), text: t });
    }
  };
  const go = () => {
    const t = text.trim();
    if (!t || disabled) return;
    setText("");
    send(t);
  };
  const retry = () => {
    if (err && text.trim() === err.text) {
      setText("");
      send(err.text);
    } else go();
  };
  const startAt = () => {
    const el = box.current;
    if (!el) return;
    const c = el.selectionStart ?? text.length;
    const pre = c > 0 && !/\s/.test(text[c - 1]) ? " @" : "@";
    const n = text.slice(0, c) + pre + text.slice(c);
    const p = c + pre.length;
    caretTo.current = p;
    setText(n);
    setAt(mentionAt(n, p));
    setPick(0);
  };
  const onKey = (e) => {
    const k = composerKey({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing }, { open, pick, count: options.length });
    if (!k) return;
    e.preventDefault();
    if (k.do === "move") setPick(k.pick);
    else if (k.do === "choose") choose(options[pick]);
    else if (k.do === "close") {
      e.stopPropagation();
      setAt(null);
    } else if (k.do === "send") go();
  };
  const listId = `rr-at-${draft.replace(/[^\w-]/g, "_")}`;
  const has = !!text.trim();
  return /* @__PURE__ */ jsxs("div", { className: "rr-composer", children: [
    err && /* @__PURE__ */ jsxs("div", { className: "rr-send-err", role: "alert", "data-testid": "rr-send-err", children: [
      /* @__PURE__ */ jsx("span", { title: err.words || void 0, children: "Not sent" }),
      /* @__PURE__ */ jsx("span", { className: "rr-sr", children: err.words }),
      /* @__PURE__ */ jsx("span", { "aria-hidden": "true", children: "·" }),
      /* @__PURE__ */ jsxs("button", { type: "button", className: "rr-retry", onClick: retry, "data-testid": "rr-retry", children: [
        /* @__PURE__ */ jsx(RotateCw, { size: 12, "aria-hidden": "true" }),
        "Retry"
      ] })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: `rr-box ${disabled ? "is-off" : ""} ${has ? "has-text" : "is-empty"}`, children: [
      open && /* @__PURE__ */ jsx("ul", { className: "rr-at-list", role: "listbox", id: listId, "aria-label": "People and Bots", "data-testid": "rr-at-list", children: options.map((m, i) => /* @__PURE__ */ jsxs(
        "li",
        {
          id: `${listId}-${i}`,
          role: "option",
          "aria-selected": i === pick,
          className: `rr-at-opt ${i === pick ? "is-on" : ""}`,
          onMouseDown: (e) => {
            e.preventDefault();
            choose(m);
          },
          onMouseEnter: () => setPick(i),
          "data-testid": "rr-at-opt",
          children: [
            /* @__PURE__ */ jsx(Avatar, { m, size: 24 }),
            /* @__PURE__ */ jsx("b", { children: m.name }),
            /* @__PURE__ */ jsx("span", { className: "rr-at-note", children: mentionNote(m) })
          ]
        },
        m.id
      )) }),
      /* @__PURE__ */ jsx(
        "textarea",
        {
          ref: box,
          rows: 2,
          value: text,
          disabled,
          placeholder: disabled ? "This room is closed." : placeholder,
          "aria-label": "Message",
          "data-testid": "rr-input",
          role: "combobox",
          "aria-expanded": open,
          "aria-controls": open ? listId : void 0,
          "aria-autocomplete": "list",
          "aria-activedescendant": open ? `${listId}-${pick}` : void 0,
          onChange: (e) => {
            setText(e.target.value);
            look(e.target);
          },
          onKeyDown: onKey,
          onKeyUp: (e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") look(e.target);
          },
          onClick: (e) => look(e.target),
          onBlur: () => setAt(null)
        }
      ),
      /* @__PURE__ */ jsxs("div", { className: "rr-box-bar", children: [
        /* @__PURE__ */ jsx(
          "button",
          {
            type: "button",
            className: "rr-box-btn",
            title: "Mention a person or Bot",
            "aria-label": "Mention a person or Bot",
            disabled,
            onMouseDown: (e) => e.preventDefault(),
            onClick: startAt,
            "data-testid": "rr-at-btn",
            children: /* @__PURE__ */ jsx(AtSign, { size: 16 })
          }
        ),
        /* @__PURE__ */ jsxs("span", { className: "rr-box-hint", "data-testid": "rr-box-hint", children: [
          /* @__PURE__ */ jsx("kbd", { children: "Enter" }),
          " to send · ",
          /* @__PURE__ */ jsx("kbd", { children: "Shift" }),
          " + ",
          /* @__PURE__ */ jsx("kbd", { children: "Enter" }),
          " new line"
        ] }),
        /* @__PURE__ */ jsx("span", { className: "rr-spacer" }),
        /* @__PURE__ */ jsx("button", { type: "button", className: "rr-send", "aria-label": "Send", title: "Send (Enter)", disabled: disabled || !has, onClick: go, "data-testid": "rr-send", children: /* @__PURE__ */ jsx(SendHorizontal, { size: 16 }) })
      ] })
    ] }),
    /* @__PURE__ */ jsx("div", { className: "rr-working", "aria-live": "polite", "data-testid": "rr-working", children: working?.length > 0 && /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsxs("span", { className: "rr-dots", "aria-hidden": "true", children: [
        /* @__PURE__ */ jsx("i", {}),
        /* @__PURE__ */ jsx("i", {}),
        /* @__PURE__ */ jsx("i", {})
      ] }),
      workingWords(working)
    ] }) })
  ] });
}
const GAP = 6;
const MORE_W = 84;
function Chip({ c, onOpen, row, ruler }) {
  return /* @__PURE__ */ jsxs(
    "button",
    {
      type: "button",
      className: `rr-chip is-${c.stage} ${row ? "is-row" : ""}`,
      title: ruler ? void 0 : `${c.text} · ${timeLabel(c.ts)}`,
      onClick: () => onOpen(c.thread),
      "data-testid": ruler ? void 0 : "rr-chip",
      "data-stage": c.stage,
      tabIndex: ruler ? -1 : void 0,
      children: [
        c.stage === "done" ? /* @__PURE__ */ jsx(CircleCheck, { size: 13, "aria-hidden": "true" }) : /* @__PURE__ */ jsx("span", { className: "rr-chip-dot", "aria-hidden": "true" }),
        /* @__PURE__ */ jsx("b", { children: c.label }),
        /* @__PURE__ */ jsx("span", { className: "rr-chip-text", children: c.text })
      ]
    }
  );
}
function ProgressRow({ board, room, onOpen, halted }) {
  const list = useMemo(
    () => orderChips(chips(board, room)).map((c) => halted && c.stage === "work" ? { ...c, stage: "stopped", label: "Stopped" } : c),
    [board, room, halted]
  );
  const line = useRef(null);
  const ruler = useRef(null);
  const [fit, setFit] = useState(list.length);
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useLayoutEffect(() => {
    const el = line.current;
    const r = ruler.current;
    if (!el || !r) return void 0;
    const measure = () => {
      const label = el.querySelector(".rr-progress-label");
      const cs = getComputedStyle(el);
      const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      const room2 = el.clientWidth - pad - (label ? label.offsetWidth + GAP + 4 : 0);
      const widths = [...r.children].map((c) => c.offsetWidth);
      setFit(fitCount(widths, room2, GAP, MORE_W));
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [list]);
  useEffect(() => {
    if (!open) return void 0;
    const k = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };
    const out = (e) => {
      if (box.current && !box.current.contains(e.target)) setOpen(false);
    };
    window.addEventListener("keydown", k);
    window.addEventListener("mousedown", out);
    return () => {
      window.removeEventListener("keydown", k);
      window.removeEventListener("mousedown", out);
    };
  }, [open]);
  if (!list.length) return null;
  const shown2 = list.slice(0, fit);
  const rest = list.slice(fit);
  const pick = (t) => {
    setOpen(false);
    onOpen(t);
  };
  return /* @__PURE__ */ jsxs("div", { className: "rr-progress", ref: line, "aria-label": "Progress", "data-testid": "rr-progress", children: [
    /* @__PURE__ */ jsx("span", { className: "rr-progress-label", children: "Tasks" }),
    shown2.map((c) => /* @__PURE__ */ jsx(Chip, { c, onOpen: pick }, c.id)),
    rest.length > 0 && /* @__PURE__ */ jsxs("div", { className: "rr-more-wrap", ref: box, children: [
      /* @__PURE__ */ jsxs("button", { type: "button", className: "rr-chip is-more", "aria-expanded": open, "aria-haspopup": "true", onClick: () => setOpen(!open), "data-testid": "rr-chip-more", children: [
        /* @__PURE__ */ jsxs("b", { children: [
          "+",
          rest.length,
          " more"
        ] }),
        /* @__PURE__ */ jsx(ChevronUp, { size: 13, "aria-hidden": "true" })
      ] }),
      open && /* @__PURE__ */ jsx("div", { className: "rr-more-list", role: "menu", "aria-label": "More tasks", "data-testid": "rr-chip-list", children: rest.map((c) => /* @__PURE__ */ jsx(Chip, { c, onOpen: pick, row: true }, c.id)) })
    ] }),
    /* @__PURE__ */ jsx("div", { className: "rr-progress-ruler", ref: ruler, "aria-hidden": "true", children: list.map((c) => /* @__PURE__ */ jsx(Chip, { c, onOpen: () => {
    }, ruler: true }, c.id)) })
  ] });
}
function ThreadPanel({ rootId, root, paged, room, me, disabled, onSend, onClose, overlay }) {
  const close = useCallback(() => {
    onClose();
    requestAnimationFrame(() => document.querySelector('.rr-main [data-testid="rr-input"]')?.focus());
  }, [onClose]);
  useEffect(() => {
    const k = (e) => {
      if (e.key === "Escape" && !e.defaultPrevented) close();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [close]);
  const n = root?.replies ?? 0;
  return /* @__PURE__ */ jsxs("aside", { className: `rr-thread ${overlay ? "is-overlay" : ""}`, "aria-label": "Thread", "data-testid": "rr-thread", children: [
    /* @__PURE__ */ jsxs("div", { className: "rr-thread-head", children: [
      overlay && /* @__PURE__ */ jsxs("button", { type: "button", className: "rr-thread-back", onClick: close, "data-testid": "rr-thread-back", children: [
        /* @__PURE__ */ jsx(ChevronLeft, { size: 18 }),
        "Back"
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "rr-thread-title", children: [
        /* @__PURE__ */ jsx("b", { children: "Thread" }),
        /* @__PURE__ */ jsxs("span", { className: "rr-thread-room", children: [
          "#",
          room.title
        ] })
      ] }),
      /* @__PURE__ */ jsx("span", { className: "rr-spacer" }),
      !overlay && /* @__PURE__ */ jsx(
        "button",
        {
          type: "button",
          className: "rr-icon",
          "aria-label": "Close thread",
          title: "Close (Esc)",
          onClick: close,
          "data-testid": "rr-thread-close",
          children: /* @__PURE__ */ jsx(X, { size: 16 })
        }
      )
    ] }),
    /* @__PURE__ */ jsx("div", { className: "rr-thread-root", "data-testid": "rr-thread-root", children: root ? /* @__PURE__ */ jsx(Message, { r: { m: root, day: "", unread: false, cont: false }, room, me }) : /* @__PURE__ */ jsx("div", { className: "rr-thread-gone", children: "The first message is further up in the room." }) }),
    n > 0 && /* @__PURE__ */ jsx("div", { className: "rr-thread-sep", "data-testid": "rr-thread-count", children: /* @__PURE__ */ jsx("span", { children: replyText(n) }) }),
    /* @__PURE__ */ jsx(
      MessageList,
      {
        paged,
        testid: "rr-thread-list",
        hide: rootId,
        after: root?.ts ?? null,
        empty: hasReplies(paged.list, rootId) ? "" : /* @__PURE__ */ jsx(ThreadEmpty, {}),
        row: (r) => /* @__PURE__ */ jsx(Message, { r, room, me })
      }
    ),
    /* @__PURE__ */ jsx(Composer, { draft: draftKey(room.code, rootId), room, disabled, onSend, placeholder: "Reply…" }, `thread-${rootId}`)
  ] });
}
function hasReplies(list, rootId) {
  return !!list && shown(list).some((m) => m.id !== rootId);
}
function ThreadEmpty() {
  return /* @__PURE__ */ jsxs("div", { className: "rr-thread-empty", "data-testid": "rr-thread-empty", children: [
    /* @__PURE__ */ jsx("span", { className: "rr-thread-empty-icon", "aria-hidden": "true", children: /* @__PURE__ */ jsx(MessageSquare, { size: 18 }) }),
    /* @__PURE__ */ jsx("b", { children: "No replies yet" }),
    /* @__PURE__ */ jsx("span", { children: "Reply below. @ a Bot to hand it this thread's work." })
  ] });
}
const css = [tokensCss, baseCss, roomListCss, roomHeaderCss, messageListCss, composerCss, progressCss, threadCss].join("\n");
const ROOMS_MS = 3e3;
const NARROW = "(max-width: 900px)";
function RemoteApp() {
  const api = useAppApi();
  const [view, setView] = useState(null);
  const [error, setError] = useState("");
  const [current, setCurrent] = useState(null);
  const [drawer, setDrawer] = useState(false);
  const narrow = useMedia(NARROW);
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
  const shownRoom = useMemo(() => room && { ...room, title: roomName(room) }, [room]);
  const link = useRef(readMessageLink(typeof location !== "undefined" ? location.hash : ""));
  useEffect(() => {
    if (!room && rooms.length) {
      const l = link.current;
      setCurrent(l && rooms.some((r) => r.code === l.room) ? l.room : rooms[0].code);
    }
  }, [room, rooms]);
  const pick = useCallback((code) => {
    setCurrent(code);
    setDrawer(false);
  }, []);
  useEffect(() => {
    const k = (e) => {
      if (!e.altKey || e.key !== "ArrowUp" && e.key !== "ArrowDown" || !rooms.length) return;
      e.preventDefault();
      const i = Math.max(0, rooms.findIndex((r) => r.code === current));
      const step = e.key === "ArrowDown" ? 1 : rooms.length - 1;
      for (let k2 = 1; k2 <= rooms.length; k2 += 1) {
        const r = rooms[(i + step * k2) % rooms.length];
        if (!e.shiftKey || r.unread > 0 && r.code !== current) {
          pick(r.code);
          return;
        }
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [rooms, current, pick]);
  return /* @__PURE__ */ jsxs("div", { className: `rr ${narrow ? "is-narrow" : ""}`, "data-testid": "rr-page", children: [
    /* @__PURE__ */ jsx("style", { children: css }),
    !view ? error ? /* @__PURE__ */ jsx(ErrorState, { text: error, retry: load }) : /* @__PURE__ */ jsx(LoadingPage, {}) : /* @__PURE__ */ jsxs("div", { className: "rr-grid", children: [
      (!narrow || drawer) && /* @__PURE__ */ jsx(
        RoomList,
        {
          rooms,
          current,
          pick,
          api,
          reload: load,
          slack: view?.slack,
          onClose: narrow ? () => setDrawer(false) : null
        }
      ),
      narrow && drawer && /* @__PURE__ */ jsx("button", { type: "button", className: "rr-scrim", "aria-label": "Close the room list", onClick: () => setDrawer(false) }),
      room ? /* @__PURE__ */ jsx(
        RoomView,
        {
          room: shownRoom,
          me: view.me,
          stopped: view.stopped,
          api,
          reload: load,
          narrow,
          openRail: () => setDrawer(true),
          goTo: link.current?.room === room.code ? link.current.msg : null,
          onGone: () => {
            link.current = null;
          }
        },
        room.code
      ) : /* @__PURE__ */ jsx("main", { className: "rr-main", children: /* @__PURE__ */ jsx(NoRooms, { narrow, openRail: () => setDrawer(true) }) })
    ] }),
    view && error && /* @__PURE__ */ jsxs("div", { className: "rr-toast", role: "alert", children: [
      /* @__PURE__ */ jsx("span", { className: "rr-toast-dot" }),
      error,
      /* @__PURE__ */ jsx("button", { type: "button", className: "rr-toast-btn", onClick: load, children: "Try again" })
    ] })
  ] });
}
function LoadingPage() {
  return /* @__PURE__ */ jsxs("div", { className: "rr-grid", "aria-busy": "true", "aria-label": "Loading rooms", children: [
    /* @__PURE__ */ jsxs("nav", { className: "rr-rail", children: [
      /* @__PURE__ */ jsx("div", { className: "rr-rail-head", children: /* @__PURE__ */ jsx("span", { className: "rr-skel", style: { width: 90 } }) }),
      /* @__PURE__ */ jsx("div", { className: "rr-rooms", children: [70, 55, 80, 60].map((w, i) => /* @__PURE__ */ jsx("span", { className: "rr-skel rr-skel-room", style: { width: `${w}%` } }, i)) })
    ] }),
    /* @__PURE__ */ jsxs("main", { className: "rr-main", children: [
      /* @__PURE__ */ jsx("div", { className: "rr-head", children: /* @__PURE__ */ jsx("span", { className: "rr-skel", style: { width: 160 } }) }),
      /* @__PURE__ */ jsx(SkeletonRows, {})
    ] })
  ] });
}
function ErrorState({ text, retry }) {
  return /* @__PURE__ */ jsxs("div", { className: "rr-state", role: "alert", children: [
    /* @__PURE__ */ jsx("div", { className: "rr-state-icon is-danger", children: /* @__PURE__ */ jsx(X, { size: 20 }) }),
    /* @__PURE__ */ jsx("b", { children: "Could not load your rooms" }),
    /* @__PURE__ */ jsx("span", { className: "rr-muted", children: text }),
    /* @__PURE__ */ jsx(Btn, { onClick: retry, children: "Try again" })
  ] });
}
function NoRooms({ narrow, openRail }) {
  return /* @__PURE__ */ jsxs(Fragment, { children: [
    narrow && /* @__PURE__ */ jsx("header", { className: "rr-head", children: /* @__PURE__ */ jsx("button", { type: "button", className: "rr-icon", "aria-label": "Rooms", onClick: openRail, children: /* @__PURE__ */ jsx(Menu, { size: 17 }) }) }),
    /* @__PURE__ */ jsxs("div", { className: "rr-state", "data-testid": "rr-none", children: [
      /* @__PURE__ */ jsx("div", { className: "rr-state-icon", children: /* @__PURE__ */ jsx(Hash, { size: 22 }) }),
      /* @__PURE__ */ jsx("b", { children: "No rooms yet." }),
      /* @__PURE__ */ jsx("span", { className: "rr-muted", children: "Start a room with other people, or join one with the code you were sent." })
    ] })
  ] });
}
function RoomView({ room, me, stopped, api, reload, narrow, openRail, goTo, onGone }) {
  const [thread, setThread] = useState(null);
  const { main, side, board, load, add } = useRoom(api, room.code, thread, me);
  const halted = stopped || !!room.stopped_by;
  const working = useMemo(() => halted ? [] : workingBots(board, room), [board, room, halted]);
  const went = useRef(false);
  useEffect(() => {
    if (!goTo || went.current || !main.list) return;
    went.current = true;
    onGone();
    if (!find(main.list, goTo)) return;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const el = document.querySelector(`[data-testid="rr-messages"] [data-id="${CSS.escape(goTo)}"]`);
      if (!el) return;
      el.scrollIntoView({ block: "center" });
      el.classList.add("rr-flash");
      setTimeout(() => el.classList.remove("rr-flash"), 1300);
    }));
  }, [goTo, main.list, onGone]);
  const unreadAtOpen = useRef(room.unread || 0);
  const [newLine, setNewLine] = useState(void 0);
  useEffect(() => {
    if (newLine === void 0 && main.list) setNewLine(firstUnreadId(shown(main.list), unreadAtOpen.current));
  }, [main.list, newLine]);
  useEffect(() => {
    if (room.unread > 0) api.post(`${BASE}/rooms/${encodeURIComponent(room.code)}/read`, {}).catch(() => {
    });
  }, [api, room.code, room.unread]);
  const readOnly = room.state === "removed";
  const send = async (text, root) => {
    add(await api.post(`${BASE}/rooms/${encodeURIComponent(room.code)}/messages`, root ? { text, thread: root } : { text }), text);
    load();
  };
  const row = (r) => /* @__PURE__ */ jsx(Message, { r, room, me, onThread: setThread, active: r.m.id === thread }, r.m.id);
  const [note, say] = useNote();
  const openTask = useCallback((id) => {
    setThread(id);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const els = [document.querySelector(`[data-testid="rr-messages"] [data-id="${CSS.escape(id)}"]`), document.querySelector(".rr-thread-root")];
      for (const el of els) {
        if (!el) continue;
        el.classList.remove("rr-flash");
        void el.offsetWidth;
        el.classList.add("rr-flash");
        setTimeout(() => el.classList.remove("rr-flash"), 1300);
      }
    }));
  }, []);
  return /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsxs("main", { className: "rr-main", children: [
      /* @__PURE__ */ jsx(RoomHeader, { room, stopped, api, reload, narrow, openRail, say }),
      /* @__PURE__ */ jsx(MessageList, { paged: main, testid: "rr-messages", newLine, empty: /* @__PURE__ */ jsx(Intro, { room }), row }),
      /* @__PURE__ */ jsx(Note, { text: note }),
      /* @__PURE__ */ jsx(
        Composer,
        {
          draft: draftKey(room.code),
          room,
          disabled: readOnly,
          working,
          onSend: (t) => send(t),
          placeholder: halted ? "Bots are stopped. Messages still reach people." : `Message #${room.title}`
        },
        `main-${room.code}`
      ),
      /* @__PURE__ */ jsx(ProgressRow, { board, room, onOpen: openTask, halted })
    ] }),
    thread && /* @__PURE__ */ jsx(
      ThreadPanel,
      {
        rootId: thread,
        root: find(main.list, thread) || find(side.list, thread),
        paged: side,
        room,
        me,
        disabled: readOnly,
        onSend: (t) => send(t, thread),
        onClose: () => setThread(null),
        overlay: narrow
      },
      thread
    )
  ] });
}
export {
  RemoteApp as default
};
