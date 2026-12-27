// The room page's wire: paged lists and their polls. No drawing here, and the UI polish
// never changes it (append only, `thread` field, paging as in the app's API notes).
import { useCallback, useRef, useState, useEffect } from 'react'
import { threadKey } from '../remoteModel.js'
import { addLive, addOlder, countReplies, first, olderCursor, PAGE } from '../pageModel.js'
import { BASE, usePoll } from './shared.jsx'

const ROOM_MS = 2000

// One page of a list from the app (API notes, "Paging"). The only place that knows the wire:
//   GET /rooms/{code}/messages            the main room
//   GET /rooms/{code}/threads/{thread}    one thread (its first message, then the rest)
//   ?limit=N  &before=<seq> (scroll up)  |  &after=<seq> (poll)
// Answer `{messages, older, newer, more_newer}`; `older` null = nothing older.
function listPath(code, thread) {
  const room = `${BASE}/rooms/${encodeURIComponent(code)}`
  return thread ? `${room}/threads/${encodeURIComponent(thread)}` : `${room}/messages`
}
async function fetchPage(api, code, { thread, before, after } = {}) {
  const q = new URLSearchParams({ limit: String(PAGE) })
  if (before != null) q.set('before', String(before))
  if (after != null) q.set('after', String(after))
  const r = await api.get(`${listPath(code, thread)}?${q}`)
  return { items: r.messages || [], before: r.older ?? null, newer: r.newer ?? null, more: !!r.more_newer }
}

// Poll one list from where it left off; `more_newer` asks again at once (a few times at most).
async function fetchNewer(api, code, thread, after) {
  const items = []
  let at = after
  for (let i = 0; i < 4; i += 1) {
    const p = await fetchPage(api, code, { thread, after: at })
    items.push(...p.items)
    at = p.newer ?? at
    if (!p.more) break
  }
  return { items, newer: at }
}

// A paged list (main room or one thread): the first page on mount, older pages on demand.
// Its own poll asks only for what came after the newest seq it holds.
function usePaged(api, code, thread) {
  const [list, setList] = useState(null)
  const loading = useRef(false)
  const newer = useRef(null) // the `after` for the next poll
  useEffect(() => {
    let live = true
    setList(null)
    newer.current = null
    if (thread === undefined) return undefined // no thread open
    fetchPage(api, code, { thread }).then((p) => {
      if (!live) return
      newer.current = p.newer
      setList(first(p.items, p.before))
    }).catch(() => { if (live) setList(first([], null)) })
    return () => { live = false }
  }, [api, code, thread])
  // new rows since the last poll, added to the list; returns them for the other list's counts
  const poll = useCallback(async () => {
    if (thread === undefined || newer.current == null) return []
    const at = newer.current
    const r = await fetchNewer(api, code, thread, at)
    if (newer.current !== at) return [] // the list was reloaded meanwhile
    newer.current = r.newer
    if (r.items.length) setList((s) => (s ? addLive(s, r.items) : s))
    return r.items
  }, [api, code, thread])
  // the newest page again: its rows' counters (replies, result) catch up; new rows land too
  const refresh = useCallback(async () => {
    if (thread === undefined) return
    const p = await fetchPage(api, code, { thread })
    setList((s) => (s ? addLive(s, p.items) : s))
  }, [api, code, thread])
  const older = useCallback(async () => {
    const before = list && olderCursor(list)
    if (!before || loading.current) return
    loading.current = true
    try {
      const p = await fetchPage(api, code, { thread, before })
      setList((s) => (s && olderCursor(s) === before ? addOlder(s, p.items, p.before) : s))
    } catch { /* scrolling up again retries */ } finally { loading.current = false }
  }, [api, code, thread, list])
  return { list, setList, older, poll, refresh }
}

// Every this many polls the main list re-reads its newest page, so "N replies" on roots
// whose thread is closed catches up (a root is never sent again by `after`).
const REFRESH_EVERY = 5

/** The open room: its main list, the open thread's list, the board, and `add` for my own send. */
export function useRoom(api, code, thread, me) {
  const main = usePaged(api, code, null)
  const side = usePaged(api, code, thread || undefined)
  const [board, setBoard] = useState(null)
  const tick = useRef(0)
  const load = useCallback(async () => {
    try {
      const b = api.get(`${BASE}/rooms/${encodeURIComponent(code)}/board`)
      tick.current += 1
      await (tick.current % REFRESH_EVERY === 0 ? main.refresh() : main.poll())
      const got = await side.poll()
      // a reply seen in the open thread moves its root's count in the main list at once
      const replies = got.filter(threadKey).map((m) => ({ id: m.id, root: threadKey(m) }))
      if (replies.length) main.setList((s) => (s ? countReplies(s, replies) : s))
      setBoard(await b)
    } catch { /* the next tick tries again */ }
  }, [api, code, main.poll, main.refresh, side.poll]) // eslint-disable-line react-hooks/exhaustive-deps
  usePoll(load, ROOM_MS, [load])
  // the POST answers {id, thread}: show my message at once from what I typed; the poll brings
  // the app's own copy with the same id, which only refreshes counters (append only)
  const add = useCallback((r, text) => {
    if (!r?.id) return
    const t = r.thread && r.thread !== r.id ? r.thread : null
    const m = { id: r.id, thread: t, by: me, ts: Date.now(), text, mentions: [], replies: 0 }
    if (t) {
      side.setList((s) => (s && thread === t ? addLive(s, [m]) : s))
      main.setList((s) => (s ? countReplies(s, [{ id: m.id, root: t }]) : s))
    } else main.setList((s) => (s ? addLive(s, [m]) : s))
  }, [me, thread]) // eslint-disable-line react-hooks/exhaustive-deps
  return { main, side, board, load, add }
}
