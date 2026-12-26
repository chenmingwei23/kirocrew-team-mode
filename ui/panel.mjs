import { jsxs, jsx, Fragment } from "react/jsx-runtime";
import { useState, useCallback, useEffect } from "react";
import { useAppApi, useAppInfo, useNotify, useNavigate } from "@kirocrew/app-sdk";
import { Btn, Toggle, Modal } from "@kirocrew/app-sdk/ui";
import { Users, Hash, TriangleAlert, Plus, Check } from "lucide-react";
import { u as useBots, b as botGroups, a as addBotError, c as addBody, g as groupError, r as removeFromTeam, C as CHAT_TOOLS, d as chatToolsSwitch, e as chatToolsBody, f as chatToolsError } from "./useBots.mjs";
const css = `/* Team Mode page. Every colour, radius and font reads a host design token
   (--bg, --card, --text, --accent, --radius-md, --font-body ...), so the page
   follows the dashboard's light, dark and theme-pack palettes. Class names are
   prefixed \`tm-\` so nothing leaks into the host. */

.tm { display: flex; flex-direction: column; height: 100%; min-height: 0; flex: 1; color: var(--text); font-family: var(--font-body); font-size: 14px; background: var(--bg); }
.tm * { box-sizing: border-box; }
.tm button { font-family: inherit; }
.tm-mono { font-family: var(--mono); }

/* ── top bar ── */
.tm-top { display: flex; align-items: center; gap: 12px; padding: 10px 16px; border-bottom: 1px solid var(--border); background: var(--bg); flex-wrap: wrap; }
.tm-title { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 18px; color: var(--text-strong); letter-spacing: -.01em; }
.tm-title-sub { font-weight: 400; font-size: 12px; color: var(--muted); }
.tm-tabs { display: flex; gap: 2px; padding: 3px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--bg-elevated); overflow-x: auto; scrollbar-width: none; }
.tm-tab { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: var(--radius-sm); border: 0; background: transparent; color: var(--muted); font-size: 13px; cursor: pointer; white-space: nowrap; }
.tm-tab:hover { color: var(--text); background: var(--bg-hover); }
.tm-tab[aria-selected="true"] { color: var(--accent); background: var(--accent-subtle); font-weight: 500; }
.tm-top-right { margin-left: auto; display: flex; align-items: center; gap: 8px; }
.tm-live { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); }
.tm-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--ok); box-shadow: 0 0 0 3px var(--ok-subtle); }
.tm-dot.is-stopped { background: var(--danger); box-shadow: 0 0 0 3px var(--danger-subtle); }
.tm-dot.is-off { background: var(--warn); box-shadow: 0 0 0 3px var(--warn-subtle); }

.tm-stop { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: var(--radius-md); border: 1px solid var(--danger); background: var(--danger); color: var(--danger-fg, #fff); font-weight: 600; font-size: 13px; cursor: pointer; }
.tm-stop:hover { filter: brightness(1.08); }
.tm-stop:disabled { opacity: .6; cursor: progress; }
.tm-resume { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: var(--radius-md); border: 1px solid var(--ok); background: var(--ok-subtle); color: var(--ok-text, var(--ok)); font-weight: 600; font-size: 13px; cursor: pointer; }

.tm-banner { display: flex; align-items: center; gap: 10px; padding: 8px 16px; font-size: 13px; border-bottom: 1px solid var(--border); }
.tm-banner.is-stopped { background: var(--danger-subtle); color: var(--danger-text, var(--danger)); }
.tm-banner.is-error { background: var(--warn-subtle); color: var(--warn-text, var(--warn)); }

/* ── approximation chip ── */
.tm-approx { display: inline-flex; align-items: center; gap: 3px; padding: 0 6px; height: 18px; border-radius: 999px; border: 1px dashed color-mix(in srgb, var(--warn) 60%, transparent); color: var(--warn-text, var(--warn)); background: color-mix(in srgb, var(--warn) 8%, transparent); font-size: 11px; font-weight: 500; white-space: nowrap; cursor: help; vertical-align: middle; }

/* ── body grid ── */
.tm-body { flex: 1; min-height: 0; position: relative; display: grid; grid-template-columns: 248px minmax(0, 1fr) 340px; }
.tm-body.is-single { display: flex; flex-direction: column; overflow: auto; }
.tm-rail { border-right: 1px solid var(--border); overflow-y: auto; padding: 12px 8px; background: var(--bg); }
.tm-side { border-left: 1px solid var(--border); overflow-y: auto; padding: 12px; background: var(--bg); position: relative; }
.tm-center { display: flex; flex-direction: column; min-width: 0; min-height: 0; position: relative; }

.tm-sec { font-size: 11px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); padding: 10px 8px 6px; display: flex; align-items: center; gap: 6px; }
.tm-sec:first-child { padding-top: 2px; }
.tm-ch { width: 100%; display: flex; align-items: center; gap: 8px; padding: 7px 8px; border-radius: var(--radius-md); border: 0; background: transparent; color: var(--text); text-align: left; cursor: pointer; font-size: 14px; }
.tm-ch:hover { background: var(--bg-hover); }
.tm-ch[aria-current="true"] { background: var(--accent-subtle); color: var(--text-strong); }
.tm-ch-icon { width: 26px; height: 26px; border-radius: var(--radius-sm); display: grid; place-items: center; background: var(--bg-elevated); border: 1px solid var(--border); color: var(--muted); flex-shrink: 0; }
.tm-ch-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tm-ch-meta { font-size: 11px; color: var(--muted); }
.tm-unread { min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px; background: var(--accent); color: var(--accent-fg); font-size: 11px; font-weight: 700; display: grid; place-items: center; font-family: var(--mono); }

/* ── channel header + conversation ── */
.tm-chhead { display: flex; align-items: center; gap: 10px; padding: 10px 18px; border-bottom: 1px solid var(--border); min-height: 52px; flex-wrap: wrap; }
.tm-chhead-name { font-weight: 600; color: var(--text-strong); font-size: 15px; }
.tm-chhead-meta { font-size: 12px; color: var(--muted); display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.tm-avstack { display: inline-flex; }
.tm-avstack > * { margin-left: -6px; box-shadow: 0 0 0 2px var(--bg); }
.tm-avstack > *:first-child { margin-left: 0; }

.tm-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 14px 18px 8px; }
.tm-msg { display: flex; gap: 10px; padding: 6px 0; max-width: 760px; }
.tm-msg.is-owner { flex-direction: row-reverse; margin-left: auto; }
.tm-msg-body { min-width: 0; display: flex; flex-direction: column; gap: 4px; align-items: flex-start; }
.tm-msg.is-owner .tm-msg-body { align-items: flex-end; }
.tm-msg-head { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); flex-wrap: wrap; }
.tm-msg-who { font-weight: 600; color: var(--text-strong); font-size: 13px; }
.tm-role { font-family: var(--mono); font-size: 11px; padding: 1px 6px; border-radius: 4px; background: var(--bg-hover); color: var(--muted); }
.tm-bubble { padding: 9px 13px; border-radius: 14px; background: var(--bg-elevated); border: 1px solid var(--border); color: var(--text); line-height: 1.55; white-space: pre-wrap; word-break: break-word; }
.tm-msg.is-owner .tm-bubble { background: var(--accent); color: var(--accent-fg); border-color: var(--accent); }
.tm-msg.is-held .tm-bubble { border: 1px dashed var(--warn); background: var(--warn-subtle); color: var(--text); opacity: .9; }
/* A message card turns over on click / Enter / Space (App.jsx:FlipCard); the face swaps at the half turn. */
.tm-flip { display: flex; flex-direction: column; gap: 4px; align-items: inherit; max-width: 100%; cursor: pointer; border-radius: 14px; transform-origin: center; }
.tm-flip:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.tm-flip.is-turning { animation: tm-flip 320ms ease-in-out; }
@keyframes tm-flip { 0% { transform: perspective(900px) rotateY(0); } 50% { transform: perspective(900px) rotateY(90deg); } 100% { transform: perspective(900px) rotateY(0); } }
@media (prefers-reduced-motion: reduce) { .tm-flip.is-turning { animation: none; } }
.tm-msg-back { margin: 0; padding: 9px 13px; border-radius: 14px; background: var(--card); border: 1px solid var(--border-strong, var(--border)); color: var(--text); display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 3px 12px; font-size: 12.5px; line-height: 1.5; min-width: 240px; }
.tm-msg-back dt { color: var(--muted); font-weight: 600; white-space: nowrap; }
.tm-msg-back dd { margin: 0; }
.tm-mention { color: var(--accent); font-weight: 600; }
.tm-msg.is-owner .tm-mention { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
.tm-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.tm-chip { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 999px; font-size: 12px; border: 1px solid var(--border); background: var(--card); color: var(--muted); white-space: nowrap; }
.tm-chip.is-assign { border-color: color-mix(in srgb, var(--aim) 45%, transparent); background: var(--aim-subtle); color: var(--aim); }
.tm-chip.is-ok { border-color: color-mix(in srgb, var(--ok) 45%, transparent); background: var(--ok-subtle); color: var(--ok-text, var(--ok)); }
.tm-chip.is-warn { border-color: color-mix(in srgb, var(--warn) 45%, transparent); background: var(--warn-subtle); color: var(--warn-text, var(--warn)); }
.tm-chip.is-err { border-color: color-mix(in srgb, var(--danger) 45%, transparent); background: var(--danger-subtle); color: var(--danger-text, var(--danger)); }
.tm-chip.is-info { border-color: color-mix(in srgb, var(--info) 45%, transparent); background: color-mix(in srgb, var(--info) 12%, transparent); color: var(--info-text, var(--info)); }
.tm-stub { display: inline-flex; align-items: center; gap: 8px; padding: 4px 10px 4px 6px; border-radius: var(--radius-md); border: 1px solid var(--border); background: var(--card); color: var(--text); cursor: pointer; font-size: 13px; }
.tm-stub:hover { border-color: var(--border-strong); background: var(--bg-hover); }
.tm-stub b { color: var(--accent); font-weight: 600; }
.tm-sys { display: flex; align-items: flex-start; gap: 8px; margin: 8px auto; max-width: 620px; padding: 8px 12px; border-radius: var(--radius-md); background: var(--aim-subtle); color: var(--text); font-size: 13px; border: 1px solid color-mix(in srgb, var(--aim) 30%, transparent); }
.tm-sys-icon { color: var(--aim); margin-top: 2px; flex-shrink: 0; }
.tm-daysep { text-align: center; font-size: 12px; color: var(--muted); padding: 4px 0 10px; }

/* ── avatar ── */
.tm-av { width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; font-size: 12px; font-weight: 700; flex-shrink: 0; color: #fff; user-select: none; }
.tm-av.sm { width: 22px; height: 22px; font-size: 10px; }
.tm-av.h0 { background: color-mix(in srgb, var(--info) 85%, #000); }
.tm-av.h1 { background: color-mix(in srgb, var(--ok) 80%, #000); }
.tm-av.h2 { background: color-mix(in srgb, var(--warn) 80%, #000); }
.tm-av.h3 { background: color-mix(in srgb, var(--aim) 85%, #000); }
.tm-av.h4 { background: color-mix(in srgb, var(--danger) 75%, #000); }
.tm-av.owner { background: var(--accent); color: var(--accent-fg); }
.tm-av.br { background: var(--aim-subtle); color: var(--aim); border: 1px solid color-mix(in srgb, var(--aim) 40%, transparent); }

/* ── composer ── */
.tm-composer { border-top: 1px solid var(--border); padding: 10px 18px 14px; background: var(--bg); position: relative; }
.tm-composer-target { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); margin-bottom: 6px; flex-wrap: wrap; }
.tm-composer-box { display: flex; align-items: flex-end; gap: 8px; border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--bg-elevated); padding: 6px 6px 6px 12px; }
.tm-composer-box:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-subtle); }
.tm-textarea { flex: 1; min-width: 0; resize: none; border: 0; outline: none; background: transparent; color: var(--text); font: inherit; line-height: 1.5; padding: 6px 0; max-height: 140px; }
.tm-textarea::placeholder { color: var(--muted); opacity: .7; }
.tm-send { width: 34px; height: 34px; border-radius: 50%; border: 0; background: var(--accent); color: var(--accent-fg); display: grid; place-items: center; cursor: pointer; flex-shrink: 0; }
.tm-send:disabled { background: var(--bg-hover); color: var(--muted); cursor: not-allowed; }
.tm-icobtn { width: 30px; height: 30px; border-radius: var(--radius-md); border: 0; background: transparent; color: var(--muted); display: grid; place-items: center; cursor: pointer; flex-shrink: 0; }
.tm-icobtn:hover { background: var(--bg-hover); color: var(--text); }
.tm-pop { position: absolute; bottom: calc(100% - 4px); left: 18px; min-width: 260px; background: var(--card); border: 1px solid var(--border); border-radius: var(--radius-md); box-shadow: var(--shadow-lg); padding: 4px; z-index: 20; }
.tm-pop-item { display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 8px; border: 0; background: transparent; color: var(--text); border-radius: var(--radius-sm); cursor: pointer; font-size: 13px; text-align: left; }
.tm-pop-item[aria-selected="true"], .tm-pop-item:hover { background: var(--bg-hover); }
.tm-pop-item small { color: var(--muted); margin-left: auto; font-size: 11px; }

/* ── thread drawer ── */
.tm-drawer { position: absolute; top: 0; right: 0; bottom: 0; width: min(460px, 100%); background: var(--bg); border-left: 1px solid var(--border); box-shadow: var(--shadow-lg); display: flex; flex-direction: column; z-index: 15; animation: tm-slide .18s ease-out; }
@keyframes tm-slide { from { transform: translateX(16px); opacity: 0 } to { transform: none; opacity: 1 } }
@media (prefers-reduced-motion: reduce) { .tm-drawer { animation: none; } }
.tm-drawer-head { display: flex; align-items: center; gap: 8px; padding: 10px 12px 10px 16px; border-bottom: 1px solid var(--border); }
.tm-drawer-root { padding: 12px 16px; border-bottom: 1px dashed var(--border); background: var(--bg-elevated); }

/* ── meeting panel (after ui-demo-v4's meeting side panel) ── */
.tm-mdrawer { width: min(540px, 100%); }
.tm-mhead { padding: 10px 16px 6px; border-bottom: 1px solid var(--border); background: var(--bg-elevated); font-size: 13px; }
.tm-mpeople { display: flex; flex-wrap: wrap; gap: 6px; }
.tm-mperson { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px 2px 3px; border: 1px solid var(--border); border-radius: 999px; background: var(--bg); font-size: 12px; color: var(--text); }
.tm-mperson.is-dim { opacity: .65; }
.tm-mbudget { display: grid; grid-template-columns: 1fr 1fr; gap: 0 14px; margin-top: 4px; }
.tm-mtabs { padding: 6px 12px; border-bottom: 1px solid var(--border); overflow-x: auto; }
.tm-mbody { padding: 10px 16px; }
.tm-mnote { display: flex; align-items: center; gap: 6px; margin: 6px 0; font-size: 12.5px; }
.tm-agenda { margin: 0; padding: 0; list-style: none; }
.tm-agenda-item + .tm-agenda-item { border-top: 1px solid var(--border); }
.tm-agenda-row { display: flex; gap: 10px; align-items: flex-start; width: 100%; padding: 9px 0; border: 0; background: transparent; color: var(--text); text-align: left; cursor: pointer; font-size: 13.5px; }
.tm-agenda-row b { color: var(--text-strong); font-weight: 600; display: block; }
.tm-agenda-row small { color: var(--muted); font-size: 12px; display: block; }
.tm-agenda-n { width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; font-size: 11.5px; font-weight: 700; flex: none; background: var(--bg-hover); color: var(--muted); }
.tm-agenda-n.done { background: var(--ok-subtle); color: var(--ok-text, var(--ok)); }
.tm-agenda-n.cur { background: var(--accent); color: var(--accent-fg, #fff); }
.tm-agenda-n.wait { background: var(--warn-subtle); color: var(--warn); }
.tm-agenda-item.is-needs { box-shadow: inset 3px 0 0 var(--danger); background: color-mix(in srgb, var(--danger) 5%, transparent); padding-left: 8px; margin-left: -8px; border-radius: var(--radius-sm); }
.tm-stages { display: flex; gap: 0; margin: -2px 0 8px 32px; padding: 0; list-style: none; font-size: 11.5px; }
.tm-stage { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 3px; padding-top: 6px; border-top: 3px solid var(--border); color: var(--muted); }
.tm-stage + .tm-stage { margin-left: 3px; }
.tm-stage-label { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 500; }
.tm-stage-note { font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tm-stage.is-done { border-top-color: var(--ok); color: var(--ok-text, var(--ok)); }
.tm-stage.is-current { border-top-color: var(--accent); color: var(--text-strong); font-weight: 600; }
.tm-stage.is-current .tm-stage-label { font-weight: 600; }
.tm-stage.is-skipped { border-top-style: dashed; opacity: .7; }
.tm-stage.is-needs { border-top-color: var(--danger); color: var(--danger-text, var(--danger)); }
.tm-stage.is-needs .tm-stage-label { background: var(--danger-subtle); border-radius: 4px; padding: 0 4px; align-self: flex-start; }
.tm-agenda-body { padding: 0 0 10px 32px; font-size: 13px; display: flex; flex-direction: column; gap: 6px; }
.tm-outcome { border: 1px solid color-mix(in srgb, var(--ok) 35%, transparent); background: var(--ok-subtle); border-radius: var(--radius-md); padding: 8px 10px; }
.tm-proposals, .tm-speeches { display: flex; flex-direction: column; gap: 6px; }
.tm-proposal, .tm-ballot { border: 1px solid var(--border); border-radius: var(--radius-md); padding: 8px 10px; background: var(--card); }
.tm-proposal.is-win { border-color: color-mix(in srgb, var(--ok) 50%, transparent); }
.tm-speech { display: flex; gap: 8px; align-items: flex-start; padding: 6px 0; border-top: 1px dashed var(--border); }
.tm-speech.is-owner { background: var(--accent-subtle); border-radius: var(--radius-sm); padding: 6px; border-top: 0; }
.tm-minutes, .tm-minutes-post { border: 1px solid var(--border); border-radius: 16px; background: var(--bg-elevated); padding: 14px; font-size: 13px; }
.tm-minutes h4 { font-size: 13.5px; color: var(--text-strong); display: flex; align-items: center; gap: 8px; margin: 0 0 6px; }
.tm-minutes ol, .tm-minutes ul { margin: 8px 0 0 18px; padding: 0; line-height: 1.7; }
.tm-minutes-post { margin: 10px auto; max-width: 648px; }
.tm-minutes-head { display: flex; align-items: center; gap: 8px; color: var(--text-strong); margin-bottom: 6px; }
.tm-minutes-head .tm-spacer { flex: 1; }
.tm-minutes-text { white-space: pre-wrap; font-size: 12.5px; color: var(--text); line-height: 1.6; }
.tm-action { display: flex; gap: 10px; align-items: flex-start; padding: 8px 0; border-bottom: 1px solid var(--border); font-size: 13px; }
.tm-stub.is-meeting { border-color: color-mix(in srgb, var(--accent) 45%, transparent); }
.tm-live-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--ok); flex-shrink: 0; box-shadow: 0 0 0 3px var(--ok-subtle); }

/* ── side cards ── */
.tm-card { border: 1px solid var(--border); background: var(--card); border-radius: var(--radius-lg); padding: 12px; margin-bottom: 12px; box-shadow: var(--shadow-sm); }
.tm-card-title { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; color: var(--text-strong); margin-bottom: 10px; flex-wrap: wrap; }
.tm-card-title .tm-spacer { flex: 1; }
.tm-muted { color: var(--muted); font-size: 12px; }
.tm-lane { font-family: var(--mono); font-size: 11px; padding: 1px 7px; border-radius: 999px; font-weight: 600; }
.tm-lane.llm { background: var(--accent-subtle); color: var(--accent); }
.tm-lane.rules { background: var(--warn-subtle); color: var(--warn-text, var(--warn)); }
.tm-brief-group { border-left: 2px solid var(--border-strong); padding: 2px 0 2px 10px; margin: 8px 0; }
.tm-brief-place { font-size: 12px; color: var(--muted); margin-bottom: 4px; display: flex; gap: 6px; align-items: center; }
.tm-brief-item { font-size: 13px; line-height: 1.5; display: flex; gap: 8px; }
.tm-brief-pointers { display: block; font-family: var(--mono); font-size: 11px; color: var(--muted); }
.tm-seq { font-family: var(--mono); font-size: 11px; color: var(--muted); white-space: nowrap; padding-top: 2px; }
.tm-mem-sec { border-top: 1px solid var(--border); padding: 8px 0 6px; }
.tm-mem-sec:first-of-type { border-top: 0; padding-top: 0; }
.tm-mem-head { display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 600; letter-spacing: .02em; text-transform: uppercase; color: var(--muted); margin-bottom: 4px; }
.tm-mem-head .tm-spacer { flex: 1; }
.tm-mem-cap { font-family: var(--mono); font-weight: 400; text-transform: none; cursor: help; }
.tm-mem-line { display: flex; gap: 8px; align-items: baseline; font-size: 13px; line-height: 1.5; margin: 3px 0; color: var(--text); }
.tm-mem-line .tm-chip { font-size: 11px; padding: 0 7px; flex-shrink: 0; }
.tm-mem-none, .tm-mem-more { font-size: 12px; margin: 2px 0; }
.tm-mem-more { font-style: italic; }
.tm-mem-toggle { margin-top: 6px; font-size: 12px; padding: 3px 10px 3px 6px; }
.tm-mem-history { margin-top: 8px; display: grid; gap: 8px; }
.tm-mem-old { border-left: 2px solid var(--border-strong); padding: 2px 0 2px 10px; }
.tm-mem-old .tm-mem-line { color: var(--muted); }
.tm-mem-old b { color: var(--text); font-weight: 600; }
.tm-select { appearance: none; background: var(--bg-elevated); border: 1px solid var(--border); color: var(--text); border-radius: var(--radius-sm); padding: 3px 24px 3px 8px; font: inherit; font-size: 12px; cursor: pointer; background-image: linear-gradient(45deg, transparent 50%, var(--muted) 50%), linear-gradient(135deg, var(--muted) 50%, transparent 50%); background-position: calc(100% - 12px) 50%, calc(100% - 8px) 50%; background-size: 4px 4px; background-repeat: no-repeat; }

.tm-case { border: 1px solid var(--border); border-radius: var(--radius-md); padding: 10px; margin-top: 8px; background: var(--bg-elevated); }
.tm-case.is-call { border-color: color-mix(in srgb, var(--danger) 50%, transparent); background: color-mix(in srgb, var(--danger) 6%, var(--bg-elevated)); }
.tm-case-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 12px; }
.tm-case-q { font-size: 13px; line-height: 1.5; margin: 8px 0; color: var(--text-strong); }
.tm-case-why { font-size: 12px; color: var(--muted); line-height: 1.5; }
.tm-answer { display: flex; gap: 6px; margin-top: 8px; }
.tm-answer input { flex: 1; min-width: 0; }
.tm-fields { display: grid; grid-template-columns: max-content 1fr; gap: 4px 12px; margin: 0; font-size: 12px; line-height: 1.45; }
.tm-fields dt { color: var(--muted); }
.tm-fields dd { margin: 0; color: var(--text-strong); overflow-wrap: anywhere; }
.tm-verdict { margin: 8px 0; padding: 8px 10px; border-radius: var(--radius-md); border: 1px solid var(--border); background: var(--card); }
.tm-verdict.is-block { border-color: color-mix(in srgb, var(--danger) 45%, transparent); }
.tm-verdict.is-hold { border-color: color-mix(in srgb, var(--warn) 45%, transparent); border-style: dashed; }
.tm-verdict-head { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); margin-bottom: 6px; }
.tm-evidence { display: inline-flex; flex-wrap: wrap; gap: 4px; margin-left: 4px; vertical-align: middle; }
.tm-ev { font-family: var(--font-mono, ui-monospace, monospace); font-size: 11px; padding: 0 6px; border-radius: 999px; border: 1px solid var(--border); color: var(--muted); background: var(--card); cursor: help; }
.tm-ev.is-claim { border-style: dashed; color: var(--warn-text, var(--warn)); border-color: color-mix(in srgb, var(--warn) 50%, transparent); }
.tm-pcard { margin-top: 8px; padding: 10px; border-radius: var(--radius-md); border: 1px solid color-mix(in srgb, var(--danger) 35%, transparent); background: var(--card); }
.tm-pcard.is-closed { border-color: var(--border); opacity: .92; }
.tm-pcard-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.tm-pcard-actions button { display: inline-flex; align-items: center; gap: 4px; }
.tm-standing { display: flex; align-items: flex-start; gap: 6px; margin-top: 8px; font-size: 12px; color: var(--text); cursor: pointer; }
.tm-standing input { margin-top: 2px; accent-color: var(--aim); }
.tm-pcard-note { margin-top: 6px; font-size: 12px; line-height: 1.45; }

/* ── needs you ── */
.tm-waiting { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--warn) 50%, transparent); background: var(--warn-subtle); color: var(--warn-text, var(--warn)); font-size: 12px; font-weight: 600; cursor: pointer; }
.tm-waiting:hover { filter: brightness(1.05); }
.tm-unread.is-warn { background: var(--warn); color: var(--warn-fg, #1a1200); margin-left: 2px; }
.tm-needs { width: 100%; max-width: 760px; margin: 0 auto; padding: 16px; }
.tm-recap { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.tm-recap li { display: flex; align-items: center; gap: 10px; font-size: 13px; flex-wrap: wrap; }
.tm-recap .tm-stub { padding: 2px 8px; font-size: 12px; }
.tm-decision { border-color: color-mix(in srgb, var(--danger) 50%, transparent); background: color-mix(in srgb, var(--danger) 5%, var(--card)); padding: 16px; }
.tm-decision-q { font-size: 15px; line-height: 1.55; margin: 6px 0 10px; color: var(--text-strong); }
.tm-decision .tm-case-row { display: flex; align-items: center; gap: 8px; font-size: 12px; flex-wrap: wrap; }
.tm-decision .tm-answer { margin-top: 12px; }
.tm-needs-empty { display: flex; gap: 10px; align-items: flex-start; }

.tm-meter { margin: 8px 0; }
.tm-meter-row { display: flex; justify-content: space-between; align-items: baseline; font-size: 12px; margin-bottom: 4px; gap: 8px; }
.tm-meter-row b { font-family: var(--mono); font-size: 13px; color: var(--text-strong); font-weight: 600; }
.tm-bar { height: 6px; border-radius: 999px; background: var(--bg-hover); overflow: hidden; }
.tm-bar > i { display: block; height: 100%; background: var(--accent); border-radius: inherit; }
.tm-bar > i.is-hot { background: var(--warn); }
.tm-bar > i.is-full { background: var(--danger); }
.tm-stat-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 10px; }
.tm-stat { border: 1px solid var(--border); border-radius: var(--radius-md); padding: 8px 10px; background: var(--bg-elevated); }
.tm-stat-l { font-size: 11px; color: var(--muted); }
.tm-stat-v { font-family: var(--mono); font-size: 15px; font-weight: 600; color: var(--text-strong); margin-top: 2px; }

/* ── pages (members / relay / ledger) ── */
.tm-page { padding: 16px; max-width: 1100px; width: 100%; margin: 0 auto; }
.tm-page-grid { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); gap: 14px; }
.tm-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.tm-table th { text-align: left; font-size: 11px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--muted); padding: 6px 8px; border-bottom: 1px solid var(--border); }
.tm-table td { padding: 8px; border-bottom: 1px solid color-mix(in srgb, var(--border) 60%, transparent); vertical-align: middle; }
.tm-table tr:last-child td { border-bottom: 0; }
.tm-lead-cell { display: flex; align-items: center; gap: 8px; min-width: 0; }
.tm-form { display: flex; flex-direction: column; gap: 10px; }
.tm-label { font-size: 12px; color: var(--muted); margin-bottom: 4px; display: block; }
.tm-pick { display: flex; flex-wrap: wrap; gap: 6px; }
.tm-pick label { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px 4px 4px; border: 1px solid var(--border); border-radius: 999px; cursor: pointer; font-size: 13px; background: var(--bg-elevated); }
.tm-pick label:has(input:checked) { border-color: var(--accent); background: var(--accent-subtle); }
.tm-pick input { accent-color: var(--accent); margin: 0 0 0 4px; }
.tm-bot-row { display: flex; align-items: center; gap: 8px; padding: 8px 0; border-bottom: 1px solid color-mix(in srgb, var(--border) 60%, transparent); flex-wrap: wrap; }
.tm-bot-row:last-child { border-bottom: 0; }
.tm-bot-main { flex: 1; min-width: 0; }
.tm-bot-why { flex: 1 1 100%; font-size: 12px; }
.tm-legacy { display: inline-block; padding: 0 6px; border: 1px dashed var(--border); border-radius: 999px; font-size: 11px; }
.tm-panel { padding: 12px; display: flex; flex-direction: column; gap: 10px; font-size: 13px; }
.tm-panel-row { display: flex; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px solid color-mix(in srgb, var(--border) 60%, transparent); }
.tm-panel-row:last-child { border-bottom: 0; }

.tm-relay { display: grid; grid-template-columns: 1fr auto 1fr auto 1fr; align-items: center; gap: 6px; margin: 6px 0 4px; }
.tm-node { border: 1px solid var(--border); border-radius: var(--radius-md); padding: 8px 10px; background: var(--bg-elevated); min-width: 0; }
.tm-node.is-parent { border-color: var(--accent); background: var(--accent-subtle); }
.tm-node-k { font-size: 10px; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); font-weight: 600; }
.tm-node-v { font-family: var(--mono); font-size: 12px; color: var(--text-strong); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 2px; }
.tm-arrow { color: var(--muted); display: grid; place-items: center; }
.tm-relay-sum { font-size: 13px; color: var(--text); margin-top: 6px; }

.tm-ledger td { font-family: var(--mono); font-size: 12px; }
.tm-ledger td.tm-json { color: var(--muted); max-width: 520px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
.tm-ledger td.tm-json.is-open { white-space: pre-wrap; word-break: break-all; color: var(--text); }
.tm-type { color: var(--accent); }

.tm-break { overflow-wrap: anywhere; word-break: break-word; }
.tm-chip.is-wrap { white-space: normal; max-width: 100%; overflow-wrap: anywhere; }
.tm-ellipsis { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tm-xscroll { overflow-x: auto; }
.tm-pop-handle { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.tm-empty { text-align: center; color: var(--muted); padding: 32px 12px; font-size: 13px; }

/* ── members: team tree (Owner -> leads, left to right, role card on the right) ── */
.tm-members-tabs { display: inline-flex; margin-bottom: 12px; }
.tm-tree-wrap { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 12px; min-height: 440px; }
.tm-tree-view { position: relative; overflow: hidden; height: 460px; border: 1px solid var(--border); border-radius: var(--radius-md); cursor: grab; touch-action: none;
  background-color: var(--bg-elevated); background-image: radial-gradient(color-mix(in srgb, var(--muted) 28%, transparent) 1px, transparent 1px); background-size: 18px 18px; }
.tm-tree-view:active { cursor: grabbing; }
.tm-tree-inner { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
.tm-tree-edges { position: absolute; left: 0; top: 0; overflow: visible; pointer-events: none; }
.tm-tree-edges path { fill: none; stroke: var(--border-strong); stroke-width: 1.6; }
.tm-tree-edges path.is-sel { stroke: var(--accent); stroke-width: 2.4; }
.tm-tnode { position: absolute; display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; text-align: left; cursor: pointer; color: var(--text);
  background: var(--card); border: 1px solid var(--border); border-radius: var(--radius-lg); box-shadow: var(--shadow-sm); font: inherit; overflow: hidden; }
.tm-tnode:hover { border-color: var(--border-strong); }
.tm-tnode:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.tm-tnode.is-sel { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-subtle), var(--shadow-sm); }
.tm-tnode.is-legacy { border-style: dashed; }
.tm-legacy-tag { flex: none; white-space: nowrap; line-height: 1.35; font-style: normal; font-size: 11px; margin-right: 4px; padding: 0 6px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--warn) 50%, transparent); background: var(--warn-subtle); color: var(--warn-text, var(--warn)) !important; font-weight: 600; }
.tm-tnode.is-owner { flex-direction: row; align-items: center; gap: 10px; background: var(--accent-subtle); border-color: color-mix(in srgb, var(--accent) 45%, transparent); }
.tm-tnode-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.tm-tnode-main { display: flex; flex-direction: column; min-width: 0; flex: 1; line-height: 1.25; }
.tm-tnode-main b { color: var(--text-strong); font-weight: 600; font-size: 14px; }
.tm-tnode-main small { color: var(--muted); font-size: 11.5px; }
.tm-tnode-duty { font-size: 12.5px; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tm-tnode-duty.is-empty { color: var(--muted); font-style: italic; }
.tm-tnode-groups { display: flex; gap: 6px; align-items: center; min-width: 0; overflow: hidden; font-size: 11.5px; }
.tm-tgroup { display: inline-flex; align-items: center; gap: 2px; padding: 1px 7px 1px 5px; border-radius: 999px; background: var(--bg-hover); color: var(--muted); white-space: nowrap; max-width: 140px; overflow: hidden; text-overflow: ellipsis; }
.tm-tnode-project { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; font-weight: 500; color: var(--accent); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tm-tnode-project.is-empty { color: var(--muted); font-weight: 400; font-style: italic; }
.tm-tworker { position: absolute; display: flex; flex-direction: column; justify-content: center; gap: 2px; padding: 6px 10px; border: 1px dashed var(--border-strong); border-radius: var(--radius-md); background: var(--card); line-height: 1.25; overflow: hidden; }
.tm-tworker b { font-size: 12.5px; font-weight: 600; color: var(--text-strong); }
.tm-tworker small { font-size: 11px; color: var(--muted); }
.tm-tworker.is-sel { border-color: color-mix(in srgb, var(--accent) 60%, transparent); }
.tm-tree-empty { position: absolute; inset: 0; display: grid; place-items: center; color: var(--muted); font-size: 13px; padding: 0 16px; pointer-events: none; }
.tm-tree-empty-box { pointer-events: auto; max-width: 340px; display: flex; flex-direction: column; gap: 8px; padding: 16px; border: 1px dashed var(--border-strong); border-radius: var(--radius-lg); background: var(--card); }
.tm-tree-empty-box b { color: var(--text-strong); font-size: 14px; }
.tm-tree-empty-act { display: flex; align-items: center; gap: 10px; }
.tm-ttoggle { position: absolute; min-width: 28px; height: 28px; padding: 0 7px; display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; cursor: pointer;
  border: 1px solid var(--border-strong); background: var(--card); color: var(--text); font-size: 12px; font-weight: 600; box-shadow: var(--shadow-sm); z-index: 1; }
.tm-ttoggle:hover { border-color: var(--accent); color: var(--accent); }
.tm-ttoggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.tm-ttoggle.is-open { background: var(--accent-subtle); border-color: color-mix(in srgb, var(--accent) 50%, transparent); color: var(--accent); }
.tm-tree-bar { position: absolute; left: 10px; top: 10px; display: flex; gap: 2px; padding: 3px; background: var(--card); border: 1px solid var(--border); border-radius: var(--radius-md); box-shadow: var(--shadow-sm); cursor: default; }
.tm-tree-bar button { display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 8px; border: 0; border-radius: var(--radius-sm); background: transparent; color: var(--text); cursor: pointer; font-size: 12px; }
.tm-tree-bar button:hover:not(:disabled) { background: var(--bg-hover); }
.tm-tree-bar button:disabled { opacity: .35; cursor: not-allowed; }
.tm-tree-zoom { position: absolute; right: 10px; bottom: 10px; display: flex; align-items: center; gap: 2px; padding: 3px; background: var(--card); border: 1px solid var(--border); border-radius: var(--radius-md); box-shadow: var(--shadow-sm); cursor: default; }
.tm-tree-zoom button { display: inline-flex; align-items: center; gap: 4px; height: 26px; min-width: 26px; justify-content: center; padding: 0 6px; border: 0; border-radius: var(--radius-sm); background: transparent; color: var(--text); cursor: pointer; font-size: 12px; }
.tm-tree-zoom button:hover:not(:disabled) { background: var(--bg-hover); }
.tm-tree-zoom button:disabled { opacity: .35; cursor: not-allowed; }
.tm-tree-zoom .tm-mono { font-size: 12px; min-width: 40px; text-align: center; color: var(--muted); }
.tm-tree-fit { border-left: 1px solid var(--border) !important; border-radius: 0 var(--radius-sm) var(--radius-sm) 0 !important; padding-left: 8px !important; }
.tm-rolecard { border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--bg-elevated); padding: 14px; overflow-y: auto; max-height: 460px; font-size: 13px; }
.tm-rolecard-head { display: flex; align-items: center; gap: 10px; }
.tm-rolecard-name { font-weight: 700; font-size: 15px; color: var(--text-strong); }
.tm-rolecard-sec { margin-top: 14px; }
.tm-rolecard-k { font-size: 11px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); margin-bottom: 5px; }
.tm-rolecard-list { margin: 0; padding-left: 18px; line-height: 1.55; }
@media (max-width: 760px) {
  .tm-tree-wrap { grid-template-columns: 1fr; }
  .tm-tree-view { height: 360px; }
  .tm-rolecard { max-height: none; }
}

/* ── narrow (phone) ── */
.tm-narrow-switch { display: none; }
@media (max-width: 760px) {
  .tm-top { padding: 8px 12px; gap: 8px; }
  .tm-title { font-size: 16px; }
  .tm-title-sub, .tm-live-text { display: none; }
  .tm-tabs { order: 3; width: 100%; }
  .tm-body { display: flex; flex-direction: column; }
  .tm-rail { border-right: 0; border-bottom: 1px solid var(--border); padding: 8px; display: flex; gap: 6px; overflow-x: auto; overflow-y: hidden; flex-shrink: 0; scrollbar-width: none; }
  .tm-rail .tm-sec { display: none; }
  .tm-rail .tm-ch { width: auto; flex-shrink: 0; border: 1px solid var(--border); padding: 4px 10px 4px 4px; }
  .tm-rail .tm-ch-meta { display: none; }
  .tm-ch-name { max-width: 150px; }
  .tm-narrow-switch { display: flex; padding: 8px 12px 0; }
  .tm-body[data-pane="chat"] .tm-side { display: none; }
  .tm-body[data-pane="side"] .tm-center, .tm-body[data-pane="side"] .tm-rail { display: none; }
  .tm-side { border-left: 0; flex: 1; }
  .tm-center { flex: 1; }
  .tm-scroll { padding: 10px 12px 6px; }
  .tm-chhead { padding: 8px 12px; }
  .tm-composer { padding: 8px 12px 12px; }
  .tm-msg { max-width: 100%; }
  .tm-page { padding: 12px; }
  .tm-page-grid { grid-template-columns: 1fr; }
  .tm-relay { grid-template-columns: 1fr; }
  .tm-arrow { transform: rotate(90deg); height: 16px; }
  .tm-drawer { width: 100%; }
  .tm-hide-narrow { display: none; }
}

/* ── leads now (right rail, top) ── */
.tm-now-count { font-size: 12px; font-weight: 500; padding: 1px 8px; border-radius: 999px; border: 1px solid var(--border); color: var(--muted); background: var(--bg-elevated); white-space: nowrap; }
.tm-now-count.is-on { border-color: color-mix(in srgb, var(--warn) 55%, transparent); background: var(--warn-subtle); color: var(--warn-text, var(--warn)); font-weight: 600; }
.tm-now-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.tm-now-item { --tone: var(--border-strong, var(--border)); border-radius: var(--radius-md); border: 1px solid var(--border); border-left: 3px solid var(--tone); background: var(--bg-elevated); overflow: hidden; }
.tm-now-item.is-err { --tone: var(--danger); background: color-mix(in srgb, var(--danger) 6%, var(--bg-elevated)); }
.tm-now-item.is-warn { --tone: var(--warn); }
.tm-now-item.is-assign { --tone: var(--aim); }
.tm-now-item.is-info { --tone: var(--info); }
.tm-now-btn { display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 8px; border: 0; background: transparent; color: inherit; text-align: left; font: inherit; cursor: pointer; }
.tm-now-btn:hover { background: var(--bg-hover); }
.tm-now-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.tm-now-btn.is-static { cursor: default; }
.tm-now-btn.is-static:hover { background: transparent; }
.tm-now-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
.tm-now-row { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.tm-now-name { color: var(--text-strong); font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tm-now-project { align-self: flex-start; max-width: 100%; margin-top: -1px; padding: 0 6px; border-radius: 999px; border: 1px solid var(--border); background: var(--card); color: var(--muted); font-size: 11px; line-height: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tm-now-tags { display: flex; gap: 4px; min-width: 0; flex-wrap: wrap; }
.tm-now-project.is-legacy { border-style: dashed; color: var(--warn-text, var(--warn)); border-color: color-mix(in srgb, var(--warn) 45%, transparent); }
.tm-now-status { margin-left: auto; font-size: 12px; font-weight: 600; white-space: nowrap; color: var(--muted); }
.tm-now-status.is-err { color: var(--danger-text, var(--danger)); }
.tm-now-status.is-warn { color: var(--warn-text, var(--warn)); }
.tm-now-status.is-assign { color: var(--aim); }
.tm-now-status.is-info { color: var(--info-text, var(--info)); }
.tm-now-age { font-weight: 400; color: var(--muted); }
.tm-now-why { font-size: 12px; color: var(--text); overflow-wrap: anywhere; }
.tm-now-go { color: var(--muted); flex: none; }
.tm-now-foot { margin-top: 8px; font-size: 11px; }

/* W-LC: limits, models, close group, remove impact */
.tm-note { display: flex; align-items: flex-start; gap: 8px; padding: 7px 10px; margin: 0 0 8px; border-radius: var(--radius-sm); font-size: 12px; line-height: 1.45; border: 1px solid var(--border); }
.tm-note svg { flex-shrink: 0; margin-top: 2px; }
.tm-note.is-warn { background: var(--warn-subtle); border-color: color-mix(in srgb, var(--warn) 40%, transparent); color: var(--warn-text, var(--warn)); }
.tm-note.is-info { background: color-mix(in srgb, var(--info) 10%, transparent); border-color: color-mix(in srgb, var(--info) 35%, transparent); color: var(--info-text, var(--info)); }
.tm-limits-row { display: flex; align-items: center; gap: 8px; margin-top: 10px; padding-top: 8px; border-top: 1px solid var(--border); font-size: 12px; flex-wrap: wrap; }
.tm-limit-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 14px; }
.tm-limit-field { display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: var(--text); min-width: 0; }
.tm-limit-field input, .tm-limit-field .tm-select { width: 100%; font-size: 13px; padding-top: 6px; padding-bottom: 6px; }
.tm-impact { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.tm-impact li { display: flex; align-items: flex-start; gap: 8px; font-size: 13px; color: var(--text); padding: 6px 8px; border-radius: var(--radius-sm); background: var(--bg-hover); }
.tm-impact li svg { flex-shrink: 0; margin-top: 2px; color: var(--muted); }
.tm-impact li.is-warn svg { color: var(--warn-text, var(--warn)); }
.tm-chhead > .tm-chip, .tm-chhead > button { margin-left: auto; flex-shrink: 0; }
@media (max-width: 760px) { .tm-limit-grid { grid-template-columns: 1fr; } }
.tm-link { color: var(--aim); text-decoration: underline; text-underline-offset: 2px; }
.tm-impact li svg.lucide-check { color: var(--ok-text, var(--ok)); }
/* Across owners (CrossOwnerView.jsx) */
.tm-cross-line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 6px 0; border-top: 1px solid var(--border); }
.tm-cross-line:first-of-type { border-top: 0; }
.tm-check { display: flex; align-items: center; gap: 6px; padding: 3px 0; cursor: pointer; }
[data-testid="tm-cross"] .tm-field { display: flex; flex-direction: column; align-items: stretch; gap: 4px; margin: 0 0 10px; }
[data-testid="tm-cross"] .tm-field > span { font-size: 12.5px; color: var(--muted); }

/* ── the first version's page (SimpleApp.jsx): big steps, people round, Bots square ── */
.tms-body { flex: 1; min-height: 0; display: grid; grid-template-columns: 260px minmax(0, 1fr); }
.tms-rail { border-right: 1px solid var(--border); padding: 14px 10px; display: flex; flex-direction: column; gap: 8px; overflow-y: auto; }
.tms-brand { font-weight: 700; font-size: 18px; color: var(--text-strong); padding: 0 6px 6px; }
.tms-sec { font-size: 12px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; padding: 10px 6px 2px; }
.tms-room { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 10px 12px; border-radius: var(--radius-md); border: 1px solid transparent; background: transparent; color: var(--text); cursor: pointer; text-align: left; }
.tms-room:hover { background: var(--bg-hover); }
.tms-room[aria-current="true"] { background: var(--accent-subtle); border-color: color-mix(in srgb, var(--accent) 35%, transparent); }
.tms-room-name { font-weight: 600; font-size: 15px; }
.tms-room-meta { font-size: 12px; color: var(--muted); }
.tms-main { min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: auto; }

.tms-steps { display: flex; flex-direction: column; gap: 14px; padding: 28px; max-width: 640px; }
.tms-steps.is-inline { padding: 14px 18px; max-width: none; border-bottom: 1px solid var(--border); gap: 10px; }
.tms-step { display: flex; gap: 14px; align-items: flex-start; padding: 14px 16px; border-radius: var(--radius-lg, 12px); border: 1px solid var(--border); background: var(--card); }
.tms-step.is-now { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-subtle); }
.tms-step-body { display: flex; flex-direction: column; gap: 10px; min-width: 0; flex: 1; }
.tms-step-say { font-size: 17px; font-weight: 600; color: var(--text-strong); line-height: 34px; }
.tms-step-say.is-later { color: var(--muted); font-weight: 500; }
.tms-num { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; flex-shrink: 0; font-weight: 700; font-size: 16px; background: var(--bg-elevated); color: var(--muted); border: 1px solid var(--border); }
.tms-num.is-done { background: var(--ok); color: #fff; border-color: var(--ok); }
.tms-step.is-now .tms-num:not(.is-done) { background: var(--accent); color: var(--accent-fg); border-color: var(--accent); }
.tms-field { display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: var(--muted); max-width: 360px; }
.tms-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.tms-row > input, .tms-row > div:first-child { max-width: 260px; }
.tms .tms-big { font-size: 15px; padding: 10px 20px; min-height: 42px; align-self: flex-start; display: inline-flex; align-items: center; gap: 8px; }
.tms-link-btn { border-radius: var(--radius-md); background: var(--accent); color: var(--accent-fg); text-decoration: none; font-weight: 600; }
.tms-hint { color: var(--muted); font-size: 14px; }
.tms-invited { display: flex; gap: 6px; flex-wrap: wrap; }
.tms-pill { display: inline-flex; align-items: center; gap: 4px; padding: 1px 8px; border-radius: 999px; font-size: 12px; background: var(--bg-elevated); border: 1px solid var(--border); color: var(--muted); white-space: nowrap; }
.tms-pill.is-ok { color: var(--ok-text, var(--ok)); background: var(--ok-subtle); border-color: transparent; }
.tms-pill.is-warn { color: var(--warn-text, var(--warn)); background: var(--warn-subtle); border-color: transparent; }
.tms-tiles { display: flex; gap: 8px; flex-wrap: wrap; }
.tms-tile { display: inline-flex; align-items: center; gap: 8px; padding: 8px 14px 8px 8px; border-radius: var(--radius-md); border: 1px solid var(--border); background: var(--bg); color: var(--text); font-size: 15px; font-weight: 600; cursor: pointer; }
.tms-tile.is-on { border-color: var(--accent); background: var(--accent-subtle); }
.tms-tile:disabled { opacity: .5; cursor: not-allowed; }
.tms-hint.is-warn { color: var(--warn-text, var(--warn)); }
.tms-hint .tm-btn, .tms-hint > div { margin-top: 6px; }
.tms-welcome { display: flex; flex-direction: column; gap: 6px; max-width: 620px; padding: 14px 16px; border-radius: var(--radius-md); border: 1px solid var(--border); background: var(--bg-elevated); }
.tms-welcome-title { font-size: 17px; font-weight: 700; color: var(--text); }
.tms-welcome .tms-hint { line-height: 1.45; }
.tms-modes { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px; max-width: 620px; }
.tms-field:has(.tms-modes) { max-width: 620px; }
.tms-mode { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; text-align: left; padding: 10px 12px; border-radius: var(--radius-md); border: 1px solid var(--border); background: var(--bg); color: var(--text); cursor: pointer; font: inherit; }
.tms-mode .tms-hint { font-size: 13px; line-height: 1.35; }
.tms-mode-head { display: inline-flex; align-items: center; gap: 6px; font-size: 14px; }
.tms-mode.is-on { border-color: var(--accent); background: var(--accent-subtle); }
.tms-mode:disabled { opacity: .6; cursor: not-allowed; }
.tms-share-first { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; max-width: 620px; padding: 10px 12px; border-radius: var(--radius-md); border: 1px dashed var(--border); }
.tms-share-first .tms-hint { line-height: 1.45; }
.tms-invite { display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: var(--radius-md); border: 1px solid var(--accent); background: var(--accent-subtle); }
.tms-invite-say { font-size: 14px; }

.tms-room-grid { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 260px; }
.tms-center { min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.tms-head { display: flex; align-items: center; gap: 10px; padding: 12px 18px; border-bottom: 1px solid var(--border); }
.tms-title { font-size: 18px; font-weight: 700; color: var(--text-strong); }
.tms-small-link { font-size: 12px; color: var(--muted); display: inline-flex; align-items: center; gap: 4px; }
.tms-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 14px 18px; display: flex; flex-direction: column; gap: 12px; }
.tms-note { align-self: center; font-size: 12px; color: var(--muted); background: var(--bg-elevated); border-radius: 999px; padding: 2px 10px; }
.tms-note.is-warn { color: var(--warn-text, var(--warn)); background: var(--warn-subtle); border-radius: var(--radius-md); padding: 6px 12px; max-width: 90%; text-align: center; }
.tms-msg { display: flex; gap: 10px; align-items: flex-start; }
.tms-msg-body { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.tms-msg-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.tms-time { font-size: 11px; color: var(--muted); }
.tms-bubble { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.45; padding: 8px 12px; border-radius: 12px; background: var(--card); border: 1px solid var(--border); }
.tms-msg.is-person .tms-bubble { background: var(--accent-subtle); border-color: transparent; }
.tms-work { display: flex; gap: 6px; flex-wrap: wrap; }
.tms-av { width: 34px; height: 34px; display: grid; place-items: center; flex-shrink: 0; }
.tms-av.sm { width: 24px; height: 24px; }
.tms-av.is-person { border-radius: 50%; background: var(--accent); color: var(--accent-fg); }
.tms-av.is-person.is-you { background: color-mix(in srgb, var(--accent) 70%, #000); }
.tms-av.is-bot { border-radius: 9px; background: var(--bg-elevated); color: var(--text); border: 1.5px solid var(--border-strong, var(--border)); }
.tms-name { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.tms-bot-tag { font-size: 11px; font-weight: 700; padding: 0 6px; border-radius: 4px; background: var(--text); color: var(--bg); line-height: 17px; }
.tms-owner { color: var(--muted); font-size: 13px; }
.tms-composer { position: relative; padding: 10px 18px 14px; border-top: 1px solid var(--border); }
.tms-composer-box { display: flex; gap: 8px; align-items: flex-end; border: 1px solid var(--border); border-radius: var(--radius-md); padding: 6px 6px 6px 12px; background: var(--card); }
.tms-pop { position: absolute; bottom: 100%; left: 18px; margin-bottom: 4px; min-width: 260px; background: var(--card); border: 1px solid var(--border); border-radius: var(--radius-md); box-shadow: var(--shadow-lg, 0 8px 24px rgba(0,0,0,.2)); padding: 4px; z-index: 5; }
.tms-pop-item { display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 8px; border: 0; background: transparent; color: var(--text); border-radius: var(--radius-sm); cursor: pointer; text-align: left; }
.tms-pop-item:hover { background: var(--bg-hover); }
.tms-members { border-left: 1px solid var(--border); padding: 12px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; }
.tms-member { display: flex; align-items: center; gap: 8px; padding: 4px 2px; }
.tms-member .tms-name { flex-wrap: wrap; }
.tms-x { border: 0; background: transparent; color: var(--muted); cursor: pointer; padding: 4px; border-radius: var(--radius-sm); }
.tms-x:hover { color: var(--danger); background: var(--danger-subtle); }
.tms-member-actions { margin-top: 10px; }
.tms-not-woken { margin: -2px 0 2px 44px; font-size: 12px; color: var(--muted); line-height: 1.35; }
.tms-note.is-br { color: var(--text); background: var(--accent-subtle); border-radius: var(--radius-md); padding: 6px 12px; max-width: 90%; text-align: center; }
.tms-rules { margin-top: 10px; border-top: 1px solid var(--border); padding-top: 8px; }
.tms-rules > summary { cursor: pointer; font-weight: 600; font-size: 14px; padding: 2px 0; }
.tms-rules .tms-hint { font-size: 12px; margin: 4px 0 6px; line-height: 1.35; }
.tms-rules-box { width: 100%; box-sizing: border-box; font-size: 12.5px; line-height: 1.4; resize: vertical; min-height: 140px; }
.tms-rules-text { white-space: pre-wrap; font-size: 12.5px; line-height: 1.4; color: var(--muted); }

/* ── a room at a glance: live dots, live lines, task cards, light Markdown, top bar ── */
.tms-bar { display: flex; gap: 14px; padding: 4px 18px; font-size: 12px; color: var(--muted); border-bottom: 1px solid var(--border); background: var(--bg-elevated); }
.tms-bar > span + span::before { content: "·"; margin-right: 14px; color: var(--border-strong, var(--muted)); }
.tms-bar.is-out { color: var(--warn-text, var(--warn)); background: var(--warn-subtle); align-items: center; }
.tms-bar-add { display: inline-flex; align-items: center; gap: 4px; margin-left: auto; padding: 1px 10px; border-radius: 999px; font: inherit; font-weight: 600; cursor: pointer; color: inherit; background: var(--bg); border: 1px solid color-mix(in srgb, var(--warn) 45%, transparent); }
.tms-bar-add:disabled { opacity: .6; cursor: default; }
.tms-bar-add:focus-visible { outline: 2px solid var(--accent, var(--warn)); outline-offset: 2px; }
.tms-av-wrap { position: relative; display: inline-grid; flex-shrink: 0; }
.tms-dot { position: absolute; right: -2px; bottom: -2px; width: 11px; height: 11px; border-radius: 50%; border: 2px solid var(--bg); background: var(--muted); }
.tms-dot.is-idle { background: color-mix(in srgb, var(--muted) 55%, transparent); }
.tms-dot.is-woken { background: var(--warn); animation: tms-pulse 1.2s ease-in-out infinite; }
.tms-dot.is-working { background: var(--info, var(--accent)); animation: tms-pulse 1s ease-in-out infinite; }
.tms-dot.is-done { background: var(--ok); }
@keyframes tms-pulse { 50% { opacity: .45; } }
@media (prefers-reduced-motion: reduce) { .tms-dot, .tms-typing i { animation: none !important; } }
.tms-live { padding: 4px 18px 0; display: flex; flex-direction: column; gap: 2px; }
.tms-live-line { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--muted); font-style: italic; }
.tms-typing { display: inline-flex; gap: 3px; }
.tms-typing i { width: 4px; height: 4px; border-radius: 50%; background: var(--muted); animation: tms-blink 1.2s infinite; }
.tms-typing i:nth-child(2) { animation-delay: .2s; }
.tms-typing i:nth-child(3) { animation-delay: .4s; }
@keyframes tms-blink { 0%, 80%, 100% { opacity: .25; } 40% { opacity: 1; } }
.tms-sleep { align-self: center; font-size: 12px; color: var(--muted); opacity: .85; }
.tms-bubble { white-space: normal; }
.tms-rich { display: flex; flex-direction: column; gap: 6px; }
.tms-rich.is-folded { max-height: 13.5em; overflow: hidden; -webkit-mask-image: linear-gradient(#000 70%, transparent); mask-image: linear-gradient(#000 70%, transparent); }
.tms-p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.tms-list { margin: 0; padding-left: 22px; }
ul.tms-list { list-style: disc; }
ol.tms-list { list-style: decimal; }
.tms-list li { display: list-item; }
.tms-pre { margin: 0; padding: 8px 10px; border-radius: 8px; background: var(--bg-elevated); border: 1px solid var(--border); font-family: var(--mono); font-size: 12.5px; overflow-x: auto; white-space: pre; }
.tms-code { font-family: var(--mono); font-size: .92em; padding: 0 4px; border-radius: 4px; background: var(--bg-elevated); border: 1px solid var(--border); }
.tms-more { align-self: flex-start; display: inline-flex; align-items: center; gap: 3px; margin-top: 2px; padding: 0; border: 0; background: none; color: var(--accent); font-size: 12px; cursor: pointer; }
.tms-task { border: 1px solid var(--border-strong, var(--border)); border-radius: 12px; background: var(--card); overflow: hidden; min-width: min(420px, 100%); }
.tms-task-ask { padding: 9px 12px; border-bottom: 1px solid var(--border); display: flex; flex-direction: column; }
.tms-task-row { padding: 8px 12px; display: flex; flex-direction: column; gap: 6px; }
.tms-task-row + .tms-task-row { border-top: 1px dashed var(--border); }
.tms-task-head { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.tms-task-who { display: inline-flex; align-items: center; gap: 6px; }
.tms-task-who .tms-av { width: 22px; height: 22px; border-radius: 6px; }
.tms-task-who .tms-av svg { width: 13px; height: 13px; }
.tms-task-who .tms-dot { width: 9px; height: 9px; }
.tms-state { font-size: 12px; font-weight: 600; padding: 1px 9px; border-radius: 999px; background: var(--bg-elevated); color: var(--muted); }
.tms-state.is-work { background: color-mix(in srgb, var(--info, var(--accent)) 15%, transparent); color: var(--info-text, var(--accent)); }
.tms-state.is-ok { background: var(--ok-subtle); color: var(--ok-text, var(--ok)); }
.tms-state.is-warn { background: var(--warn-subtle); color: var(--warn-text, var(--warn)); }
.tms-task-take { font-size: 12.5px; color: var(--muted); }
.tms-result { border-left: 3px solid var(--ok); padding: 4px 0 4px 10px; display: flex; flex-direction: column; gap: 4px; }
.tms-result-label { display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; font-weight: 600; color: var(--ok-text, var(--ok)); }
.tms-result-sum { line-height: 1.45; overflow-wrap: anywhere; }
.tms-memo { padding: 0 18px; }
.tms-memo:empty { display: none; }
/* ── chat basics: sending, New messages line, scroll lock, @ pop-up, links ── */
.tms-scroll-wrap { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
.tms-msg.is-pending { opacity: .6; }
.tms-new-line { display: flex; align-items: center; gap: 10px; color: var(--danger-text, var(--danger)); font-size: 12px; font-weight: 600; }
.tms-new-line::before, .tms-new-line::after { content: ""; flex: 1; height: 1px; background: color-mix(in srgb, var(--danger) 55%, transparent); }
.tms-jump { position: absolute; left: 50%; bottom: 10px; transform: translateX(-50%); display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 999px; border: 1px solid var(--border-strong, var(--border)); background: var(--accent); color: var(--accent-fg); font-size: 12.5px; font-weight: 600; cursor: pointer; box-shadow: 0 4px 14px rgba(0,0,0,.25); }
.tms-pop-item.is-hi { background: var(--accent-subtle); }
.tms-send-err { margin-bottom: 6px; font-size: 12.5px; color: var(--danger-text, var(--danger)); }
.tms-a { color: var(--accent); text-decoration: underline; text-underline-offset: 2px; overflow-wrap: anywhere; }

/* one screen (room codes, 2026-12-26): rail buttons, room name menu, code chip, progress, thread */
.tms .tms-room-grid { grid-template-columns: minmax(0, 1fr); position: relative; }
.tms .tms-room-grid:has(.tms-thread) { grid-template-columns: minmax(0, 1fr) 360px; }
.tms-rail-acts { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
.tms-title-btn { display: inline-flex; align-items: center; gap: 4px; font-weight: 600; font-size: 15px; color: var(--text-strong);
  background: none; border: 1px solid transparent; border-radius: var(--radius-sm); padding: 2px 6px; cursor: pointer; }
.tms-title-btn:hover, .tms-title-btn[aria-expanded="true"] { border-color: var(--border); background: var(--bg-hover); }
.tms-code { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); background: var(--card);
  border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 3px 8px; cursor: pointer; }
.tms-code b { color: var(--text-strong); letter-spacing: 0.08em; font-family: ui-monospace, monospace; }
.tms-share { margin: 10px 18px 0; padding: 10px 12px; border: 1px solid var(--warn); background: var(--warn-subtle);
  border-radius: var(--radius-md); display: flex; flex-direction: column; gap: 6px; font-size: 13px; }
.tms-share code { font-size: 12px; user-select: all; }
.tms-menu { position: absolute; top: 48px; left: 14px; z-index: 5; width: 360px; max-height: 70vh; overflow-y: auto;
  background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 12px;
  display: flex; flex-direction: column; gap: 8px; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25); }
.tms-soon { color: var(--muted); font-size: 13px; gap: 6px; }
.tms-progress { border-top: 1px solid var(--border); padding: 6px 18px; display: flex; flex-direction: column; gap: 2px; max-height: 140px; overflow-y: auto; }
.tms-prog-row { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--text); background: none; border: 0;
  padding: 3px 4px; border-radius: var(--radius-sm); text-align: left; cursor: pointer; }
.tms-prog-row:hover { background: var(--bg-hover); }
.tms-thread { border-left: 1px solid var(--border); display: flex; flex-direction: column; min-height: 0; padding: 10px 12px; gap: 8px; }
.tms-thread .tms-scroll { flex: 1; }
.tms-replies { display: inline-flex; align-items: center; gap: 4px; margin-top: 4px; font-size: 12px; color: var(--accent);
  background: none; border: 0; padding: 0; cursor: pointer; }
.tms-replies.is-quiet { color: var(--muted); opacity: 0; }
.tms-msg:hover .tms-replies.is-quiet, .tms-replies.is-quiet:focus-visible { opacity: 1; }
.tms-h { font-size: 18px; margin: 0 0 6px; color: var(--text-strong); }
.tms-how { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 6px; color: var(--text); }
`;
const LC_REFUSAL = {
  unknown_lead: "This lead is already removed.",
  open_items: "Clear the open items first.",
  group_closed: "This group is already closed.",
  bad_model_id: "A model id is lower-case letters, digits, dots and dashes, like claude-haiku-4.5.",
  bad_limit: "Enter a whole number of at least 1 (at least 1 minute for the away pause)."
};
function errText(err) {
  let parsed = null;
  try {
    parsed = JSON.parse(err?.body || "");
  } catch {
  }
  const reason = parsed?.reason;
  if (reason && LC_REFUSAL[reason]) return LC_REFUSAL[reason];
  return err?.message || String(err);
}
function impactLines(imp, { bot = false } = {}) {
  if (!imp) return [];
  const out = [{ kind: "keep", text: "The Bot itself is kept: its chat, memory and history stay" }];
  if (bot) out.push({ kind: "info", text: "Its “Answer from its own chat” switch and its wake job are turned off" });
  for (const g of imp.groups || []) {
    out.push({
      kind: g.short ? "warn" : "info",
      text: g.short ? `#${g.title}: only ${g.left} active lead${g.left === 1 ? "" : "s"} left (a group needs 2)` : `#${g.title}: stops getting messages and wakes`
    });
  }
  if (imp.dms) out.push({ kind: "info", text: `${imp.dms} direct message${imp.dms === 1 ? "" : "s"} stop${imp.dms === 1 ? "s" : ""} reaching it` });
  for (const r of imp.requests || []) out.push({ kind: "warn", text: `${r.text} in #${r.group} is still ${r.state === "taken" ? "in progress" : "open"}` });
  for (const a of imp.actions || []) out.push({ kind: "warn", text: `Action item “${a.title}” in #${a.group} loses its owner (${a.state})` });
  for (const m of imp.meetings || []) out.push({ kind: "warn", text: `Meeting “${m.title}” in #${m.group} loses its ${m.role}` });
  for (const c of imp.cases || []) out.push({ kind: "warn", text: `A bar raiser case in ${c.group === "a direct message" ? c.group : `#${c.group}`} is ${c.state}` });
  const seen = /* @__PURE__ */ new Map();
  for (const l of out) {
    const s = seen.get(l.text);
    if (s) s.n += 1;
    else seen.set(l.text, { ...l, n: 1 });
  }
  return [...seen.values()].map(({ n, ...l }) => n > 1 ? { ...l, text: `${l.text} (${n} times)` } : l);
}
const BASE = "/api/apps/team-mode";
function TeamModePanel() {
  const api = useAppApi();
  const info = useAppInfo();
  const notify = useNotify();
  const navigate = useNavigate();
  const [me, setMe] = useState(null);
  const [state, setState] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState("");
  const [removing, setRemoving] = useState(false);
  const { bots } = useBots(api);
  const active = info?.active !== false;
  const load = useCallback(async () => {
    try {
      const [p, s] = await Promise.all([api.get(`${BASE}/panel`), api.get(`${BASE}/state`)]);
      setMe(p);
      setState(s);
      setErr("");
    } catch (e) {
      setErr(e?.message || String(e));
    }
  }, [api]);
  useEffect(() => {
    if (!active) return void 0;
    load();
    const id = setInterval(() => {
      if (!document.hidden) load();
    }, 5e3);
    return () => clearInterval(id);
  }, [load, active]);
  const act = async (fn, ok, toText) => {
    setBusy(true);
    try {
      await fn();
      if (ok) notify?.(ok, { type: "success" });
      await load();
      return true;
    } catch (e) {
      const msg = toText(e);
      setErr(msg);
      notify?.(msg, { type: "error" });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const bot = me?.slot_key ? (bots || []).find((b) => b.slot_key === me.slot_key) : null;
  const name = bot?.name || "This Bot";
  const groups = botGroups(state, me?.lead_id);
  return /* @__PURE__ */ jsxs("div", { className: "tm", "data-testid": "tm-panel", children: [
    /* @__PURE__ */ jsx("style", { children: css }),
    /* @__PURE__ */ jsxs("div", { className: "tm-panel", children: [
      /* @__PURE__ */ jsxs("div", { className: "tm-card-title", children: [
        /* @__PURE__ */ jsx(Users, { size: 15 }),
        "Team Mode"
      ] }),
      err && /* @__PURE__ */ jsx("div", { className: "tm-field-err", role: "alert", children: err }),
      !me && !err && /* @__PURE__ */ jsx("div", { className: "tm-muted", children: "Loading…" }),
      me && !me.bot && /* @__PURE__ */ jsx("div", { className: "tm-muted", children: "Open this tab on a Bot's page to see its Team Mode groups." }),
      me?.bot && !me.lead_id && /* @__PURE__ */ jsxs(Fragment, { children: [
        /* @__PURE__ */ jsxs("div", { className: "tm-muted", children: [
          name,
          " is not in the team. A Bot in the team can be added to group chats with Bots from other projects."
        ] }),
        /* @__PURE__ */ jsx("div", { children: /* @__PURE__ */ jsx(
          Btn,
          {
            primary: true,
            disabled: busy || !bot,
            "data-testid": "tm-panel-join",
            onClick: () => act(() => api.post(`${BASE}/leads`, addBody(bot)), `${name} joined the team`, addBotError),
            children: "Add to team"
          }
        ) })
      ] }),
      me?.bot && me.lead_id && /* @__PURE__ */ jsxs(Fragment, { children: [
        /* @__PURE__ */ jsxs("div", { className: "tm-muted", children: [
          bot?.project ? `Project: ${bot.project}. ` : "",
          name,
          " is in ",
          groups.in.length,
          " group",
          groups.in.length === 1 ? "" : "s",
          "."
        ] }),
        /* @__PURE__ */ jsxs("div", { "data-testid": "tm-panel-groups", children: [
          groups.in.length === 0 && /* @__PURE__ */ jsx("div", { className: "tm-muted", children: "No groups yet." }),
          groups.in.map((g) => /* @__PURE__ */ jsxs("div", { className: "tm-panel-row", children: [
            /* @__PURE__ */ jsx(Hash, { size: 13 }),
            /* @__PURE__ */ jsx("span", { className: "tm-break", style: { flex: 1 }, children: g.title }),
            /* @__PURE__ */ jsxs("span", { className: "tm-muted", children: [
              (g.members || []).length,
              " leads"
            ] })
          ] }, g.id))
        ] }),
        groups.in.length > 1 && /* @__PURE__ */ jsxs("div", { className: "tm-note is-info", children: [
          /* @__PURE__ */ jsx(TriangleAlert, { size: 14 }),
          /* @__PURE__ */ jsxs("span", { children: [
            "One memory for all ",
            groups.in.length,
            " groups: what it reads in one group can come up in another."
          ] })
        ] }),
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("label", { className: "tm-label", htmlFor: "tm-panel-pick", children: "Add to group" }),
          /* @__PURE__ */ jsxs("div", { style: { display: "flex", gap: 6 }, children: [
            /* @__PURE__ */ jsxs("select", { id: "tm-panel-pick", className: "tm-select", value: pick, onChange: (e) => setPick(e.target.value), disabled: busy || groups.open.length === 0, style: { flex: 1, minWidth: 0, fontSize: 13 }, children: [
              /* @__PURE__ */ jsx("option", { value: "", children: groups.open.length === 0 ? "No other groups" : "Choose a group…" }),
              groups.open.map((g) => /* @__PURE__ */ jsx("option", { value: g.id, children: g.title }, g.id))
            ] }),
            /* @__PURE__ */ jsxs(
              Btn,
              {
                primary: true,
                disabled: busy || !pick,
                "data-testid": "tm-panel-add",
                onClick: () => act(
                  () => api.post(`${BASE}/groups/${encodeURIComponent(pick)}/members`, { add: [me.lead_id] }),
                  `${name} was added to #${groups.open.find((g) => g.id === pick)?.title || "the group"}`,
                  groupError
                ).then((ok) => {
                  if (ok) setPick("");
                }),
                children: [
                  /* @__PURE__ */ jsx(Plus, { size: 13 }),
                  "Add"
                ]
              }
            )
          ] })
        ] }),
        bot?.bot && /* @__PURE__ */ jsx(ChatToolsSwitch, { api, crew: bot.bot, name, leadId: me.lead_id, notify }),
        /* @__PURE__ */ jsx("div", { children: /* @__PURE__ */ jsx(Btn, { danger: true, disabled: busy, "data-testid": "tm-panel-remove", onClick: () => setRemoving(true), children: "Remove from team" }) }),
        /* @__PURE__ */ jsxs("div", { className: "tm-muted", children: [
          "Remove takes ",
          name,
          " out of the team only. The Bot is kept."
        ] }),
        removing && /* @__PURE__ */ jsx(
          RemoveDialog,
          {
            api,
            leadId: me.lead_id,
            name,
            busy,
            onClose: () => setRemoving(false),
            onConfirm: () => act(() => removeFromTeam(api, me.lead_id, bot?.bot || ""), `${name} left the team; the Bot is kept`, addBotError).then(() => setRemoving(false))
          }
        )
      ] }),
      /* @__PURE__ */ jsx("div", { className: "tm-muted", children: /* @__PURE__ */ jsx("a", { href: "/apps/team-mode", className: "tm-link", onClick: (e) => {
        e.preventDefault();
        navigate("/apps/team-mode");
      }, children: "Open Team Mode" }) })
    ] })
  ] });
}
function ChatToolsSwitch({ api, crew, name, leadId, notify }) {
  const url = CHAT_TOOLS;
  const [view, setView] = useState(null);
  const [ask, setAsk] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    let live = true;
    api.get(url).then((v) => {
      if (live) setView(v);
    }, () => {
      if (live) setView(null);
    });
    return () => {
      live = false;
    };
  }, [api, url]);
  const { show, approved, on } = chatToolsSwitch(view, crew);
  if (!show) return null;
  const confirm = async () => {
    const next = ask;
    setBusy(true);
    setErr("");
    try {
      setView(await api.put(url, chatToolsBody(view, crew, next)));
      if (next && leadId) await api.post(`${BASE}/leads/${encodeURIComponent(leadId)}/wake`, {}).catch(() => null);
      notify?.(next ? `${name} can now answer the team from its own chat` : `Team Mode tools are off for ${name}`, { type: "success" });
      setAsk(null);
    } catch (e) {
      setErr(chatToolsError(e));
    } finally {
      setBusy(false);
    }
  };
  return /* @__PURE__ */ jsxs("div", { className: "tm-panel-switch", "data-testid": "tm-panel-chat-tools", children: [
    /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 8 }, children: [
      /* @__PURE__ */ jsxs("span", { style: { flex: 1 }, children: [
        /* @__PURE__ */ jsx("span", { className: "tm-label", style: { display: "block", margin: 0 }, children: "Answer from its own chat" }),
        /* @__PURE__ */ jsx("span", { className: "tm-muted", children: !approved ? "Approve Team Mode's Bot tools access on its app page first." : on ? `On: ${name} is woken in its own chat when the team needs it.` : "Off: Team Mode cannot wake this Bot." })
      ] }),
      /* @__PURE__ */ jsx("span", { "data-testid": "tm-panel-chat-tools-toggle", "data-on": on ? "true" : "false", children: /* @__PURE__ */ jsx(Toggle, { checked: on, disabled: busy || !approved && !on, label: "Answer from its own chat", onChange: (v) => setAsk(v) }) })
    ] }),
    ask !== null && /* @__PURE__ */ jsx(
      Modal,
      {
        open: true,
        onClose: busy ? () => {
        } : () => {
          setAsk(null);
          setErr("");
        },
        title: ask ? `Let ${name} answer the team from its own chat?` : `Turn off Team Mode tools for ${name}?`,
        maxWidth: 480,
        children: /* @__PURE__ */ jsxs("div", { className: "tm-form", "data-testid": "tm-panel-chat-tools-dialog", children: [
          /* @__PURE__ */ jsx("ul", { className: "tm-impact", children: (ask ? [
            `${name}'s own chat gets the Team Mode tools.`,
            `When someone @-mentions ${name} in a group, Team Mode wakes that chat. Each wake is a full turn and uses credits.`,
            "You can turn this off at any time."
          ] : [
            `${name}'s chat loses the Team Mode tools, and its wake job is removed.`,
            "Its next turn starts a fresh conversation. The messages stay visible.",
            `${name} stays in the team and in its groups.`
          ]).map((t, i) => /* @__PURE__ */ jsxs("li", { children: [
            /* @__PURE__ */ jsx(Check, { size: 14 }),
            /* @__PURE__ */ jsx("span", { children: t })
          ] }, i)) }),
          err && /* @__PURE__ */ jsx("div", { className: "tm-field-err", role: "alert", children: err }),
          /* @__PURE__ */ jsxs("div", { className: "tm-dialog-actions", children: [
            /* @__PURE__ */ jsx(Btn, { type: "button", disabled: busy, onClick: () => {
              setAsk(null);
              setErr("");
            }, children: "Cancel" }),
            /* @__PURE__ */ jsx(Btn, { primary: ask, danger: !ask, type: "button", disabled: busy, "data-testid": "tm-panel-chat-tools-confirm", onClick: confirm, children: ask ? "Turn on" : "Turn off" })
          ] })
        ] })
      }
    )
  ] });
}
function RemoveDialog({ api, leadId, name, busy, onClose, onConfirm }) {
  const [imp, setImp] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let live = true;
    api.get(`${BASE}/leads/${encodeURIComponent(leadId)}/impact`).then((r) => {
      if (live) setImp(r);
    }, (e) => {
      if (live) setErr(errText(e));
    });
    return () => {
      live = false;
    };
  }, [api, leadId]);
  const lines = impactLines(imp, { bot: true });
  return /* @__PURE__ */ jsx(Modal, { open: true, onClose: busy ? () => {
  } : onClose, title: `Remove ${name} from the team?`, maxWidth: 480, children: /* @__PURE__ */ jsxs("div", { className: "tm-form", "data-testid": "tm-panel-remove-dialog", children: [
    err ? /* @__PURE__ */ jsx("div", { className: "tm-field-err", role: "alert", children: err }) : !imp ? /* @__PURE__ */ jsx("div", { className: "tm-muted", children: "Checking what this touches…" }) : /* @__PURE__ */ jsx("ul", { className: "tm-impact", children: lines.map((x, i) => /* @__PURE__ */ jsxs("li", { className: x.kind === "warn" ? "is-warn" : "", children: [
      x.kind === "warn" ? /* @__PURE__ */ jsx(TriangleAlert, { size: 14 }) : x.kind === "keep" ? /* @__PURE__ */ jsx(Check, { size: 14 }) : /* @__PURE__ */ jsx(Hash, { size: 14 }),
      /* @__PURE__ */ jsx("span", { children: x.text })
    ] }, i)) }),
    /* @__PURE__ */ jsxs("div", { className: "tm-dialog-actions", children: [
      /* @__PURE__ */ jsx(Btn, { type: "button", disabled: busy, onClick: onClose, children: "Cancel" }),
      /* @__PURE__ */ jsx(Btn, { danger: true, type: "button", disabled: busy || !imp, "data-testid": "tm-panel-remove-confirm", onClick: onConfirm, children: "Remove from team" })
    ] })
  ] }) });
}
export {
  TeamModePanel as default
};
