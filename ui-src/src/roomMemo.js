// The room memo's words and the shape of each owner action (RoomMemo.jsx draws them).
// Pure: node --test runs it with no React.

/** Both parts, the suggestions, and what the viewer may do. */
export function memoModel(memo) {
  const m = memo || {}
  const dont = m.dont || []
  const decided = m.decided || []
  const pending = m.pending || []
  return {
    dont, decided, pending,
    editable: !!m.editable,
    empty: !dont.length && !decided.length && !pending.length,
    max: m.max_chars || 200,
    // the Don't part has a fixed share of each wake, so it can always be sent whole
    dontFull: (m.dont_used || 0) >= (m.dont_tokens || Infinity),
  }
}

/** Who suggested a line, in words: "Sage (Alice's Bot)", "Pike (Bob's Bot, outside)". */
export function suggestedBy(p, room) {
  const bot = (room?.bots || []).find((b) => b.lead_id === p.by)
  const name = bot?.name || p.by_name || 'A Bot'
  const owner = bot?.owner ? `${bot.owner.charAt(0).toUpperCase()}${bot.owner.slice(1)}'s Bot` : 'Bot'
  const via = p.source === 'secretary' ? "'s secretary" : ''
  return `${name}${via} (${owner}${p.outside ? ', another owner' : ''})`
}

/** The body of POST /simple/rooms/{id}/memo for one action. */
export function memoBody(action, arg = {}) {
  if (action === 'confirm' || action === 'dismiss') return { action, proposal_id: arg.proposal_id }
  if (action === 'remove') return { action, item_id: arg.item_id }
  if (action === 'add') return { action, section: arg.section === 'dont' ? 'dont' : 'decided', text: String(arg.text || '').trim() }
  throw new Error(`unknown memo action: ${action}`)
}

/** The backend's refusal reason from a failed api call (same reading as simpleModel.errorText). */
export function reasonOf(err) {
  try { const r = JSON.parse(err?.body || '').reason; if (r) return r } catch { /* not JSON */ }
  return (String(err?.body || err?.message || '').match(/"reason"\s*:\s*"([a-z_]+)"/) || [])[1] || ''
}

/** Refusals from the backend, in words a person reads. */
export function memoError(reason) {
  return {
    dont_full: "Don't is full. Remove a line first.",
    text_too_long: 'Keep it to one short line.',
    already_there: 'That line is already pinned.',
    not_your_room: 'Only the person who made this room can change the memo.',
    no_such_suggestion: 'That suggestion is gone.',
  }[reason] || ''
}
