import { useState, useCallback, useEffect } from "react";
function isBot(row) {
  return !!row && typeof row.name === "string" && row.name !== "default" && row.source !== "builtin";
}
function botHandle(row) {
  const raw = String(row?.display_name || "").trim() || String(row?.name || "").trim();
  return raw.replace(/\s+/g, "-").replace(/[^A-Za-z0-9._-]/g, "").slice(0, 40);
}
function workerRow(w) {
  return {
    key: String(w?.key || ""),
    title: String(w?.title || ""),
    status: String(w?.status || ""),
    // The host's side-panel group (done, working, with_conductor, ...): the tree's label.
    group: String(w?.group || ""),
    dispatched_by: String(w?.dispatched_by || "")
  };
}
function botRows(members, workspaces, workersBySlot) {
  const rows = Array.isArray(members?.members) ? members.members : Array.isArray(members) ? members : [];
  const wsList = Array.isArray(workspaces?.workspaces) ? workspaces.workspaces : [];
  const wsDefault = typeof workspaces?.default === "string" ? workspaces.default : "";
  const paths = new Map(wsList.map((w) => [w.name, w.path || null]));
  const byslot = workersBySlot || {};
  return rows.filter(isBot).map((m) => {
    const slot = typeof m.slot_key === "string" ? m.slot_key : "";
    const project = String(m.workspace || "") || wsDefault;
    const body = slot ? byslot[slot] : null;
    return {
      handle: botHandle(m),
      name: String(m.display_name || "").trim() || m.name,
      bot: m.name,
      // the host's per-app Bot list (bot-grants) names a Bot by this lower-case key
      slug: String(m.slug || m.name || "").toLowerCase(),
      slot_key: slot,
      session_label: slot ? `dashboard:${slot}` : "",
      project,
      project_path: paths.get(project) ?? null,
      description: String(m.description || ""),
      running: !!m.running,
      last_active_ts: typeof m.last_active_ts === "number" ? m.last_active_ts : null,
      workers: body && Array.isArray(body.workers) ? body.workers.map(workerRow) : null
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}
const ADD_ERRORS = {
  already_in_team: "This Bot is already in the team.",
  handle_taken: "Another lead in the team already has this name. Rename one of the Bots first.",
  not_a_bot: "That is not a Bot chat. Open the Bot once on the Bots page, then try again.",
  bad_bot: "That Bot name cannot be used here.",
  bad_handle: "This Bot has no usable name. Give it a display name on the Bots page.",
  bad_project: "This Bot's project name cannot be used here.",
  unknown_lead: "That lead is not in the team any more."
};
function addBotError(err) {
  const text = String(err?.body || err?.message || err || "");
  const m = text.match(/"reason"\s*:\s*"([a-z_]+)"/);
  const code = m ? m[1] : "";
  return ADD_ERRORS[code] || `Could not add the Bot${code ? ` (${code.replace(/_/g, " ")})` : ""}. Try again.`;
}
function addBody(bot) {
  return { bot: bot.bot, slot_key: bot.slot_key, display_name: bot.name === bot.bot ? "" : bot.name, project: bot.project };
}
function botGroups(state, leadId) {
  const groups = (state?.channels || []).filter((c) => c.kind === "group" && !c.closed);
  const has = (c) => !!leadId && (c.members || []).includes(leadId);
  return { in: groups.filter(has), open: groups.filter((c) => !has(c)) };
}
const GROUP_ERRORS = {
  group_size: "A group has 2 to 6 leads. This one is full.",
  group_closed: "That group is closed.",
  no_such_channel: "That group is gone.",
  not_a_lead: "This Bot is not in the team any more.",
  not_allowed: "Only the owner can change this group."
};
function groupError(err) {
  const text = String(err?.body || err?.message || err || "");
  const m = text.match(/"reason"\s*:\s*"([a-z_]+)"/);
  return m && GROUP_ERRORS[m[1]] || "Could not change the group. Try again.";
}
const CHAT_TOOLS = "/api/apps/team-mode/bot-grants";
function chatToolsSwitch(view, crew) {
  const declared = Array.isArray(view?.declaredScopes) ? view.declaredScopes : [];
  const scopes = Array.isArray(view?.scopes) ? view.scopes : [];
  const bots = Array.isArray(view?.bots) ? view.bots : [];
  return { show: declared.includes("tools"), approved: scopes.includes("tools"), on: !!crew && bots.includes(crew) };
}
function chatToolsBody(view, crew, on) {
  const others = (Array.isArray(view?.bots) ? view.bots : []).filter((b) => b !== crew);
  return { bots: on ? [...others, crew] : others };
}
async function removeFromTeam(api, leadId, crew) {
  await api.del(`/api/apps/team-mode/leads/${encodeURIComponent(leadId)}`);
  if (!crew) return;
  const view = await api.get(CHAT_TOOLS);
  if (chatToolsSwitch(view, crew).on) await api.put(CHAT_TOOLS, chatToolsBody(view, crew, false));
}
const CHAT_TOOLS_ERRORS = {
  app_not_installed: "Team Mode is not installed.",
  owner_only: "Only the owner can change this.",
  invalid_bot_grants: "Too many Bots are ticked for Team Mode.",
  bot_grants_not_saved: "Bot access was not saved. Try again."
};
function chatToolsError(err) {
  const text = String(err?.body || err?.message || err || "");
  const m = text.match(/"code"\s*:\s*"([a-z_]+)"/);
  return m && CHAT_TOOLS_ERRORS[m[1]] || "Could not change the switch. Try again.";
}
const REFRESH_MS = 1e4;
async function loadBots(api, { withWorkers = false } = {}) {
  const [members, workspaces, teams] = await Promise.all([
    api.get("/api/members"),
    api.get("/api/workspaces").catch(() => null),
    api.get("/api/teams").catch(() => null)
  ]);
  let workers = {};
  if (withWorkers) {
    const slots = (members?.members || []).map((m) => m.slot_key).filter(Boolean);
    const bodies = await Promise.all(slots.map((s) => api.get(`/api/chat/slots/${encodeURIComponent(s)}/crew-workers`).catch(() => null)));
    workers = Object.fromEntries(slots.map((s, i) => [s, bodies[i]]));
  }
  return { bots: botRows(members, workspaces, workers), teams: teams?.teams || [] };
}
function useBots(api, opts = {}) {
  const [data, setData] = useState({ bots: null, teams: [] });
  const [error, setError] = useState(null);
  const withWorkers = !!opts.withWorkers;
  const reload = useCallback(async () => {
    try {
      setData(await loadBots(api, { withWorkers }));
      setError(null);
    } catch (e) {
      setError(e?.message || String(e));
    }
  }, [api, withWorkers]);
  useEffect(() => {
    reload();
    const id = setInterval(() => {
      if (!document.hidden) reload();
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [reload]);
  return { ...data, error, loading: data.bots === null && !error, reload };
}
export {
  CHAT_TOOLS as C,
  addBotError as a,
  botGroups as b,
  addBody as c,
  chatToolsSwitch as d,
  chatToolsBody as e,
  chatToolsError as f,
  groupError as g,
  removeFromTeam as r,
  useBots as u
};
