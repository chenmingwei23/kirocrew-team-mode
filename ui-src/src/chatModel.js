// Pure helpers for the chat basics in SimpleApp.jsx: a message shows the moment it is
// sent (with a client_id the backend dedupes on), the "New messages" line, the scroll
// lock, and the @ pop-up that lists people as well as Bots.

// ───────────────────────────────────────────── sending

/** A fresh client_id: 1-64 of letters, digits and . _ : - (teamapp/send.py CLIENT_ID_RE). */
export function newClientId(rand = Math.random, now = Date.now) {
  return `c-${now().toString(36)}-${Math.floor(rand() * 2 ** 32).toString(36)}`
}

/**
 * The id for this send. A retry of the same words keeps the id of the send that failed,
 * so if the first one did reach the server (only its answer was lost), the backend
 * answers "duplicate" and the room still holds one message.
 */
export function draftId(failed, text, make = newClientId) {
  return failed && failed.text === text ? failed.client_id : make()
}

/** True when a message carries the sender's own client_id. An older host wrote a guest's
 *  words under its own per-envelope key (`x-` + hash) or none, which is not the id the
 *  page made. */
export function ownId(m) {
  return typeof m?.client_id === 'string' && m.client_id !== '' && !m.client_id.startsWith('x-')
}

/**
 * Pending sends still to show: those the room has not echoed back yet. Matched by
 * client_id: a room another owner hosts now writes my words with my client_id too.
 * Only a message of mine without its own id (written before that) falls back to the
 * same words after the send started.
 */
export function visiblePending(pending, messages, me = 'owner') {
  const rows = messages || []
  const ids = new Set(rows.filter(ownId).map((m) => m.client_id))
  return (pending || []).filter((p) => !ids.has(p.client_id)
    && !rows.some((m) => m.by === me && !ownId(m) && m.seq > (p.afterSeq || 0) && m.text === p.text))
}

/** Take a failed send out of the list. */
export function rollback(pending, clientId) {
  return (pending || []).filter((p) => p.client_id !== clientId)
}

/** Why a send failed, in plain words (an AppApiError with a JSON `{reason}` body, a
 *  timeout, or no network). */
export function sendError(err, explain) {
  if (err?.name === 'AbortError' || err?.timeout) return 'It took too long. Check your connection, then press Enter to try again.'
  let reason = ''
  try { reason = JSON.parse(err?.body || '').reason || '' } catch { /* not JSON */ }
  if (!reason && !err?.status) return 'Could not reach Team Mode. Check your connection, then press Enter to try again.'
  return (explain ? explain(err) : '') || 'It was not sent. Try again.'
}

// ───────────────────────────────────────────── new messages line

/**
 * Where the "New messages" line goes: before the first message after `lastSeen` (a seq)
 * that someone else wrote. Returns that message's seq, or null.
 */
export function dividerSeq(messages, lastSeen, isMine) {
  if (lastSeen == null) return null
  const first = (messages || []).find((m) => m.seq > lastSeen && !isMine(m))
  return first ? first.seq : null
}

// ───────────────────────────────────────────── scroll lock

/** At the bottom, give or take `slack` pixels. */
export function atBottom(el, slack = 80) {
  return !!el && el.scrollHeight - el.scrollTop - el.clientHeight <= slack
}

/**
 * What new rows do to the view. At the bottom (or for my own send): follow them.
 * Scrolled up: stay put and count them, for the "↓ N new messages" button.
 * `{ follow, unseen }`.
 */
export function onNewRows(unseen, added, { bottom, mine }) {
  if (added <= 0) return { follow: false, unseen }
  if (bottom || mine) return { follow: true, unseen: 0 }
  return { follow: false, unseen: unseen + added }
}

// ───────────────────────────────────────────── @ pop-up

/**
 * What the @ pop-up offers for the word being typed: the room's Bots, then its people
 * (not me), filtered by what follows the @. `[{key, kind, label, sub, insert}]`.
 * A person's @ only highlights the name; a Bot's @ also gives it the work.
 */
export function mentionOptions(room, leads, query, botLine = () => '') {
  const q = String(query || '').toLowerCase()
  const bots = (room?.bots || []).map((b) => {
    const handle = leads?.get?.(b.lead_id)?.handle || b.name
    return { key: b.lead_id, kind: 'bot', label: b.name, sub: botLine(b), insert: handle }
  })
  const people = (room?.people || []).filter((p) => !p.you && p.name).map((p) => ({
    key: p.id, kind: 'person', label: p.name[0].toUpperCase() + p.name.slice(1), sub: 'Person', insert: p.name,
  }))
  return [...bots, ...people].filter((o) => !q || o.label.toLowerCase().startsWith(q) || o.insert.toLowerCase().startsWith(q))
}

/** The @word being typed at the end of the box, or null. */
export function mentionQuery(text) {
  const m = String(text || '').match(/(?:^|\s)@([\w.-]*)$/)
  return m ? m[1] : null
}

/** Up/Down move the highlight, wrapping. */
export function moveIndex(i, n, key) {
  if (!n) return 0
  if (key === 'ArrowDown') return (i + 1) % n
  if (key === 'ArrowUp') return (i - 1 + n) % n
  return i
}
