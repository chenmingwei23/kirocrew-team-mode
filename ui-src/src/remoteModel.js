// Pure helpers for the one-screen remote room page (RemoteApp.jsx), over the answers of
// GET /rooms, GET /rooms/{code}/messages and GET /rooms/{code}/board (see the app's API notes).

/** A refusal in plain words: the server's `advice` first, else a sentence for `reason`. */
export const REASON = {
  bad_friend: 'Type your friend\'s alias, like bob.',
  self_friend: 'Type your friend\'s alias, not your own.',
  bad_code: 'A room code looks like K7Q-29M.',
  no_such_room: 'No room with that code is shared with you yet.',
  own_room: 'You made this room. It is already on your list.',
  pick_a_bot: 'Pick one of your Bots first.',
  not_signed_in: 'Sign in first: run kiro-cli login in a terminal.',
  kiro_files_missing: 'Install the kiro-files command first.',
  not_your_room: 'Only the person who made the room can do that.',
  stopped: 'All Bots are stopped. Resume them first.',
  round_cap: 'This thread hit its round limit.',
  budget_spent: 'This room\'s budget is used up. Add budget first.',
  text_too_long: 'That message is too long.',
  empty_text: 'Type something first.',
}

export function errorWords(err) {
  let body = null
  try { body = typeof err?.body === 'string' ? JSON.parse(err.body) : err?.body } catch { /* not JSON */ }
  if (body?.advice) return body.advice
  const reason = body?.reason || (String(err?.message || '').match(/"reason"\s*:\s*"([a-z_]+)"/) || [])[1] || ''
  return REASON[reason] || 'That did not work. Try again.'
}

/** Messages by id, oldest first: a newer copy (from `since`) replaces the old one. */
export function mergeMessages(old, fresh) {
  const byId = new Map((old || []).map((m) => [m.id, m]))
  for (const m of fresh || []) byId.set(m.id, m)
  return [...byId.values()].sort((a, b) => a.ts - b.ts)
}

/** The thread a message belongs to: every message is a top-level comment, and `thread`
 *  names the first message of its topic (`parent` is the older spelling). Null for a root. */
export function threadKey(m) {
  const t = m?.thread || m?.parent || null
  return t && t !== m.id ? t : null
}

/** Root messages (the chat), each with `replies` counted from the messages themselves. */
export function roots(messages) {
  const count = new Map()
  for (const m of messages || []) { const t = threadKey(m); if (t) count.set(t, (count.get(t) || 0) + 1) }
  // the app's own count wins; the local count only covers a message it has not counted yet
  return (messages || []).filter((m) => !threadKey(m)).map((m) => ({ ...m, replies: Math.max(m.replies ?? 0, count.get(m.id) || 0) }))
}
export function repliesOf(messages, rootId) {
  return (messages || []).filter((m) => threadKey(m) === rootId)
}

/** The Member a message or row names, or a stand-in for one that left. */
export function memberOf(room, id) {
  const m = (room?.members || []).find((x) => x.id === id)
  if (m) return m
  const [owner, slug] = String(id || '').split('/')
  return slug ? { id, kind: 'bot', name: slug, owner, mine: false } : { id, kind: 'person', name: owner || 'Someone', mine: false }
}

/** "Pike · zejiangg's Bot" for a Bot, the alias for a person. */
export function whoLine(m) {
  return m.kind === 'bot' ? `${m.name} · ${m.owner}'s Bot` : m.name
}

/**
 * The progress line: one chip per task, Needs you first.
 * `{ id, thread, stage: 'you'|'work'|'wait'|'done'|'open', label, text, ts }`; `thread` is the
 * root message id to open.
 */
export function chips(board, room) {
  const name = (id) => memberOf(room, id).name
  const out = (board?.needs_you || []).map((n) => ({
    id: `you-${n.id}`, thread: threadKey(n) || n.id, stage: 'you', label: 'Needs you', text: n.text, ts: n.ts,
  }))
  for (const r of board?.rows || []) {
    let stage = 'open'
    let label = `Asked ${(r.to || []).map(name).join(', ')}`
    if (r.state === 'done') { stage = 'done'; label = 'Done' }
    else if (r.state === 'working') { stage = 'work'; label = `${(r.to || []).map(name).join(', ')} working` }
    else if (r.state === 'waiting' || (r.state === 'open' && r.waiting_on)) {
      stage = 'wait'
      label = r.waiting_on === 'a person' ? 'Waiting on a person' : `Waiting on ${r.waiting_on ? name(r.waiting_on) : 'someone'}`
    }
    out.push({ id: r.id, thread: r.thread || r.id, stage, label, text: r.ask, ts: r.updated })
  }
  return out
}

/** Split text into plain parts and @names the room knows, for highlighting. */
export function mentionParts(text, room) {
  const names = new Set((room?.members || []).map((m) => m.name.toLowerCase()))
  const out = []
  let last = 0
  for (const hit of String(text || '').matchAll(/@([\w.-]+)/g)) {
    if (!names.has(hit[1].toLowerCase())) continue
    if (hit.index > last) out.push({ t: text.slice(last, hit.index) })
    out.push({ at: hit[0] })
    last = hit.index + hit[0].length
  }
  if (last < String(text || '').length) out.push({ t: text.slice(last) })
  return out
}

/** "10:02" for a time in epoch milliseconds. */
export function clock(ms) {
  if (!ms) return ''
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
