// Pure helpers for what a room shows at a glance (SimpleApp.jsx): which Bot is doing
// what right now, each @ as one task card that its result lands on, light Markdown,
// and the room's thin top bar.

// ───────────────────────────────────────────── live state (GET /simple bots[].now)

/** The dot beside a Bot's square avatar: `idle | woken | working | done`. */
export function dotState(now) {
  const s = now?.state
  if (s === 'tool' || s === 'working') return 'working'
  if (s === 'woken' || s === 'done') return s
  return 'idle'
}

/** The words the dot's tooltip says. */
export const DOT_WORDS = { idle: 'Idle', woken: 'Woken', working: 'Working', done: 'Done' }

/** One live line per busy Bot: "Sage is writing a reply…", "Sage is using team_send…". */
export function liveLines(bots) {
  const out = []
  for (const b of bots || []) {
    const s = b.now?.state
    if (s === 'tool' && b.now.tool) out.push({ id: b.lead_id, text: `${b.name} is using ${b.now.tool}…` })
    else if (s === 'working') out.push({ id: b.lead_id, text: `${b.name} is writing a reply…` })
    else if (s === 'woken') out.push({ id: b.lead_id, text: `${b.name} is waking up…` })
  }
  return out
}

/** Grey lines for wakes a Bot's secretary held back: `[{ts, text}]`, oldest first.
 *  My Bots carry `not_woken` (with times); another owner's Bot only its newest `now`. */
export function sleepLines(bots, serverNow) {
  const out = []
  for (const b of bots || []) {
    for (const n of b.not_woken || []) out.push({ ts: n.ts, key: `${b.lead_id}-${n.ts}`, text: `${b.name} was not woken: ${n.why}` })
    if (!b.mine && b.now?.state === 'skipped') {
      const ts = b.now.since || serverNow || 0
      out.push({ ts, key: `${b.lead_id}-r`, text: `${b.name} was not woken: ${b.now.why || 'nothing new for it'}` })
    }
  }
  return out.sort((a, b) => a.ts - b.ts)
}

// ───────────────────────────────────────────── task cards

/** What a card says about one @, in the room's words. */
export const TASK = {
  open: ['Waiting', ''],
  taken: ['In progress', 'is-work'],
  asked: ['Has a question', 'is-warn'],
  declined: ['Said no', 'is-warn'],
  closed: ['Delivered', 'is-ok'],
  unanswered: ['No answer', 'is-warn'],
}

/**
 * Fold a room's messages into task cards. Every message with an @ that opened work is a
 * card (`cards: Map<seq, rows>`); each row is one Bot's part `{assignment_id, to, from,
 * state, label, tone, take, result, reason}`. The Bot's own "taking it" and its result
 * land on that row, so they are `hidden` from the chat. A question stays in the chat:
 * someone has to answer it.
 */
export function taskCards(folded) {
  const cards = new Map()
  const hidden = new Set()
  const rowById = new Map()
  for (const m of folded?.main || []) {
    if (!m.assignments?.length) continue
    const rows = m.assignments.map((a) => {
      const st = a.state === 'closed' && a.empty ? 'closed' : a.state
      const [label, tone] = TASK[st] || [st, '']
      const row = { assignment_id: a.assignment_id, to: a.to, from: a.from, state: a.state, label: a.state === 'closed' && a.empty ? 'Delivered, no result' : label, tone, take: null, result: null, reason: a.reason || '' }
      rowById.set(a.assignment_id, row)
      return row
    })
    cards.set(m.seq, rows)
  }
  for (const m of folded?.messages || []) {
    const ans = m.answers
    const row = ans && rowById.get(ans.assignment_id)
    if (!row) continue
    if (ans.response === 'result' || ans.response === 'no_result') { row.result = m; hidden.add(m.seq) }
    else if (ans.response === 'take') { row.take = m; hidden.add(m.seq) }
    else if (ans.response === 'decline') { row.reason = row.reason || ans.reason || m.text; hidden.add(m.seq) }
  }
  return { cards, hidden }
}

/** The first lines of a result, for the card: at most `n` letters, cut at a word. */
export function summary(text, n = 220) {
  const t = String(text || '').replace(/```[\s\S]*?```/g, '[code]').replace(/\s+/g, ' ').trim()
  if (t.length <= n) return { text: t, cut: t !== String(text || '').trim() }
  const cut = t.slice(0, n)
  return { text: `${cut.slice(0, Math.max(cut.lastIndexOf(' '), n - 30)).trimEnd()}…`, cut: true }
}

// ───────────────────────────────────────────── messages

/** A message long enough to fold: more than `lines` lines or `chars` letters. */
export function isLong(text, { lines = 12, chars = 700 } = {}) {
  const t = String(text || '')
  return t.length > chars || t.split('\n').length > lines
}

/**
 * Light Markdown, as blocks: ```code``` fences, "- " / "1. " lists, and paragraphs.
 * `[{type:'code', lang, text} | {type:'list', ordered, items} | {type:'p', text}]`.
 * Rendered as React elements, never as HTML, so a message cannot inject markup.
 */
export function blocks(text) {
  const out = []
  const lines = String(text || '').split('\n')
  let i = 0
  let para = []
  const flush = () => { if (para.length) { out.push({ type: 'p', text: para.join('\n') }); para = [] } }
  while (i < lines.length) {
    const line = lines[i]
    const fence = line.match(/^\s*```\s*([\w+-]*)\s*$/)
    if (fence) {
      flush()
      const body = []
      i += 1
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) { body.push(lines[i]); i += 1 }
      out.push({ type: 'code', lang: fence[1] || '', text: body.join('\n') })
      i += 1
      continue
    }
    const li = line.match(/^\s*(?:([-*•])|(\d+)[.)])\s+(.*)$/)
    if (li) {
      flush()
      const ordered = !li[1]
      const items = []
      while (i < lines.length) {
        const m = lines[i].match(/^\s*(?:([-*•])|(\d+)[.)])\s+(.*)$/)
        if (!m || !m[1] !== ordered) break
        items.push(m[3])
        i += 1
      }
      out.push({ type: 'list', ordered, items })
      continue
    }
    if (!line.trim()) flush()
    else para.push(line)
    i += 1
  }
  flush()
  return out
}

/**
 * Inline marks in one paragraph: `code`, **bold**, and @names. `names` is the set of
 * @ handles to light up (people and Bots in the room); any other @word stays text.
 * `[{t:'text'|'code'|'bold'|'mention', v}]`.
 */
export function inline(text, names) {
  const out = []
  // links: [words](https://...) and bare https://... only; any other scheme stays text
  // In a shared room the backend turns every [ ] into ( ) (shared_rules.clean), so
  // "(words)(https://...)" is the same link after that trip.
  const re = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(@[\w.-]+)|([[(][^\]()\n]+[\])]\(https?:\/\/[^\s()<>]+\))|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g
  const s = String(text || '')
  let last = 0
  for (const m of s.matchAll(re)) {
    const tok = m[0]
    // "@Sage.alice" is how the other owner's page writes Alice's Sage: match on "Sage"
    const known = (n) => names?.has?.(n) || names?.has?.(n.toLowerCase())
    if (m[3] && !known(tok.slice(1)) && !known(tok.slice(1).split('.')[0])) continue
    if (m.index > last) out.push({ t: 'text', v: s.slice(last, m.index) })
    if (m[1]) out.push({ t: 'code', v: tok.slice(1, -1) })
    else if (m[2]) out.push({ t: 'bold', v: tok.slice(2, -2) })
    else if (m[4]) {
      const at = tok.lastIndexOf('(http') - 1
      out.push({ t: 'link', v: tok.slice(1, at), href: tok.slice(at + 2, -1) })
    } else if (m[5]) out.push({ t: 'link', v: tok, href: tok })
    else out.push({ t: 'mention', v: tok })
    last = m.index + tok.length
  }
  if (last < s.length) out.push({ t: 'text', v: s.slice(last) })
  return out
}

/**
 * The Bots an outgoing message @s, as lead ids. A Bot of another owner has the handle
 * "Pike.bob" but shows as "Pike", so "@Pike" (any case) counts too, as does its handle.
 */
export function roomMentions(text, bots, leads) {
  const by = new Map()
  const names = (b) => [b.name, b.handle, leads?.get?.(b.lead_id)?.handle].filter(Boolean).map((n) => String(n).toLowerCase())
  for (const b of bots || []) for (const n of names(b)) by.set(n, b.lead_id)
  // another owner's Bot is "pike.bob": "@Pike" means it too, unless a Bot is called just "pike" (#9)
  for (const b of bots || []) for (const n of names(b)) if (n.includes('.') && !by.has(n.split('.')[0])) by.set(n.split('.')[0], b.lead_id)
  const out = []
  for (const m of String(text || '').matchAll(/@([\w.-]+)/g)) {
    const id = by.get(m[1].toLowerCase()) || by.get(m[1].replace(/[.]+$/, '').toLowerCase())
    if (id && !out.includes(id)) out.push(id)
  }
  return out
}

// ───────────────────────────────────────────── the room's top bar

/** "312k" / "1.6M" / "900" */
export function shortTokens(n) {
  const v = Number(n) || 0
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1).replace(/\.0$/, '')}M`
  if (v >= 1e3) return `${Math.round(v / 1e3)}k`
  return String(v)
}

/** The thin bar under the room name: `[people, bots, budget]` strings. `budget` is the
 *  room's own budget (`room.budget`); `gateway` is the total over every room, which
 *  only shows when it is the one that stopped the Bots. */
export function roomBar(room, budget, gateway) {
  const p = room?.people?.length || 0
  const b = room?.bots?.length || 0
  const parts = [`${p} ${p === 1 ? 'person' : 'people'}`, `${b} ${b === 1 ? 'Bot' : 'Bots'}`]
  if (gateway?.stopped) parts.push('Budget used up for every room')
  else if (budget?.spent) parts.push(`${shortTokens(budget.today)} tokens today · budget used up`)
  else if (budget) parts.push(`${shortTokens(budget.today)} tokens today · ${shortTokens(budget.left)} of ${shortTokens(budget.cap)} left`)
  return parts
}

/** True when this room's Bots are stopped for budget, so the owner sees "Add budget". */
export function budgetOut(budget, gateway) {
  return !!(gateway?.stopped || budget?.spent)
}
