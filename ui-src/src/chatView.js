// Pure helpers for how the room page draws messages (RemoteApp.jsx): who sits beside whom,
// day lines, the "New" line, avatars, and the composer's @ list. No DOM, no fetch.

/** Two messages from one author this close together read as one block (no second name). */
export const GROUP_MS = 5 * 60 * 1000

function dayKey(ms) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

/** "Today", "Yesterday", or "Mon, Dec 22" (with the year when it is not this year). */
export function dayLabel(ms, now = Date.now()) {
  if (!ms) return ''
  const k = dayKey(ms)
  if (k === dayKey(now)) return 'Today'
  if (k === dayKey(now - 864e5)) return 'Yesterday'
  const d = new Date(ms)
  const o = { weekday: 'short', month: 'short', day: 'numeric' }
  if (d.getFullYear() !== new Date(now).getFullYear()) o.year = 'numeric'
  return d.toLocaleDateString('en-US', o)
}

/**
 * How each shown message is drawn, oldest first:
 *   `{ m, day, unread, cont }`
 *   day     a day line goes above it (its label), or ''
 *   unread  the "New" line goes above it
 *   cont    same author as the message above, close in time, same day: no avatar or name
 * `firstUnread` is the id of the oldest message that was new when the room was opened.
 * A message with replies, or a result, never takes the next one as a continuation, so the
 * next author line stays clear of a thread link.
 */
export function layout(items, { firstUnread = null, now = Date.now(), after = null } = {}) {
  const out = []
  let prev = null
  // `after`: the time of a message shown above this list (a thread's root). The first row
  // gets a day line only when its day differs from that one (R5).
  for (const m of items || []) {
    const sameDay = prev ? dayKey(prev.ts) === dayKey(m.ts) : (after != null && dayKey(after) === dayKey(m.ts))
    const day = sameDay ? '' : dayLabel(m.ts, now)
    const unread = !!firstUnread && m.id === firstUnread
    const cont = !!prev && sameDay && !unread && prev.by === m.by && m.ts - prev.ts < GROUP_MS
      && !(prev.replies > 0) && !prev.files?.length
    out.push({ m, day, unread, cont })
    prev = m
  }
  return out
}

/** The oldest of the last `unread` messages: where the "New" line goes. */
export function firstUnreadId(items, unread) {
  const list = items || []
  if (!(unread > 0) || !list.length) return null
  return list[Math.max(0, list.length - unread)].id
}

/** One or two letters for an avatar. */
export function initials(name) {
  const w = String(name || '?').replace(/[^\p{L}\p{N} ._-]/gu, '').split(/[\s._-]+/).filter(Boolean)
  if (!w.length) return '?'
  return (w.length > 1 ? w[0][0] + w[1][0] : w[0].slice(0, 2)).toUpperCase().slice(0, 2)
}

/** A steady hue (0-359) per member id, so one person keeps one colour everywhere. */
export function hue(id) {
  let h = 0
  for (const c of String(id || '')) h = (h * 31 + c.codePointAt(0)) % 360
  return h
}

/**
 * The @ word the caret sits in, or null: `{ query, start, end }` where start is the "@".
 * An "@" counts only at the start or after a space, so an email address is not a mention.
 */
export function mentionAt(text, caret) {
  const s = String(text || '')
  const upTo = s.slice(0, caret)
  const hit = upTo.match(/(^|\s)@([\w.-]*)$/)
  if (!hit) return null
  const start = upTo.length - hit[2].length - 1
  let end = caret
  while (end < s.length && /[\w.-]/.test(s[end])) end += 1
  return { query: hit[2], start, end }
}

/** Members that fit an @ query: Bots first, then names that start with it, then the rest. */
export function mentionOptions(room, query, limit = 8) {
  const q = String(query || '').toLowerCase()
  // R9: never offer myself; an @ to me wakes nobody
  const all = (room?.members || []).filter((m) => m.name && !(m.kind === 'person' && m.mine))
  const fit = all.filter((m) => !q || m.name.toLowerCase().includes(q) || (m.owner || '').toLowerCase().startsWith(q))
  const score = (m) => (m.name.toLowerCase().startsWith(q) ? 0 : 1) * 2 + (m.kind === 'bot' ? 0 : 1)
  return fit.sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name)).slice(0, limit)
}

/** Put a member's @name in place of the @ word; returns the new text and caret. */
export function applyMention(text, at, member) {
  const s = String(text || '')
  const ins = `@${member.name} `
  const after = s.slice(at.end).replace(/^ /, '')
  return { text: s.slice(0, at.start) + ins + after, caret: at.start + ins.length }
}

const escapeRe = (s) => s.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')

/** True when someone else's message names me by @: Slack lights such rows. */
export function mentionsMe(m, room, me) {
  if (!m || !me || m.by === me) return false
  if ((m.mentions || []).includes(me)) return true
  const mine = (room?.members || []).filter((x) => x.kind === 'person' && x.id === me).map((x) => x.name)
  return mine.some((n) => new RegExp('(^|\\s)@' + escapeRe(n) + '(?![\\w.-])', 'i').test(m.text || ''))
}

/** Room titles often repeat ("ana + bob" twice): such rooms get their code beside the name. */
export function roomLabels(rooms) {
  const n = new Map()
  for (const r of rooms || []) n.set(r.title, (n.get(r.title) || 0) + 1)
  const out = {}
  for (const r of rooms || []) out[r.code] = n.get(r.title) > 1 ? r.code : ''
  return out
}

/** Drafts kept per room and thread while the page lives, so switching does not lose text. */
export function draftKey(code, thread) {
  return `${code}:${thread || ''}`
}

/** "12:04 PM" style time for a row's hover gutter and its header. */
export function timeLabel(ms) {
  if (!ms) return ''
  return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

/** The full date for a time's tooltip: "Saturday, Dec 26, 11:49 PM". */
export function fullTime(ms) {
  if (!ms) return ''
  const d = new Date(ms)
  return `${d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}, ${timeLabel(ms)}`
}

/** The row's grouping after the rules chatView.layout cannot see: a message that names me
 *  always starts its own block, so it is seen (UI-REVIEW 2.6 rule 5). */
export function startsBlock(r, lit) {
  return !r.cont || !!lit
}

/** True when an @ pill names me (it takes the warn colour). */
export function isMyAt(at, room, me) {
  const mine = (room?.members || []).find((x) => x.id === me)
  return !!mine && String(at || '').replace(/^@/, '').toLowerCase() === mine.name.toLowerCase()
}

/** The grey words beside a name in the @ list: a Bot names its owner, a person is a person. */
export function mentionNote(m) {
  if (m.kind === 'bot') return `${m.owner}'s Bot`
  return m.mine ? 'you' : 'person'
}

/** The BOT tag's tooltip: "Pike · bob's Bot" (and whose crew, when it is not mine). */
export function botLine(m) {
  return `${m.name} · ${m.owner}'s Bot${m.mine === false ? ', from their crew' : ''}`
}

/** The "jump to latest" pill's words. */
export function jumpLabel(unseen) {
  if (unseen > 0) return `${unseen} new message${unseen === 1 ? '' : 's'}`
  return 'Jump to latest'
}

/** A link to one message: this page with the room and message in the hash. */
export function messageLink(href, code, id) {
  return `${String(href || '').split('#')[0]}#room=${encodeURIComponent(code)}&msg=${encodeURIComponent(id)}`
}

/** The other way: `{ room, msg }` from a page hash made by messageLink, or null. */
export function readMessageLink(hash) {
  const q = new URLSearchParams(String(hash || '').replace(/^#/, ''))
  const room = q.get('room')
  return room ? { room, msg: q.get('msg') || null } : null
}

/**
 * What a key does in the message box. `open` = the @ list is showing with `count` rows.
 * Returns { do: 'move', pick } | { do: 'choose' } | { do: 'close' } | { do: 'send' } | null
 * (null: the key types as usual; Shift+Enter is a new line).
 */
export function composerKey(e, { open = false, pick = 0, count = 0 } = {}) {
  if (open && count > 0) {
    if (e.key === 'ArrowDown') return { do: 'move', pick: (pick + 1) % count }
    if (e.key === 'ArrowUp') return { do: 'move', pick: (pick + count - 1) % count }
    if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) return { do: 'choose' }
    if (e.key === 'Escape') return { do: 'close' }
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) return { do: 'send' }
  return null
}

/** A file's kind for its card: the extension in capitals, or FILE. */
export function fileKind(name) {
  const m = String(name || '').match(/\.([a-z0-9]{1,6})$/i)
  return m ? m[1].toUpperCase() : 'FILE'
}
