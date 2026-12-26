// Team Mode, one screen: two people's Bots in one room across two computers.
// A room is one Kiro Files document; a message is a comment, a reply is a thread.
//   left    rooms (a dot when something new came in), New room and Join room under them
//   middle  the room's name (opens its settings), who is in it, the room code to copy,
//           the messages and the box, and one progress line at the bottom
//   right   a thread, while one is open
// Routes: the app's API notes (GET /rooms, /rooms/{code}/messages, /rooms/{code}/board ...).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useAppApi } from '@kirocrew/app-sdk'
import { Btn, Input } from '@kirocrew/app-sdk/ui'
import { ArrowDown, ArrowUp, Bot, Check, ChevronDown, CircleCheck, Copy, ExternalLink, Globe, LogIn, MessageSquare, Plus, Square, User, X } from 'lucide-react'
import css from './remote.css?inline'
import { useBots } from './useBots.js'
import { chips, clock, errorWords, memberOf, mentionParts, threadKey, whoLine } from './remoteModel.js'
import { addLive, addOlder, bottom, canDown, canUp, countReplies, down, find, first, olderCursor, PAGE, shown, up } from './pageModel.js'

const BASE = '/api/apps/team-mode'
const ROOMS_MS = 3000
const ROOM_MS = 2000

function usePoll(fn, ms, deps) {
  useEffect(() => {
    let live = true
    const tick = () => { if (live && !document.hidden) fn() }
    tick()
    const id = setInterval(tick, ms)
    return () => { live = false; clearInterval(id) }
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
}

export default function RemoteApp() {
  const api = useAppApi()
  const [view, setView] = useState(null)
  const [error, setError] = useState('')
  const [current, setCurrent] = useState(null)
  const load = useCallback(async () => {
    try { setView(await api.get(`${BASE}/rooms`)); setError('') } catch (e) { setError(errorWords(e)) }
  }, [api])
  usePoll(load, ROOMS_MS, [load])
  const rooms = view?.rooms || []
  const room = rooms.find((r) => r.code === current) || null
  useEffect(() => { if (!room && rooms.length) setCurrent(rooms[0].code) }, [room, rooms])
  return (
    <div className="rr" data-testid="rr-page">
      <style>{css}</style>
      {!view ? <div className="rr-empty">{error || 'Loading…'}</div> : (
        <div className="rr-grid">
          <Rail rooms={rooms} current={current} pick={setCurrent} api={api} reload={load} slack={view?.slack} />
          {room
            ? <RoomView key={room.code} room={room} me={view.me} stopped={view.stopped} api={api} reload={load} />
            : <main className="rr-main"><div className="rr-empty" data-testid="rr-none">No rooms yet.</div></main>}
        </div>
      )}
      {view && error && <div className="rr-toast" role="alert">{error}</div>}
    </div>
  )
}

// ───────────────────────────────────────────── left: rooms, New room, Join room

function Rail({ rooms, current, pick, api, reload, slack }) {
  const [form, setForm] = useState('') // '' | 'new' | 'join'
  const done = async (r) => { setForm(''); await reload(); if (r?.code) pick(r.code) }
  return (
    <nav className="rr-rail" aria-label="Rooms">
      <div className="rr-rooms">
        {rooms.map((r) => (
          <button key={r.code} type="button" className="rr-room" aria-current={r.code === current} onClick={() => pick(r.code)} data-testid="rr-room">
            <span className="rr-room-name">{r.title}</span>
            {r.unread > 0 && r.code !== current && <span className="rr-dot" role="img" aria-label="New messages" data-testid="rr-unread" />}
          </button>
        ))}
      </div>
      <div className="rr-rail-acts">
        {form === 'new' && <RoomForm kind="new" api={api} slack={slack} onDone={done} onClose={() => setForm('')} />}
        {form === 'join' && <RoomForm kind="join" api={api} onDone={done} onClose={() => setForm('')} />}
        <Btn primary onClick={() => setForm(form === 'new' ? '' : 'new')} aria-expanded={form === 'new'} data-testid="rr-new"><Plus size={14} />New room</Btn>
        <Btn onClick={() => setForm(form === 'join' ? '' : 'join')} aria-expanded={form === 'join'} data-testid="rr-join"><LogIn size={14} />Join room</Btn>
      </div>
    </nav>
  )
}

function RoomForm({ kind, api, slack, onDone, onClose }) {
  const { bots } = useBots(api)
  const [text, setText] = useState('')
  const [via, setVia] = useState('kiro-files')
  const [bot, setBot] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const usable = (bots || []).filter((b) => b.slot_key)
  useEffect(() => { if (!bot && usable.length) setBot(usable[0].slug) }, [bot, usable])
  const isNew = kind === 'new'
  const go = async (e) => {
    e.preventDefault()
    setBusy(true); setErr('')
    try {
      const r = isNew
        ? await api.post(`${BASE}/rooms`, { friend: text.trim(), bot, transport: via })
        : await api.post(`${BASE}/rooms/join`, { code: text.trim(), bot })
      onDone(r)
    } catch (ex) { setErr(errorWords(ex)) } finally { setBusy(false) }
  }
  return (
    <form className="rr-form" onSubmit={go} data-testid={`rr-form-${kind}`}>
      <div className="rr-row"><b>{isNew ? 'New room' : 'Join room'}</b><span className="rr-spacer" />
        <button type="button" className="rr-x" aria-label="Close" onClick={onClose}><X size={14} /></button></div>
      <Input value={text} onChange={(e) => setText(e.target.value)} autoFocus
        placeholder={isNew ? "Friend's alias" : 'Room code'} aria-label={isNew ? "Friend's alias" : 'Room code'} data-testid="rr-form-text" />
      {bots && !usable.length
        ? <div className="rr-err">You have no Bots yet.</div>
        : <select className="rr-select" value={bot} onChange={(e) => setBot(e.target.value)} aria-label="Your Bot" data-testid="rr-form-bot">
          {usable.map((b) => <option key={b.slug} value={b.slug}>{b.name}</option>)}
        </select>}
      {isNew && <select className="rr-select" value={via} onChange={(e) => setVia(e.target.value)} aria-label="Where the room lives" data-testid="rr-form-via">
        <option value="kiro-files">Kiro Files</option>
        <option value="slack" disabled={!slack?.ready}>{slack?.ready ? 'Slack' : 'Slack (set a Slack token first, see HOWTO)'}</option>
      </select>}
      {err && <div className="rr-err" role="alert" data-testid="rr-form-err">{err}</div>}
      <Btn primary type="submit" disabled={busy || !text.trim() || !bot} data-testid="rr-form-go">{isNew ? 'New room' : 'Join room'}</Btn>
    </form>
  )
}

// ───────────────────────────────────────────── middle: one room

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

function useRoom(api, code, thread, me) {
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

function RoomView({ room, me, stopped, api, reload }) {
  const [thread, setThread] = useState(null)
  const { main, side, board, load, add } = useRoom(api, room.code, thread, me)
  // an open room is a read room: tell the app whenever its count is above 0
  useEffect(() => {
    if (room.unread > 0) api.post(`${BASE}/rooms/${encodeURIComponent(room.code)}/read`, {}).catch(() => {})
  }, [api, room.code, room.unread])
  const [menu, setMenu] = useState(false)
  const [copied, setCopied] = useState(false)
  const readOnly = room.state === 'removed'
  const copy = () => navigator.clipboard?.writeText(room.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }).catch(() => {})
  // chips already name the thread (a Needs you line points at its topic's first message)
  const openThread = setThread
  // append only: a message is never edited or deleted; a change is a new message
  const send = async (text, root) => {
    add(await api.post(`${BASE}/rooms/${encodeURIComponent(room.code)}/messages`, root ? { text, thread: root } : { text }), text)
    load()
  }
  return (
    <>
      <main className="rr-main">
        <header className="rr-head">
          <button type="button" className="rr-title" aria-expanded={menu} aria-haspopup="dialog" onClick={() => setMenu(!menu)} data-testid="rr-title">
            {room.title}<ChevronDown size={14} /></button>
          <Heads room={room} />
          <span className="rr-spacer" />
          <button type="button" className="rr-code" onClick={copy} title="Copy the room code" data-testid="rr-code">
            Room code <b>{room.code}</b>{copied ? <Check size={13} /> : <Copy size={13} />}</button>
        </header>
        {menu && <Settings room={room} stopped={stopped} api={api} reload={reload} onClose={() => setMenu(false)} />}
        {(stopped || room.stopped_by) && <div className="rr-banner" data-testid="rr-stopped">
          {room.stopped_by ? `${room.stopped_by} stopped all Bots.` : 'All Bots are stopped.'}</div>}
        {room.state === 'waiting_share' && <ShareStep room={room} />}
        {room.state === 'waiting_friend' && <div className="rr-banner is-quiet" data-testid="rr-waiting">Waiting for {room.friend} to join.</div>}
        <Paged paged={main} testid="rr-messages" empty="No messages yet."
          row={(m) => <Message key={m.id} m={m} room={room} onThread={setThread} active={m.id === thread} />} />
        <Composer disabled={readOnly} onSend={(t) => send(t)} placeholder="Message. Type @ to call a Bot." />
        <Progress board={board} room={room} onOpen={openThread} />
      </main>
      {thread && <Thread key={thread} rootId={thread} root={find(main.list, thread) || find(side.list, thread)} paged={side} room={room}
        disabled={readOnly} onSend={(t) => send(t, thread)} onClose={() => setThread(null)} />}
    </>
  )
}

function Avatar({ m }) {
  return (
    <span className="rr-av-wrap" title={whoLine(m)}>
      <span className={`rr-av ${m.kind === 'bot' ? 'is-bot' : 'is-person'}`}>{m.kind === 'bot' ? <Bot size={14} /> : <User size={14} />}</span>
      {m.kind === 'bot' && m.mine === false && <span className="rr-theirs" role="img" aria-label={`From ${m.owner}'s crew`} data-testid="rr-theirs"><Globe size={9} /></span>}
    </span>
  )
}

function Heads({ room }) {
  return <span className="rr-heads" data-testid="rr-heads">{(room.members || []).map((m) => <Avatar key={m.id} m={m} />)}</span>
}

// The host's one step after New room: share the document in Kiro Files. Kiro Files asks a
// person to confirm a share, so the page links there and never shares by itself.
function ShareStep({ room }) {
  return (
    <div className="rr-banner is-warn" data-testid="rr-share">
      <span>Share this room with <b>{room.friend}</b> in {room.transport === 'slack' ? 'Slack' : 'Kiro Files'}, then send them the room code.</span>
      {room.doc_url && <a className="rr-link" href={room.doc_url} target="_blank" rel="noreferrer">Open in {room.transport === 'slack' ? 'Slack' : 'Kiro Files'} <ExternalLink size={12} /></a>}
      {room.share_command && <code className="rr-cmd">{room.share_command}</code>}
    </div>
  )
}

function Text({ text, room }) {
  return <div className="rr-text">{mentionParts(text, room).map((p, i) => (p.at ? <b key={i} className="rr-at">{p.at}</b> : <span key={i}>{p.t}</span>))}</div>
}

function Message({ m, room, onThread, active }) {
  const who = memberOf(room, m.by)
  return (
    <div className={`rr-msg ${active ? 'is-active' : ''}`} data-testid="rr-msg">
      <Avatar m={who} />
      <div className="rr-msg-body">
        <div className="rr-msg-head"><b>{who.name}</b>{who.kind === 'bot' && <span className="rr-tag">Bot</span>}
          {who.kind === 'bot' && <span className="rr-muted">{who.owner}</span>}<span className="rr-muted">{clock(m.ts)}</span>
          {onThread && !(m.replies > 0) && <button type="button" className="rr-replies is-quiet" onClick={() => onThread(m.id)}><MessageSquare size={12} />Reply</button>}
        </div>
        <Text text={m.text} room={room} />
        {m.files?.map((f) => <a key={f.url} className="rr-file" href={f.url} target="_blank" rel="noreferrer">{f.name}<ExternalLink size={11} /></a>)}
        {onThread && m.replies > 0 && <button type="button" className="rr-replies" onClick={() => onThread(m.id)} data-testid="rr-replies">
          <MessageSquare size={12} />{m.replies} {m.replies === 1 ? 'reply' : 'replies'}</button>}
      </div>
    </div>
  )
}

// A scrolled list that renders only its window of pages (pageModel.js). Near the top it moves
// the window up, loading an older page when none is held; near the bottom it moves it down.
// The message at the top of the view stays put while pages come and go above or below it.
const EDGE = 400
function Paged({ paged, row, testid, empty: none, hide }) {
  const { list, setList, older } = paged
  const ref = useRef(null)
  const anchor = useRef(null) // {id, top}: the first visible row and its offset in the view
  const stick = useRef(true) // at the very bottom: follow new rows
  const moving = useRef(false)
  const items = useMemo(() => (list ? shown(list).filter((m) => m.id !== hide) : []), [list, hide])
  const save = () => {
    const el = ref.current
    if (!el) return
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 4 && !canDown(list)
    for (const c of el.children) {
      if (c.offsetTop + c.offsetHeight > el.scrollTop) { anchor.current = { id: c.dataset.id, top: c.offsetTop - el.scrollTop }; break }
    }
  }
  useLayoutEffect(() => {
    const el = ref.current
    moving.current = false
    if (!el || !list) return
    if (stick.current) { el.scrollTop = el.scrollHeight; return }
    const a = anchor.current && el.querySelector(`[data-id="${CSS.escape(anchor.current.id)}"]`)
    if (a) el.scrollTop = a.offsetTop - anchor.current.top
  }, [items])
  const onScroll = () => {
    const el = ref.current
    if (!el || !list || moving.current) { save(); return }
    save()
    if (el.scrollTop < EDGE) {
      if (canUp(list)) { moving.current = true; setList(up) } else if (olderCursor(list)) older()
    } else if (el.scrollHeight - el.scrollTop - el.clientHeight < EDGE && canDown(list)) {
      moving.current = true; setList(down)
    }
  }
  const jump = () => { stick.current = true; setList(bottom) }
  return (
    <div className="rr-scroll-wrap">
      <div className="rr-scroll" ref={ref} onScroll={onScroll} data-testid={testid} data-pages={list ? list.hi - list.lo + 1 : 0}>
        {list && olderCursor(list) && list.lo === 0 && <div className="rr-more" data-id="__more">Loading earlier messages…</div>}
        {list && !items.length && <div className="rr-empty" data-id="__none">{none}</div>}
        {items.map((m) => <div key={m.id} data-id={m.id}>{row(m)}</div>)}
      </div>
      {list && (list.unseen > 0 || canDown(list)) && <button type="button" className="rr-jump" onClick={jump} data-testid="rr-jump">
        <ArrowDown size={14} />{list.unseen > 0 ? `${list.unseen} new` : 'Latest'}</button>}
    </div>
  )
}

function Composer({ disabled, onSend, placeholder }) {
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  const go = async () => {
    const t = text.trim()
    if (!t || disabled) return
    setText(''); setErr('')
    try { await onSend(t) } catch (e) { setText((x) => x || t); setErr(errorWords(e)) }
  }
  return (
    <div className="rr-composer">
      {err && <div className="rr-err" role="alert" data-testid="rr-send-err">Not sent: {err}</div>}
      <div className="rr-box">
        <textarea rows={1} value={text} disabled={disabled} placeholder={placeholder} aria-label="Message" data-testid="rr-input"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); go() } }} />
        <button type="button" className="rr-send" aria-label="Send" disabled={disabled || !text.trim()} onClick={go}><ArrowUp size={16} /></button>
      </div>
    </div>
  )
}

// One line, one chip per task: Needs you first. A chip opens its thread.
function Progress({ board, room, onOpen }) {
  const list = useMemo(() => chips(board, room), [board, room])
  if (!list.length) return null
  return (
    <div className="rr-progress" aria-label="Progress" data-testid="rr-progress">
      {list.map((c) => (
        <button key={c.id} type="button" className={`rr-chip is-${c.stage}`} title={`${c.text} · ${clock(c.ts)}`}
          onClick={() => onOpen(c.thread)} data-testid="rr-chip" data-stage={c.stage}>
          {c.stage === 'done' && <CircleCheck size={14} aria-hidden="true" />}<b>{c.label}</b><span className="rr-chip-text">{c.text}</span>
        </button>
      ))}
    </div>
  )
}

// ───────────────────────────────────────────── right: a thread

// The thread's first message stays on top; its replies are a paged list like the room's.
function Thread({ rootId, root, paged, room, disabled, onSend, onClose }) {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  const n = root?.replies ?? 0
  return (
    <aside className="rr-thread" aria-label="Thread" data-testid="rr-thread">
      <div className="rr-row rr-thread-head"><b>Thread</b><span className="rr-spacer" />
        <button type="button" className="rr-x" aria-label="Close thread" onClick={onClose}><X size={14} /></button></div>
      {root && <div className="rr-thread-root"><Message m={root} room={room} /></div>}
      <div className="rr-sep">{n} {n === 1 ? 'reply' : 'replies'}</div>
      <Paged paged={paged} testid="rr-thread-list" empty="No replies yet." hide={rootId}
        row={(m) => <Message m={m} room={room} />} />
      <Composer disabled={disabled} onSend={onSend} placeholder="Reply" />
    </aside>
  )
}

// ───────────────────────────────────────────── settings (from the room's name)

const tokens = (n) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : `${Math.round((n || 0) / 1000)}k`)

function Settings({ room, stopped, api, reload, onClose }) {
  const r = room.rules || { text: '', editable: false, max: 2000 }
  const b = room.budget || { used: 0, cap: 0 }
  const [rules, setRules] = useState(r.text)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const box = useRef(null)
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose() }
    const out = (e) => { if (box.current && !box.current.contains(e.target) && !e.target.closest?.('[data-testid="rr-title"]')) onClose() }
    window.addEventListener('keydown', k)
    window.addEventListener('mousedown', out)
    return () => { window.removeEventListener('keydown', k); window.removeEventListener('mousedown', out) }
  }, [onClose])
  const run = async (fn) => {
    setBusy(true); setErr('')
    try { await fn(); await reload() } catch (e) { setErr(errorWords(e)) } finally { setBusy(false) }
  }
  const settings = (body) => run(() => api.put(`${BASE}/rooms/${encodeURIComponent(room.code)}/settings`, body))
  return (
    <div className="rr-menu" role="dialog" aria-label="Room settings" ref={box} data-testid="rr-menu">
      <label className="rr-label" htmlFor="rr-rules">Room rules</label>
      <textarea id="rr-rules" className="rr-rules" rows={5} value={rules} maxLength={r.max} disabled={!r.editable}
        onChange={(e) => setRules(e.target.value)} data-testid="rr-rules" />
      {r.editable && <div className="rr-row"><span className="rr-muted">{rules.length}/{r.max}</span><span className="rr-spacer" />
        <Btn disabled={busy || rules === r.text} onClick={() => settings({ rules })} data-testid="rr-rules-save">Save</Btn></div>}
      <label className="rr-row rr-off" data-testid="rr-wake">
        <input type="checkbox" checked={!!room.wake_filter?.on} disabled={!room.wake_filter?.ready} readOnly />
        Check before waking a Bot{!room.wake_filter?.ready && <span className="rr-soon">Coming soon</span>}
      </label>
      <div className="rr-row" data-testid="rr-rounds">
        <span>Rounds per thread</span><span className="rr-spacer" />
        <span className="rr-muted">{room.rounds?.cap ?? '—'}</span>
      </div>
      <div className="rr-row" data-testid="rr-budget">
        <span>Budget {tokens(b.used)} / {tokens(b.cap)} tokens</span><span className="rr-spacer" />
        <Btn disabled={busy} onClick={() => settings({ add_budget: true })} data-testid="rr-add-budget"><Plus size={12} />Add budget</Btn>
      </div>
      {err && <div className="rr-err" role="alert">{err}</div>}
      <div className="rr-row">
        {stopped
          ? <Btn disabled={busy} onClick={() => run(() => api.post(`${BASE}/resume`, {}))} data-testid="rr-resume">Resume all Bots</Btn>
          : <Btn danger disabled={busy} onClick={() => run(() => api.post(`${BASE}/stop`, {}))} data-testid="rr-stop"><Square size={12} />Stop all Bots</Btn>}
        <span className="rr-spacer" />
        {!room.host && room.state !== 'removed' && <Btn disabled={busy}
          onClick={() => run(() => api.post(`${BASE}/rooms/${encodeURIComponent(room.code)}/leave`, {}))} data-testid="rr-leave">Leave room</Btn>}
      </div>
    </div>
  )
}
