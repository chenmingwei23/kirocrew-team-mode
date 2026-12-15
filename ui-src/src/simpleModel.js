// Pure helpers for the first version's page (SimpleApp.jsx): who is a person and who
// is a Bot, what the three setup steps say, and refusals in plain words.

export const OWNER = 'owner'

/**
 * Who wrote a row, for the page: `{ kind: 'person' | 'bot' | 'app', name, owner, you }`.
 * `room` is the room from GET /simple (its people and bots), `leads` the lead index
 * from /state (for Bots that already left the room).
 */
export function speaker(by, room, leads, people) {
  if (by === OWNER) {
    const me = (room?.people || []).find((p) => p.you)
    return { kind: 'person', name: me?.name || 'You', you: true }
  }
  if (typeof by === 'string' && by.startsWith('peer:')) {
    const p = (room?.people || []).find((x) => x.id === by)
    return { kind: 'person', name: p?.name || people?.[by] || 'Guest', you: false }
  }
  if (typeof by === 'string' && by.startsWith('L-')) {
    const b = (room?.bots || []).find((x) => x.lead_id === by)
    if (b) return { kind: 'bot', name: b.name, owner: b.owner, mine: b.mine }
    // a Bot that has left the room: its owner is me, or the person its gateway belongs to
    const l = leads?.get?.(by)
    const remote = l?.kind === 'remote'
    const owner = remote ? (people?.[`peer:${l.peer}`] || '') : ((room?.people || []).find((p) => p.you)?.name || '')
    const name = remote && owner && l.handle?.endsWith(`.${owner}`) ? l.handle.slice(0, -owner.length - 1) : (l?.handle || 'Bot')
    return { kind: 'bot', name, owner, mine: !remote }
  }
  return { kind: 'app', name: 'Team Mode' }
}

/** A person's name as people write it: "alice" -> "Alice". */
export function cap(name) {
  const s = String(name || '')
  return s ? s[0].toUpperCase() + s.slice(1) : s
}

/** "Sage · Alice's Bot" */
export function botLine(b) {
  return b.owner ? `${cap(b.owner)}'s Bot` : 'Bot'
}

/** A room line that warns (an alarm, a blocked message, the budget): shown in amber. */
export function isWarnNote(text) {
  return /^Warning:|was blocked, because|^The budget is used up/.test(text || '')
}

/** A line the bar raiser wrote (it starts "Bar raiser:"). */
export function isBarRaiser(text) {
  return /^Bar raiser:/.test(text || '')
}

/** "Not woken: only said thanks · 10:02" for a Bot the secretary let sleep. */
export function notWokenLine(n, clock) {
  return `Not woken: ${n.why}${clock ? ` · ${clock}` : ''}`
}

/** The setup steps of a room this gateway hosts: which are done, which is next.
 *  A shared room has three (made, invite, Bots); a local room has two (made, Bots),
 *  since inviting a person is what makes it shared. */
export function steps(room) {
  const bots = (room?.bots || []).some((b) => b.mine)
  const done = room?.mode === 'local' ? [true, bots] : [true, (room?.invited || []).length > 0, bots]
  return { done, next: done.indexOf(false), all: done.every(Boolean) }
}

/** What the room's mode means, for the pill in its header and the room list. */
export const MODE_WORDS = {
  local: { label: 'On this computer', hint: 'Only you and your Bots. Nothing goes to Kiro Space.' },
  shared: { label: 'Shared · Kiro Space', hint: 'Other people can join. The room and its files live in a private Kiro Space document.' },
}

const WORDS = {
  need_name: 'Type your name first.',
  need_title: 'Give the room a name.',
  bad_name: 'Use letters and numbers for your name.',
  kirospace_unavailable: 'Kiro Space is not ready. Install the Kiro Space app, sign in and install its command-line tool, then try again. A room on this computer works without it.',
  room_is_local: 'This room is on this computer only. Agree to share it first.',
  bad_mode: 'Pick where the room lives.',
  no_such_room: 'This room is gone. Pick another one.',
  bad_person: 'Type their alias, like bob.',
  no_invite: 'This invite is gone. Ask for a new one.',
  already_joined: 'You are already in this room.',
  bad_bots: 'Pick one to three of your Bots.',
  already_in_team: 'This Bot is already here.',
  handle_taken: 'Two Bots have the same name. Rename one first.',
  not_a_bot: 'Open this Bot once, then try again.',
  group_size: 'A room holds up to 6 Bots.',
  not_your_room: 'Only the person who made the room can do that.',
  invite_expired: 'This invite is too old. Ask for a new one.',
  rules_too_long: 'Room rules can be up to 2000 letters.',
  bad_rules: 'Type the room rules as plain text.',
  thread_closed: 'The bar raiser paused the Bots here. Say something to go on.',
}

/** A refusal (an api error whose body is `{reason}`) as one plain sentence. */
export function errorText(err) {
  let reason = ''
  try { reason = JSON.parse(err?.body || '').reason || '' } catch { /* not JSON */ }
  if (!reason) reason = (String(err?.body || err?.message || '').match(/"reason"\s*:\s*"([a-z_]+)"/) || [])[1] || ''
  return WORDS[reason] || 'That did not work. Try again.'
}

/** What one @ in a message is doing, in two words. */
export const WORK = { open: 'Waiting', asked: 'Has a question', taken: 'Working', declined: 'Said no', closed: 'Done', unanswered: 'No answer' }
