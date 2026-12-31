// Room list words (UI-REVIEW S1, S4): what each row in the left column is called, when it
// shows its room code, and how its unread count reads. Pure, so node --test covers it.

/** The other people in the room, from the members list ("bob", "bob, carol", "bob, carol +2"),
 *  else from friend / host_alias. */
export function otherPerson(room, me) {
  const names = (room?.members || []).filter((m) => m.kind === 'person' && !m.mine && m.name).map((m) => m.name)
  if (names.length) return names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ')
  const alias = room?.host === false ? room?.host_alias : room?.friend
  return alias || ''
}

// The backend's default title is "<host> + <friend>": a pairing, not a name anyone chose.
function defaultTitle(room) {
  const t = String(room?.title || '').trim()
  if (!t) return true
  const a = room?.host_alias || ''
  const f = room?.friend || ''
  return t === `${a} + ${f}` || t === `${f} + ${a}` || /^[\w.@-]+ \+ [\w.@-]*$/.test(t)
}

/** Me in this room: the caller's `me`, else my person member, else host_alias when I host. */
function myName(room, me) {
  if (me) return me
  const p = (room?.members || []).find((m) => m.kind === 'person' && m.mine)
  return p?.name || (room?.host ? room?.host_alias || '' : room?.friend || '')
}

/** A row's name: the topic someone typed, else the other person's name (or "<me> (you)"). */
export function roomName(room, who) {
  if (!defaultTitle(room)) return room.title.trim()
  const me = myName(room, who)
  const other = otherPerson(room, me)
  if (other && other !== me) return other
  if (other === me && me) return `${me} (you)`
  return room?.title?.trim() || room?.code || ''
}

/** Every row's {name, code}: code is set only when another row has the same name. */
export function roomRows(rooms, me) {
  const names = (rooms || []).map((r) => roomName(r, me))
  const n = new Map()
  for (const x of names) n.set(x, (n.get(x) || 0) + 1)
  const out = {}
  ;(rooms || []).forEach((r, i) => { out[r.code] = { name: names[i], code: n.get(names[i]) > 1 ? r.code : '' } })
  return out
}

/** The badge text for an unread count: '' for none, "99+" past 99. */
export function unreadText(n) {
  const k = Math.max(0, Math.floor(Number(n) || 0))
  if (!k) return ''
  return k > 99 ? '99+' : String(k)
}

/** "1 reply" / "3 replies" / "No replies yet". */
export function replyText(n) {
  const k = Math.max(0, Math.floor(Number(n) || 0))
  if (!k) return 'No replies yet'
  return `${k} ${k === 1 ? 'reply' : 'replies'}`
}
