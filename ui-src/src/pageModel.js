// Paged message lists for the room page (RemoteApp.jsx): never render everything.
//
// A list (the main room, or one thread) is a run of pages, oldest first. Each page holds the
// messages one request returned plus the cursor for the page before it. Only a window of at
// most MAX_PAGES pages is in the DOM; scrolling up moves the window up (loading an older page
// when needed), scrolling down moves it back. New messages land on the newest page; while the
// window is not at the bottom they only bump a "N new" count.
//
// Messages are append only: a message is never edited or deleted. A copy with a known id only
// refreshes its counters (`replies`, `result`), it never moves.

export const PAGE = 50
export const MAX_PAGES = 3

/** An empty list: nothing loaded yet. */
export function empty() {
  return { pages: [], lo: 0, hi: -1, done: false, unseen: 0, ids: new Set() }
}

/** The first answer: the newest page. `before` is the cursor of the page before it, or null. */
export function first(items, before) {
  return addNewest(empty(), items, before)
}

function addNewest(s, items, before) {
  const ids = new Set(s.ids)
  const page = { items: [], before: before ?? null }
  for (const m of items || []) if (!ids.has(m.id)) { ids.add(m.id); page.items.push(m) }
  const pages = [...s.pages, page]
  const hi = pages.length - 1
  return { ...s, pages, ids, hi, lo: Math.max(0, hi - MAX_PAGES + 1), done: before == null }
}

/** The cursor to ask for the page before the oldest loaded one, or null when there is none. */
export function olderCursor(s) {
  return s.done || !s.pages.length ? null : s.pages[0].before
}

/** An older page came back: it goes first, the window moves onto it, the newest shown page
 *  leaves the DOM if the window is full. Duplicates (an overlap with a page we hold) drop. */
export function addOlder(s, items, before) {
  const ids = new Set(s.ids)
  const kept = (items || []).filter((m) => !ids.has(m.id) && ids.add(m.id))
  const pages = [{ items: kept, before: before ?? null }, ...s.pages]
  return { ...s, pages, ids, lo: 0, hi: Math.min(s.hi + 1, MAX_PAGES - 1), done: before == null }
}

/** Scroll up inside what is loaded. False when the window is already at the oldest page. */
export function canUp(s) { return s.lo > 0 }
export function up(s) {
  if (!canUp(s)) return s
  const lo = s.lo - 1
  return { ...s, lo, hi: Math.min(s.hi, lo + MAX_PAGES - 1) }
}

/** Scroll back down. Reaching the newest page clears the "N new" count. */
export function canDown(s) { return s.hi < s.pages.length - 1 }
export function down(s) {
  if (!canDown(s)) return s
  const hi = s.hi + 1
  return { ...s, hi, lo: Math.max(s.lo, hi - MAX_PAGES + 1), unseen: hi === s.pages.length - 1 ? 0 : s.unseen }
}

/** Jump to the newest messages (the "N new" button). */
export function bottom(s) {
  const hi = s.pages.length - 1
  return { ...s, hi, lo: Math.max(0, hi - MAX_PAGES + 1), unseen: 0 }
}

/** Live rows (a poll `since`, or my own send). New ids go on the newest page, which splits at
 *  PAGE; a known id only refreshes its counters in place. */
export function addLive(s, items) {
  if (!s.pages.length) return s
  const ids = new Set(s.ids)
  const fresh = []
  const known = new Map()
  for (const m of items || []) {
    if (ids.has(m.id)) known.set(m.id, m)
    else { ids.add(m.id); fresh.push(m) }
  }
  let pages = s.pages
  if (known.size) {
    pages = pages.map((p) => (p.items.some((m) => known.has(m.id))
      ? { ...p, items: p.items.map((m) => (known.has(m.id) ? { ...m, replies: known.get(m.id).replies, result: known.get(m.id).result } : m)) }
      : p))
  }
  if (!fresh.length) return { ...s, pages }
  const atBottom = s.hi === pages.length - 1
  pages = [...pages]
  let last = { ...pages[pages.length - 1], items: [...pages[pages.length - 1].items] }
  pages[pages.length - 1] = last
  for (const m of fresh) {
    if (last.items.length >= PAGE) { last = { items: [], before: null }; pages.push(last) }
    last.items.push(m)
  }
  const out = { ...s, pages, ids }
  if (!atBottom) return { ...out, unseen: s.unseen + fresh.length }
  return { ...out, hi: pages.length - 1, lo: Math.max(s.lo, pages.length - MAX_PAGES) }
}

/** Live replies (`[{id, root}]`) bump their root's `replies` once each, so "N replies" moves
 *  without waiting for the app to send the root again. A later copy from the app wins. */
export function countReplies(s, replies) {
  const seen = new Set(s.replied || [])
  const add = new Map()
  for (const r of replies || []) {
    if (seen.has(r.id) || !s.ids.has(r.root)) continue
    seen.add(r.id)
    add.set(r.root, (add.get(r.root) || 0) + 1)
  }
  if (!add.size) return s
  const pages = s.pages.map((p) => (p.items.some((m) => add.has(m.id))
    ? { ...p, items: p.items.map((m) => (add.has(m.id) ? { ...m, replies: (m.replies || 0) + add.get(m.id) } : m)) } : p))
  return { ...s, pages, replied: seen }
}

/** A loaded message by id (in the DOM or not), or null. */
export function find(s, id) {
  if (!s || !s.ids.has(id)) return null
  for (const p of s.pages) for (const m of p.items) if (m.id === id) return m
  return null
}

/** The messages in the DOM right now, oldest first. */
export function shown(s) {
  const out = []
  for (let i = s.lo; i <= s.hi; i += 1) out.push(...s.pages[i].items)
  return out
}
