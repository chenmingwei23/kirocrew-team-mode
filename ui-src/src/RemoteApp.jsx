// Team Mode, one screen: two people's Bots in one room across two computers.
// A room is one Kiro Files document (or one Slack channel); a message is a comment, a reply
// names its thread.
//   left    rooms (a count when something new came in), New room and Join room above them
//   middle  the room's name (opens its settings), who is in it, the room code to copy,
//           the messages and the box, and one progress line at the bottom
//   right   a thread, while one is open
// Narrow screens: the room list is a drawer, the thread covers the room.
// Routes: the app's API notes (GET /rooms, /rooms/{code}/messages, /rooms/{code}/board ...).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useAppApi } from '@kirocrew/app-sdk'
import { Btn, Input } from '@kirocrew/app-sdk/ui'
import {
  ArrowDown, AtSign, Bot, Check, ChevronDown, CircleCheck, Copy, ExternalLink, FileText, Globe, Hash, LogIn,
  MessageSquare, PanelLeft, Plus, SendHorizontal, Settings as Gear, Square, X,
} from 'lucide-react'
import css from './remote.css?inline'
import { useBots } from './useBots.js'
import { chips, errorWords, memberOf, mentionParts, threadKey, whoLine } from './remoteModel.js'
import {
  applyMention, draftKey, fileKind, firstUnreadId, hue, initials, layout, mentionAt, mentionOptions, mentionsMe,
  roomLabels, timeLabel,
} from './chatView.js'
import { addLive, addOlder, bottom, canDown, canUp, countReplies, down, find, first, olderCursor, PAGE, shown, up } from './pageModel.js'

const BASE = '/api/apps/team-mode'
const ROOMS_MS = 3000
const ROOM_MS = 2000
const NARROW = '(max-width: 860px)'

function usePoll(fn, ms, deps) {
  useEffect(() => {
    let live = true
    const tick = () => { if (live && !document.hidden) fn() }
    tick()
    const id = setInterval(tick, ms)
    return () => { live = false; clearInterval(id) }
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
}

function useMedia(q) {
  const get = () => typeof window !== 'undefined' && !!window.matchMedia?.(q).matches
  const [on, setOn] = useState(get)
  useEffect(() => {
    const mq = window.matchMedia?.(q)
    if (!mq) return undefined
    const f = () => setOn(mq.matches)
    mq.addEventListener('change', f)
    return () => mq.removeEventListener('change', f)
  }, [q])
  return on
}

export default function RemoteApp() {
  const api = useAppApi()
  const [view, setView] = useState(null)
  const [error, setError] = useState('')
  const [current, setCurrent] = useState(null)
  const [drawer, setDrawer] = useState(false)
  const narrow = useMedia(NARROW)
  const load = useCallback(async () => {
    try { setView(await api.get(`${BASE}/rooms`)); setError('') } catch (e) { setError(errorWords(e)) }
  }, [api])
  usePoll(load, ROOMS_MS, [load])
  const rooms = view?.rooms || []
  const room = rooms.find((r) => r.code === current) || null
  useEffect(() => { if (!room && rooms.length) setCurrent(rooms[0].code) }, [room, rooms])
  const pick = useCallback((code) => { setCurrent(code); setDrawer(false) }, [])
  // Alt+Up / Alt+Down walk the room list, the way Slack moves between channels
  useEffect(() => {
    const k = (e) => {
      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || !rooms.length) return
      e.preventDefault()
      const i = Math.max(0, rooms.findIndex((r) => r.code === current))
      const j = (i + (e.key === 'ArrowDown' ? 1 : rooms.length - 1)) % rooms.length
      pick(rooms[j].code)
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [rooms, current, pick])
  return (
    <div className={`rr ${narrow ? 'is-narrow' : ''}`} data-testid="rr-page">
      <style>{css}</style>
      {!view ? (error ? <ErrorState text={error} retry={load} /> : <LoadingPage />) : (
        <div className="rr-grid">
          {(!narrow || drawer) && <Rail rooms={rooms} current={current} pick={pick} api={api} reload={load} slack={view?.slack}
            onClose={narrow ? () => setDrawer(false) : null} />}
          {narrow && drawer && <button type="button" className="rr-scrim" aria-label="Close the room list" onClick={() => setDrawer(false)} />}
          {room
            ? <RoomView key={room.code} room={room} me={view.me} stopped={view.stopped} api={api} reload={load}
              narrow={narrow} openRail={() => setDrawer(true)} />
            : <main className="rr-main"><NoRooms narrow={narrow} openRail={() => setDrawer(true)} /></main>}
        </div>
      )}
      {view && error && <div className="rr-toast" role="alert"><span className="rr-toast-dot" />{error}
        <button type="button" className="rr-toast-btn" onClick={load}>Try again</button></div>}
    </div>
  )
}

function LoadingPage() {
  return (
    <div className="rr-grid" aria-busy="true" aria-label="Loading rooms">
      <nav className="rr-rail"><div className="rr-rail-head"><span className="rr-skel" style={{ width: 90 }} /></div>
        <div className="rr-rooms">{[70, 55, 80, 60].map((w, i) => <span key={i} className="rr-skel rr-skel-room" style={{ width: `${w}%` }} />)}</div></nav>
      <main className="rr-main"><div className="rr-head"><span className="rr-skel" style={{ width: 160 }} /></div><SkeletonRows /></main>
    </div>
  )
}

function SkeletonRows() {
  return (
    <div className="rr-skel-list" aria-hidden="true">
      {[[68, 40], [52, 85], [74, 60]].map(([a, b], i) => (
        <div key={i} className="rr-skel-row"><span className="rr-skel rr-skel-av" />
          <div className="rr-skel-lines"><span className="rr-skel" style={{ width: `${a / 3}%` }} /><span className="rr-skel" style={{ width: `${b}%` }} /></div></div>
      ))}
    </div>
  )
}

function ErrorState({ text, retry }) {
  return (
    <div className="rr-state" role="alert">
      <div className="rr-state-icon is-danger"><X size={20} /></div>
      <b>Could not load your rooms</b>
      <span className="rr-muted">{text}</span>
      <Btn onClick={retry}>Try again</Btn>
    </div>
  )
}

function NoRooms({ narrow, openRail }) {
  return (
    <>
      {narrow && <header className="rr-head"><button type="button" className="rr-icon" aria-label="Rooms" onClick={openRail}><PanelLeft size={16} /></button></header>}
      <div className="rr-state" data-testid="rr-none">
        <div className="rr-state-icon"><Hash size={22} /></div>
        <b>No rooms yet.</b>
        <span className="rr-muted">Start a room with a friend, or join one with the code they sent you.</span>
      </div>
    </>
  )
}

// ───────────────────────────────────────────── left: rooms, New room, Join room

function Rail({ rooms, current, pick, api, reload, slack, onClose }) {
  const [form, setForm] = useState('') // '' | 'new' | 'join'
  const done = async (r) => { setForm(''); await reload(); if (r?.code) pick(r.code) }
  const labels = useMemo(() => roomLabels(rooms), [rooms])
  return (
    <nav className={`rr-rail ${onClose ? 'is-drawer' : ''}`} aria-label="Rooms">
      <div className="rr-rail-head">
        <b>Team Mode</b><span className="rr-spacer" />
        <button type="button" className="rr-icon" title="New room" aria-label="New room" aria-expanded={form === 'new'}
          onClick={() => setForm(form === 'new' ? '' : 'new')} data-testid="rr-new"><Plus size={16} /></button>
        <button type="button" className="rr-icon" title="Join room" aria-label="Join room" aria-expanded={form === 'join'}
          onClick={() => setForm(form === 'join' ? '' : 'join')} data-testid="rr-join"><LogIn size={15} /></button>
        {onClose && <button type="button" className="rr-icon" aria-label="Close the room list" onClick={onClose}><X size={15} /></button>}
      </div>
      {form && <div className="rr-rail-form">
        <RoomForm key={form} kind={form} api={api} slack={slack} onDone={done} onClose={() => setForm('')} />
      </div>}
      <div className="rr-section">Rooms<span className="rr-section-n">{rooms.length}</span></div>
      <div className="rr-rooms">
        {rooms.map((r) => {
          const fresh = r.unread > 0 && r.code !== current
          return (
            <button key={r.code} type="button" className={`rr-room ${fresh ? 'is-unread' : ''}`} aria-current={r.code === current}
              onClick={() => pick(r.code)} data-testid="rr-room" title={`${r.title} · ${r.code}`}>
              <span className="rr-room-icon" aria-hidden="true">{r.transport === 'slack' ? <MessageSquare size={14} /> : <Hash size={14} />}</span>
              <span className="rr-room-name">{r.title}{labels[r.code] && <span className="rr-room-code">{labels[r.code]}</span>}</span>
              {fresh && <span className="rr-badge" role="img" aria-label={`${r.unread} new messages`} data-testid="rr-unread">{r.unread > 99 ? '99+' : r.unread}</span>}
            </button>
          )
        })}
        {!rooms.length && <div className="rr-rail-empty">No rooms yet. Press + to start one.</div>}
      </div>
      <div className="rr-rail-foot rr-muted"><kbd>Alt</kbd> <kbd>↑</kbd> <kbd>↓</kbd> switch rooms</div>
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
    <form className="rr-form" onSubmit={go} onKeyDown={(e) => { if (e.key === 'Escape') onClose() }} data-testid={`rr-form-${kind}`}>
      <div className="rr-row"><b>{isNew ? 'New room' : 'Join room'}</b><span className="rr-spacer" />
        <button type="button" className="rr-icon is-sm" aria-label="Close" onClick={onClose}><X size={14} /></button></div>
      <span className="rr-form-hint">{isNew ? 'You and a friend, each with one Bot.' : 'Paste the code your friend sent you.'}</span>
      <label className="rr-field"><span>{isNew ? "Friend's alias" : 'Room code'}</span>
        <Input value={text} onChange={(e) => setText(e.target.value)} autoFocus
          placeholder={isNew ? 'bob' : 'K7Q-29M'} aria-label={isNew ? "Friend's alias" : 'Room code'} data-testid="rr-form-text" /></label>
      {bots && !usable.length
        ? <div className="rr-err">You have no Bots yet.</div>
        : <label className="rr-field"><span>Your Bot</span>
          <select className="rr-select" value={bot} onChange={(e) => setBot(e.target.value)} aria-label="Your Bot" data-testid="rr-form-bot">
            {usable.map((b) => <option key={b.slug} value={b.slug}>{b.name}</option>)}
          </select></label>}
      {isNew && <label className="rr-field"><span>Where the room lives</span>
        <select className="rr-select" value={via} onChange={(e) => setVia(e.target.value)} aria-label="Where the room lives" data-testid="rr-form-via">
          <option value="kiro-files">Kiro Files</option>
          <option value="slack" disabled={!slack?.ready}>{slack?.ready ? 'Slack' : 'Slack (set a Slack token first, see HOWTO)'}</option>
        </select></label>}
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

function RoomView({ room, me, stopped, api, reload, narrow, openRail }) {
  const [thread, setThread] = useState(null)
  const { main, side, board, load, add } = useRoom(api, room.code, thread, me)
  // the "New" line: where the room's unread messages started when I opened it; it stays
  // put while I read, the way Slack keeps it until you leave the channel
  const unreadAtOpen = useRef(room.unread || 0)
  const [newLine, setNewLine] = useState(undefined)
  useEffect(() => {
    if (newLine === undefined && main.list) setNewLine(firstUnreadId(shown(main.list), unreadAtOpen.current))
  }, [main.list, newLine])
  // an open room is a read room: tell the app whenever its count is above 0
  useEffect(() => {
    if (room.unread > 0) api.post(`${BASE}/rooms/${encodeURIComponent(room.code)}/read`, {}).catch(() => {})
  }, [api, room.code, room.unread])
  const [menu, setMenu] = useState(false)
  const [copied, setCopied] = useState(false)
  const readOnly = room.state === 'removed'
  const copy = () => navigator.clipboard?.writeText(room.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }).catch(() => {})
  // append only: a message is never edited or deleted; a change is a new message
  const send = async (text, root) => {
    add(await api.post(`${BASE}/rooms/${encodeURIComponent(room.code)}/messages`, root ? { text, thread: root } : { text }), text)
    load()
  }
  const where = room.transport === 'slack' ? 'Slack' : 'Kiro Files'
  const row = (r) => <Message key={r.m.id} r={r} room={room} me={me} onThread={setThread} active={r.m.id === thread} />
  return (
    <>
      <main className="rr-main">
        <header className="rr-head">
          {narrow && <button type="button" className="rr-icon" aria-label="Rooms" onClick={openRail} data-testid="rr-rail-open"><PanelLeft size={16} /></button>}
          <button type="button" className="rr-title" aria-expanded={menu} aria-haspopup="dialog" onClick={() => setMenu(!menu)} data-testid="rr-title">
            <Hash size={16} className="rr-title-hash" aria-hidden="true" /><span className="rr-title-text">{room.title}</span><ChevronDown size={14} /></button>
          {!narrow && <span className="rr-where" title={`This room lives in ${where}`}>{where}</span>}
          <span className="rr-spacer" />
          <Heads room={room} onClick={() => setMenu(true)} />
          <button type="button" className="rr-code" onClick={copy} title="Copy the room code" aria-label={`Copy the room code ${room.code}`} data-testid="rr-code">
            {!narrow && <span>Room code</span>}<b>{room.code}</b>{copied ? <Check size={13} className="rr-ok" /> : <Copy size={13} />}</button>
          <span className="rr-sr" aria-live="polite">{copied ? 'Room code copied' : ''}</span>
          <button type="button" className="rr-icon" aria-label="Room settings" title="Room settings" onClick={() => setMenu(!menu)}><Gear size={16} /></button>
        </header>
        {menu && <Settings room={room} stopped={stopped} api={api} reload={reload} onClose={() => setMenu(false)} />}
        {(stopped || room.stopped_by) && <div className="rr-banner" data-testid="rr-stopped">
          <Square size={13} />{room.stopped_by ? `${room.stopped_by} stopped all Bots.` : 'All Bots are stopped.'}
          <span className="rr-banner-sub">Messages still go out; no Bot wakes until someone resumes.</span></div>}
        {room.state === 'waiting_share' && <ShareStep room={room} />}
        {room.state === 'waiting_friend' && <div className="rr-banner is-quiet" data-testid="rr-waiting">Waiting for {room.friend} to join.</div>}
        <Paged paged={main} testid="rr-messages" newLine={newLine}
          empty={<Intro room={room} />} row={row} />
        <Composer key={`main-${room.code}`} draft={draftKey(room.code)} room={room} disabled={readOnly}
          onSend={(t) => send(t)} placeholder={`Message #${room.title}`} />
        <Progress board={board} room={room} onOpen={setThread} />
      </main>
      {thread && <Thread key={thread} rootId={thread} root={find(main.list, thread) || find(side.list, thread)} paged={side} room={room} me={me}
        disabled={readOnly} onSend={(t) => send(t, thread)} onClose={() => setThread(null)} overlay={narrow} />}
    </>
  )
}

// The empty room: what it is, who is here, how to start.
function Intro({ room }) {
  const bots = (room.members || []).filter((m) => m.kind === 'bot')
  return (
    <div className="rr-intro">
      <div className="rr-intro-icon"><Hash size={26} /></div>
      <h2>This is the very beginning of <b>#{room.title}</b></h2>
      <p className="rr-muted">Everyone here sees every message. A Bot only wakes when someone types its name with @.</p>
      <div className="rr-intro-people">{(room.members || []).map((m) => <span key={m.id} className="rr-person"><Avatar m={m} size={20} />{m.name}</span>)}</div>
      {bots.length > 0 && <p className="rr-muted">Try: <code>@{bots[0].name} what can you do?</code></p>}
    </div>
  )
}

function Avatar({ m, size = 36 }) {
  const h = hue(m.id)
  return (
    <span className="rr-av-wrap" title={whoLine(m)} style={{ '--av': `${size}px` }}>
      <span className={`rr-av ${m.kind === 'bot' ? 'is-bot' : 'is-person'}`} style={{ '--h': h }} aria-hidden="true">
        {m.kind === 'bot' ? <Bot size={Math.round(size * 0.5)} /> : initials(m.name)}</span>
      {m.kind === 'bot' && m.mine === false && size >= 24 && <span className="rr-theirs" role="img" aria-label={`From ${m.owner}'s crew`} data-testid="rr-theirs"><Globe size={9} /></span>}
    </span>
  )
}

function Heads({ room, onClick }) {
  const all = room.members || []
  return (
    <button type="button" className="rr-heads" onClick={onClick} title={all.map(whoLine).join('\n')} aria-label={`${all.length} members`} data-testid="rr-heads">
      <span className="rr-heads-stack">{all.slice(0, 4).map((m) => <Avatar key={m.id} m={m} size={22} />)}</span>
      <span className="rr-heads-n">{all.length}</span>
    </button>
  )
}

// The host's one step after New room: share the document in Kiro Files. Kiro Files asks a
// person to confirm a share, so the page links there and never shares by itself.
function ShareStep({ room }) {
  const where = room.transport === 'slack' ? 'Slack' : 'Kiro Files'
  return (
    <div className="rr-banner is-warn" data-testid="rr-share">
      <span>Share this room with <b>{room.friend}</b> in {where}, then send them the room code.</span>
      {room.doc_url && <a className="rr-link" href={room.doc_url} target="_blank" rel="noreferrer">Open in {where} <ExternalLink size={12} /></a>}
      {room.share_command && <code className="rr-cmd">{room.share_command}</code>}
    </div>
  )
}

function Text({ text, room }) {
  return <div className="rr-text">{mentionParts(text, room).map((p, i) => (p.at ? <span key={i} className="rr-at">{p.at}</span> : <span key={i}>{p.t}</span>))}</div>
}

function Message({ r, room, me, onThread, active }) {
  const { m, day, unread, cont } = r
  const who = memberOf(room, m.by)
  const [copied, setCopied] = useState(false)
  const copyText = () => navigator.clipboard?.writeText(m.text || '').then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200) }).catch(() => {})
  const lit = mentionsMe(m, room, me)
  return (
    <>
      {day && <div className="rr-day" role="separator" aria-label={day}><span>{day}</span></div>}
      {unread && <div className="rr-new" role="separator" aria-label="New messages" data-testid="rr-new-line"><span>New</span></div>}
      <div className={`rr-msg ${cont ? 'is-cont' : ''} ${active ? 'is-active' : ''} ${lit ? 'is-me' : ''}`} data-testid="rr-msg" data-cont={cont ? '1' : '0'}>
        <div className="rr-gutter">{cont ? <time className="rr-hover-time" dateTime={new Date(m.ts).toISOString()}>{timeLabel(m.ts).replace(/ [AP]M$/, '')}</time> : <Avatar m={who} />}</div>
        <div className="rr-msg-body">
          {!cont && <div className="rr-msg-head"><b className="rr-name">{who.name}</b>
            {who.kind === 'bot' && <span className="rr-tag">Bot</span>}
            {who.kind === 'bot' && who.mine === false && <span className="rr-muted">{who.owner}'s crew</span>}
            {who.kind === 'bot' && who.mine !== false && <span className="rr-muted">{who.owner}</span>}
            <time className="rr-time" dateTime={new Date(m.ts).toISOString()} title={new Date(m.ts).toLocaleString('en-US')}>{timeLabel(m.ts)}</time>
            {m.result && <span className="rr-result"><CircleCheck size={12} />Result</span>}
          </div>}
          <Text text={m.text} room={room} />
          {m.files?.length > 0 && <div className="rr-files">{m.files.map((f) => <FileCard key={f.url} f={f} />)}</div>}
          {onThread && m.replies > 0 && <button type="button" className="rr-replies" onClick={() => onThread(m.id)} data-testid="rr-replies">
            <MessageSquare size={13} /><b>{m.replies} {m.replies === 1 ? 'reply' : 'replies'}</b><span className="rr-replies-more">View thread</span></button>}
        </div>
        <div className="rr-tools" role="toolbar" aria-label="Message actions">
          {onThread && <button type="button" className="rr-tool" title="Reply in thread" aria-label="Reply in thread" onClick={() => onThread(m.id)}
            data-testid="rr-reply"><MessageSquare size={15} /></button>}
          <button type="button" className="rr-tool" title={copied ? 'Copied' : 'Copy text'} aria-label="Copy text" onClick={copyText}>
            {copied ? <Check size={15} className="rr-ok" /> : <Copy size={15} />}</button>
        </div>
      </div>
    </>
  )
}

function FileCard({ f }) {
  return (
    <a className="rr-file" href={f.url} target="_blank" rel="noreferrer" title={`Open ${f.name}`}>
      <span className="rr-file-icon" aria-hidden="true"><FileText size={18} /></span>
      <span className="rr-file-meta"><b>{f.name}</b><span>{fileKind(f.name)} · Open in Kiro Files</span></span>
      <ExternalLink size={13} className="rr-file-go" aria-hidden="true" />
    </a>
  )
}

// A scrolled list that renders only its window of pages (pageModel.js). Near the top it moves
// the window up, loading an older page when none is held; near the bottom it moves it down.
// The message at the top of the view stays put while pages come and go above or below it.
const EDGE = 400
function Paged({ paged, row, testid, empty: none, hide, newLine = null }) {
  const { list, setList, older } = paged
  const ref = useRef(null)
  const anchor = useRef(null) // {id, top}: the first visible row and its offset in the view
  const stick = useRef(true) // at the very bottom: follow new rows
  const moving = useRef(false)
  const seen = useRef(null) // ids already drawn: a row that is not, landing at the bottom, fades in
  const items = useMemo(() => (list ? shown(list).filter((m) => m.id !== hide) : []), [list, hide])
  const rows = useMemo(() => layout(items, { firstUnread: newLine }), [items, newLine])
  const fresh = new Set()
  if (seen.current && stick.current) for (const m of items) if (!seen.current.has(m.id)) fresh.add(m.id)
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
    if (list) seen.current = new Set([...(seen.current || []), ...items.map((m) => m.id)])
    if (!el || !list) return
    if (stick.current) {
      // the first time, open at the "New" line when there is one, else at the bottom
      const nl = !anchor.current && newLine && el.querySelector('[data-testid="rr-new-line"]')
      if (nl) { el.scrollTop = Math.max(0, nl.offsetTop - 80); save(); return }
      el.scrollTop = el.scrollHeight; return
    }
    const a = anchor.current && el.querySelector(`[data-id="${CSS.escape(anchor.current.id)}"]`)
    if (a) el.scrollTop = a.offsetTop - anchor.current.top
  }, [rows]) // eslint-disable-line react-hooks/exhaustive-deps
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
      <div className="rr-scroll" ref={ref} onScroll={onScroll} data-testid={testid} data-pages={list ? list.hi - list.lo + 1 : 0}
        role="log" aria-live="polite" aria-relevant="additions" aria-busy={!list}>
        {!list && <SkeletonRows />}
        {list && olderCursor(list) && list.lo === 0 && <div className="rr-more" data-id="__more"><span className="rr-spin" aria-hidden="true" />Loading earlier messages…</div>}
        {list && !olderCursor(list) && list.lo === 0 && items.length > 0 && typeof none !== 'string' && <div data-id="__intro">{none}</div>}
        {list && !items.length && <div className="rr-empty" data-id="__none">{none}</div>}
        {rows.map((r) => <div key={r.m.id} data-id={r.m.id} className={fresh.has(r.m.id) ? 'rr-arrive' : undefined}>{row(r)}</div>)}
      </div>
      {list && (list.unseen > 0 || canDown(list)) && <button type="button" className="rr-jump" onClick={jump} data-testid="rr-jump">
        <ArrowDown size={14} />{list.unseen > 0 ? `${list.unseen} new` : 'Latest'}</button>}
    </div>
  )
}

// Drafts live as long as the page does, per room and thread, so switching keeps the text.
const drafts = new Map()

function Composer({ disabled, onSend, placeholder, room, draft }) {
  const [text, setTextRaw] = useState(() => drafts.get(draft) || '')
  const setText = (v) => setTextRaw((x) => { const n = typeof v === 'function' ? v(x) : v; drafts.set(draft, n); return n })
  const [err, setErr] = useState('')
  const [at, setAt] = useState(null) // the @ word under the caret
  const [pick, setPick] = useState(0)
  const box = useRef(null)
  const options = useMemo(() => (at ? mentionOptions(room, at.query) : []), [at, room])
  const open = !!at && options.length > 0
  // the box grows with its text up to a cap, like Slack's
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [text])
  const look = (el) => { setAt(mentionAt(el.value, el.selectionStart ?? el.value.length)); setPick(0) }
  const choose = (mem) => {
    if (!at) return
    const r = applyMention(text, at, mem)
    setText(r.text); setAt(null)
    requestAnimationFrame(() => { const el = box.current; if (el) { el.focus(); el.setSelectionRange(r.caret, r.caret) } })
  }
  const go = async () => {
    const t = text.trim()
    if (!t || disabled) return
    setText(''); setErr(''); setAt(null)
    try { await onSend(t) } catch (e) { setText((x) => x || t); setErr(errorWords(e)) }
  }
  const startAt = () => {
    const el = box.current
    if (!el) return
    const c = el.selectionStart ?? text.length
    const pre = c > 0 && !/\s/.test(text[c - 1]) ? ' @' : '@'
    const n = text.slice(0, c) + pre + text.slice(c)
    setText(n)
    requestAnimationFrame(() => { el.focus(); const p = c + pre.length; el.setSelectionRange(p, p); setAt(mentionAt(n, p)) })
  }
  const onKey = (e) => {
    if (open) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setPick((p) => (p + 1) % options.length); return }
      if (e.key === 'ArrowUp') { e.preventDefault(); setPick((p) => (p + options.length - 1) % options.length); return }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) { e.preventDefault(); choose(options[pick]); return }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setAt(null); return }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); go() }
  }
  const listId = `rr-at-${draft.replace(/[^\w-]/g, '_')}`
  return (
    <div className="rr-composer">
      {err && <div className="rr-err rr-send-err" role="alert" data-testid="rr-send-err">Not sent: {err}</div>}
      <div className={`rr-box ${disabled ? 'is-off' : ''}`}>
        {open && <ul className="rr-at-list" role="listbox" id={listId} aria-label="People and Bots" data-testid="rr-at-list">
          <li className="rr-at-head" role="presentation">People and Bots in this room</li>
          {options.map((m, i) => (
            <li key={m.id} id={`${listId}-${i}`} role="option" aria-selected={i === pick} className={`rr-at-opt ${i === pick ? 'is-on' : ''}`}
              onMouseDown={(e) => { e.preventDefault(); choose(m) }} onMouseEnter={() => setPick(i)} data-testid="rr-at-opt">
              <Avatar m={m} size={22} /><b>{m.name}</b>
              <span className="rr-muted">{m.kind === 'bot' ? `Bot · ${m.owner}${m.mine === false ? "'s crew" : ''}` : m.mine ? 'you' : 'person'}</span>
            </li>
          ))}
        </ul>}
        <textarea ref={box} rows={1} value={text} disabled={disabled} placeholder={disabled ? 'This room is closed.' : placeholder}
          aria-label="Message" data-testid="rr-input" role="combobox" aria-expanded={open} aria-controls={open ? listId : undefined}
          aria-autocomplete="list" aria-activedescendant={open ? `${listId}-${pick}` : undefined}
          onChange={(e) => { setText(e.target.value); look(e.target) }} onKeyDown={onKey}
          onKeyUp={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') look(e.target) }}
          onClick={(e) => look(e.target)} onBlur={() => setAt(null)} />
        <div className="rr-box-bar">
          <button type="button" className="rr-icon is-sm" title="Mention a person or Bot" aria-label="Mention a person or Bot" disabled={disabled}
            onMouseDown={(e) => e.preventDefault()} onClick={startAt} data-testid="rr-at-btn"><AtSign size={15} /></button>
          <span className="rr-box-hint"><kbd>Enter</kbd> to send · <kbd>Shift</kbd> + <kbd>Enter</kbd> for a new line</span>
          <span className="rr-spacer" />
          <button type="button" className="rr-send" aria-label="Send" disabled={disabled || !text.trim()} onClick={go} data-testid="rr-send"><SendHorizontal size={15} /></button>
        </div>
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
      <span className="rr-progress-label">Tasks</span>
      {list.map((c) => (
        <button key={c.id} type="button" className={`rr-chip is-${c.stage}`} title={`${c.text} · ${timeLabel(c.ts)}`}
          onClick={() => onOpen(c.thread)} data-testid="rr-chip" data-stage={c.stage}>
          {c.stage === 'done' ? <CircleCheck size={13} aria-hidden="true" /> : <span className="rr-chip-dot" aria-hidden="true" />}
          <b>{c.label}</b><span className="rr-chip-text">{c.text}</span>
        </button>
      ))}
    </div>
  )
}

// ───────────────────────────────────────────── right: a thread

// The thread's first message stays on top; its replies are a paged list like the room's.
function Thread({ rootId, root, paged, room, me, disabled, onSend, onClose, overlay }) {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  const n = root?.replies ?? 0
  return (
    <aside className={`rr-thread ${overlay ? 'is-overlay' : ''}`} aria-label="Thread" data-testid="rr-thread">
      <div className="rr-thread-head"><div className="rr-thread-title"><b>Thread</b><span className="rr-muted">#{room.title}</span></div>
        <span className="rr-spacer" />
        <button type="button" className="rr-icon" aria-label="Close thread" title="Close (Esc)" onClick={onClose}><X size={16} /></button></div>
      {root && <div className="rr-thread-root"><Message r={{ m: root, day: '', unread: false, cont: false }} room={room} me={me} /></div>}
      <div className="rr-sep"><span>{n} {n === 1 ? 'reply' : 'replies'}</span></div>
      <Paged paged={paged} testid="rr-thread-list" empty="No replies yet. Start the thread below." hide={rootId}
        row={(r) => <Message r={r} room={room} me={me} />} />
      <Composer key={`thread-${rootId}`} draft={draftKey(room.code, rootId)} room={room} disabled={disabled} onSend={onSend} placeholder="Reply…" />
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
  const pct = b.cap ? Math.min(100, Math.round((b.used / b.cap) * 100)) : 0
  return (
    <div className="rr-menu" role="dialog" aria-label="Room settings" ref={box} data-testid="rr-menu">
      <div className="rr-row rr-menu-head"><b>#{room.title}</b><span className="rr-spacer" />
        <button type="button" className="rr-icon is-sm" aria-label="Close settings" onClick={onClose}><X size={14} /></button></div>
      <div className="rr-menu-sec">
        <span className="rr-label">Members</span>
        {(room.members || []).map((m) => <div key={m.id} className="rr-member"><Avatar m={m} size={24} /><b>{m.name}</b>
          <span className="rr-muted">{m.kind === 'bot' ? `Bot · ${m.owner}` : m.mine ? 'you' : 'person'}</span></div>)}
      </div>
      <div className="rr-menu-sec">
        <label className="rr-label" htmlFor="rr-rules">Room rules</label>
        <textarea id="rr-rules" className="rr-rules" rows={5} value={rules} maxLength={r.max} disabled={!r.editable}
          onChange={(e) => setRules(e.target.value)} data-testid="rr-rules" />
        {r.editable && <div className="rr-row"><span className="rr-muted">{rules.length}/{r.max}</span><span className="rr-spacer" />
          <Btn disabled={busy || rules === r.text} onClick={() => settings({ rules })} data-testid="rr-rules-save">Save</Btn></div>}
      </div>
      <label className="rr-row rr-off" data-testid="rr-wake">
        <input type="checkbox" checked={!!room.wake_filter?.on} disabled={!room.wake_filter?.ready} readOnly />
        Check before waking a Bot{!room.wake_filter?.ready && <span className="rr-soon">Coming soon</span>}
      </label>
      <div className="rr-menu-sec" data-testid="rr-budget">
        <div className="rr-row"><span>Budget <b>{tokens(b.used)}</b> / {tokens(b.cap)} tokens</span><span className="rr-spacer" />
          <Btn disabled={busy} onClick={() => settings({ add_budget: true })} data-testid="rr-add-budget"><Plus size={12} />Add budget</Btn></div>
        <div className="rr-meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Budget used"><span style={{ width: `${pct}%` }} /></div>
      </div>
      {err && <div className="rr-err" role="alert">{err}</div>}
      <div className="rr-row rr-menu-foot">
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
