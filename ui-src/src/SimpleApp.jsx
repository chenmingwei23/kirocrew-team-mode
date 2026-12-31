// Team Mode, one screen: rooms on the left (New room, Join room), the room's messages and
// the box in the middle, one progress line per task at the bottom, the room code at the top
// right. Settings open from the room's name. A thread opens on the right.
//
// A room joins two people's Bots across two computers, on one Kiro Files document. Every
// message reaches every Bot in the room; each Bot's prompt (its owner's floor rules, then
// the room rules) decides whether to answer. The round cap, the budgets and Stop all apply.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useAppApi, useNavigate, useNotify } from '@kirocrew/app-sdk'
import { Btn, Input } from '@kirocrew/app-sdk/ui'
import { ArrowDown, ArrowUp, Bot, Check, ChevronDown, ChevronUp, Copy, ExternalLink, LogIn, LogOut, MessageSquare, Plus, Square, User, X } from 'lucide-react'
import css from './styles.css?inline'
import FullPage, { useTeamState } from './App.jsx'
import { addBody, CHAT_TOOLS, chatToolsBody, chatToolsSwitch } from './botSource.js'
import { useBots } from './useBots.js'
import { fmtClock, foldChannel, leadIndex } from './model.js'
import { botLine, cap, errorText, isBarRaiser, isWarnNote, speaker } from './simpleModel.js'
import { DOT_WORDS, dotState, isLong, liveLines, roomMentions, summary, taskCards } from './roomModel.js'
import { Rich } from './rich.js'
import { atBottom, draftId, mentionOptions, mentionQuery, moveIndex, onNewRows, rollback, sendError, visiblePending } from './chatModel.js'
import { progressRows, threadOf } from './remoteModel.js'
import FileCard from './FileCard.jsx'
import { useCopy } from './remote/shared.jsx'

const BASE = '/api/apps/team-mode'

function useSimple(api) {
  const [v, setV] = useState(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try { setV(await api.get(`${BASE}/simple`)); setError('') } catch (e) { setError(errorText(e)) }
  }, [api])
  useEffect(() => {
    load()
    const id = setInterval(() => { if (!document.hidden) load() }, 3000)
    return () => clearInterval(id)
  }, [load])
  return { v, error, load }
}

export default function SimpleApp() {
  const api = useAppApi()
  const { v, error, load } = useSimple(api)
  if (v?.full) return <FullPage />
  return (
    <div className="tm tms" data-testid="tms-page">
      <style>{css}</style>
      {!v ? <div className="tm-empty">{error || 'Loading…'}</div> : <Rooms v={v} api={api} reload={load} />}
    </div>
  )
}

function Rooms({ v, api, reload }) {
  const notify = useNotify()
  const { state, poll } = useTeamState()
  const { bots } = useBots(api)
  const [current, setCurrent] = useState(null)
  const [pane, setPane] = useState('room') // room | new | join
  const [busy, setBusy] = useState(false)
  const rooms = v.rooms.filter((r) => r.state !== 'left' && r.state !== 'closed')
  const room = rooms.find((r) => r.id === current) || null
  useEffect(() => { if (!current && rooms.length) setCurrent(rooms[0].id) }, [current, rooms])

  // one place every button goes through: busy while it runs, a plain sentence if it fails
  const act = useCallback(async (fn, ok) => {
    setBusy(true)
    try { const r = await fn(); if (ok) notify?.(ok, { type: 'success' }); await reload(); await poll(true); return r || true } catch (e) {
      notify?.(errorText(e), { type: 'error' }); return null
    } finally { setBusy(false) }
  }, [notify, reload, poll])

  const leads = useMemo(() => leadIndex(state), [state])
  const show = rooms.length === 0 && pane === 'room' ? 'none' : pane
  return (
    <div className="tms-body">
      <nav className="tms-rail" aria-label="Rooms">
        <div className="tms-brand">Team Mode</div>
        <div className="tms-rail-acts">
          <Btn primary onClick={() => setPane('new')} data-testid="tms-new-room"><Plus size={14} />New room</Btn>
          <Btn onClick={() => setPane('join')} data-testid="tms-join-room"><LogIn size={14} />Join room</Btn>
        </div>
        {v.stopped && <div className="tms-hint is-warn" data-testid="tms-stopped">All Bots are stopped.</div>}
        {rooms.map((r) => (
          <button key={r.id} className="tms-room" aria-current={r.id === current && pane === 'room'}
            onClick={() => { setCurrent(r.id); setPane('room') }} data-testid="tms-room-row">
            <span className="tms-room-name">{r.title}</span>
            <span className="tms-room-meta">{r.code || 'no code'} · {r.bots.length} {r.bots.length === 1 ? 'Bot' : 'Bots'}</span>
          </button>
        ))}
      </nav>
      <main className="tms-main">
        {show === 'new' ? <NewRoom bots={bots} busy={busy} act={act} api={api} onMade={(id) => { setCurrent(id); setPane('room') }} />
          : show === 'join' ? <JoinRoom bots={bots} busy={busy} act={act} api={api} onJoined={(id) => { if (id) setCurrent(id); setPane('room') }} />
            : show === 'none' ? <Welcome />
              : room ? <RoomView key={room.id} room={room} v={v} state={state} leads={leads} bots={bots} api={api} act={act} busy={busy} poll={poll} />
                : <div className="tm-empty">Pick a room.</div>}
      </main>
    </div>
  )
}

// ───────────────────────────────────────────── New room, Join room

function Welcome() {
  return (
    <div className="tms-steps" data-testid="tms-welcome">
      <h2 className="tms-h">Your Bots and a friend's Bots, in one room</h2>
      <ol className="tms-how">
        <li><b>New room</b>: name your friend's alias and pick your Bot. You get a room code.</li>
        <li>Share the room with your friend once in Kiro Files, then send them the code.</li>
        <li>They tell their Bot: <i>join K7Q-29M</i>. Now the Bots can @ each other here.</li>
      </ol>
    </div>
  )
}

function BotPicker({ bots, picked, setPicked }) {
  const navigate = useNavigate()
  if (bots === null || bots === undefined) return <div className="tms-hint">Looking for your Bots…</div>
  if (!bots.length) {
    return <div className="tms-row"><span className="tms-hint">You have no Bots yet.</span>
      <Btn onClick={() => navigate('/members')}><Bot size={14} />Make a Bot</Btn></div>
  }
  return (
    <>
      {bots.some((b) => !b.slot_key) && <div className="tms-hint" data-testid="tms-open-once">A grey Bot has never been opened. Open its chat once, then come back.</div>}
      <div className="tms-tiles">
        {bots.map((b) => {
          const on = picked === b.bot
          return (
            <button key={b.bot} type="button" className={`tms-tile ${on ? 'is-on' : ''}`} aria-pressed={on} disabled={!b.slot_key}
              title={b.slot_key ? '' : 'Open this Bot once first.'} data-testid="tms-bot-tile" onClick={() => setPicked(on ? '' : b.bot)}>
              <span className="tms-av is-bot"><Bot size={18} /></span><span>{b.name}</span>{on && <Check size={16} />}
            </button>
          )
        })}
      </div>
    </>
  )
}

// A picked Bot also needs Team Mode's tools in its own chat (the host's per-app list).
async function grantTools(api, crews) {
  const view = await api.get(CHAT_TOOLS)
  if (!chatToolsSwitch(view, '').approved) return
  let body = { bots: Array.isArray(view?.bots) ? view.bots : [] }
  for (const c of crews) if (c && !body.bots.includes(c)) body = chatToolsBody(body, c, true)
  await api.put(CHAT_TOOLS, body)
}

function useToolsApproved(api) {
  const [ok, setOk] = useState(null)
  useEffect(() => {
    let live = true
    api.get(CHAT_TOOLS).then((view) => { if (live) setOk(chatToolsSwitch(view, '').approved) }).catch(() => { if (live) setOk(null) })
    return () => { live = false }
  }, [api])
  return ok
}

function ToolsHint() {
  const navigate = useNavigate()
  return (
    <div className="tms-hint is-warn" data-testid="tms-tools-hint">Your Bots cannot answer here yet. On the Team Mode app page,
      press <b>Approve these permissions</b>, and turn on <b>App tools in bot chats</b> in Settings &gt; Feature previews.
      <div><Btn onClick={() => navigate('/apps/detail/team-mode')}>Open the app page</Btn></div></div>
  )
}

function NewRoom({ bots, busy, act, api, onMade }) {
  const [friend, setFriend] = useState('')
  const [title, setTitle] = useState('')
  const [picked, setPicked] = useState('')
  const approved = useToolsApproved(api)
  const go = async () => {
    const row = (bots || []).find((b) => b.bot === picked)
    const r = await act(async () => {
      if (row) await grantTools(api, [row.slug])
      return api.post(`${BASE}/simple/code/new`, { friend: friend.trim(), title: title.trim(), bots: row ? [addBody(row)] : [] })
    }, 'Room made')
    if (r?.room) onMade(r.room)
  }
  return (
    <div className="tms-steps" data-testid="tms-new">
      <h2 className="tms-h">New room</h2>
      <label className="tms-field"><span>Your friend's alias</span>
        <Input value={friend} onChange={(e) => setFriend(e.target.value)} placeholder="zejiangg" data-testid="tms-friend" /></label>
      <label className="tms-field"><span>Room name (optional)</span>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Release notes" data-testid="tms-title" /></label>
      <div className="tms-hint">Your Bot in this room:</div>
      {approved === false && <ToolsHint />}
      <BotPicker bots={bots} picked={picked} setPicked={setPicked} />
      <Btn primary className="tms-big" disabled={busy || !friend.trim() || !picked} onClick={go} data-testid="tms-make">Make room</Btn>
    </div>
  )
}

function JoinRoom({ bots, busy, act, api, onJoined }) {
  const [code, setCode] = useState('')
  const [picked, setPicked] = useState('')
  const go = async () => {
    const row = (bots || []).find((b) => b.bot === picked)
    const r = await act(async () => {
      if (row) await grantTools(api, [row.slug])
      return api.post(`${BASE}/simple/code/join`, { code: code.trim(), bots: row ? [addBody(row)] : [] })
    }, 'Joined')
    if (r) onJoined(r.room)
  }
  return (
    <div className="tms-steps" data-testid="tms-join">
      <h2 className="tms-h">Join room</h2>
      <label className="tms-field"><span>Room code</span>
        <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="K7Q-29M" data-testid="tms-code" /></label>
      <div className="tms-hint">Your Bot that joins:</div>
      <BotPicker bots={bots} picked={picked} setPicked={setPicked} />
      <Btn primary className="tms-big" disabled={busy || !code.trim() || !picked} onClick={go} data-testid="tms-join-go">Join</Btn>
      <div className="tms-hint">Or tell your Bot in its chat: <i>join {code.trim() || 'K7Q-29M'}</i>.</div>
    </div>
  )
}

// ───────────────────────────────────────────── a room

function Avatar({ who, now }) {
  if (who.kind !== 'bot') return <span className={`tms-av is-person ${who.you ? 'is-you' : ''}`} aria-hidden="true"><User size={18} /></span>
  const dot = now === undefined ? null : dotState(now)
  return (
    <span className="tms-av-wrap">
      <span className="tms-av is-bot" aria-hidden="true"><Bot size={18} /></span>
      {dot && <span className={`tms-dot is-${dot}`} role="img" aria-label={DOT_WORDS[dot]} title={DOT_WORDS[dot]} data-testid="tms-dot" data-state={dot} />}
    </span>
  )
}

function Name({ who }) {
  if (who.kind === 'bot') {
    return <span className="tms-name"><b>{who.name}</b><span className="tms-bot-tag">Bot</span>{who.owner && <span className="tms-owner">· {botLine(who)}</span>}</span>
  }
  return <span className="tms-name"><b>{cap(who.name)}</b>{who.you && <span className="tms-owner">(you)</span>}</span>
}

// How long a send may take before it counts as failed (the words come back to the box,
// and Enter tries again with the same client_id).
const SEND_TIMEOUT_MS = 12000

function useSend(api, folded, poll) {
  const [pending, setPending] = useState([])
  const send = useCallback(async (body, failed) => {
    const client_id = draftId(failed, body.text)
    const lastSeq = folded.messages.at(-1)?.seq || 0
    setPending((p) => [...rollback(p, client_id), { client_id, text: body.text, ts: Date.now() / 1000, afterSeq: lastSeq, thread: body.thread }])
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), SEND_TIMEOUT_MS)
    try {
      await api.post(`${BASE}/messages`, { ...body, client_id }, { signal: ctl.signal })
      poll?.(true)
      return { ok: true }
    } catch (e) {
      setPending((p) => rollback(p, client_id))
      return { ok: false, client_id, why: sendError(ctl.signal.aborted ? { timeout: true } : e, errorText) }
    } finally {
      clearTimeout(timer)
    }
  }, [api, folded, poll])
  return { pending, send }
}

function RoomView({ room, v, state, leads, api, act, busy, poll }) {
  const folded = useMemo(() => foldChannel(state?.entries?.[room.id] || []), [state, room.id])
  const { pending, send } = useSend(api, folded, poll)
  const shown = useMemo(() => visiblePending(pending, folded.messages), [pending, folded])
  const [menu, setMenu] = useState(false)
  const [thread, setThread] = useState(null)
  const notify = useNotify()
  const [shown, copyIt] = useCopy()
  const copied = shown?.ok === true
  const copy = () => copyIt('code', room.code)
    .then((ok) => { if (!ok) notify?.(`Couldn't copy. The room code is ${room.code}`, { type: 'error' }) })
  const landed = (id) => folded.messages.some((m) => m.client_id === id)
  const waiting = room.host && room.friend && !room.people.some((p) => !p.you)
  return (
    <div className="tms-room-grid">
      <section className="tms-center">
        <div className="tms-head">
          <button type="button" className="tms-title-btn" aria-expanded={menu} aria-haspopup="dialog" onClick={() => setMenu(!menu)} data-testid="tms-room-name">
            {room.title}<ChevronDown size={14} /></button>
          {room.state === 'joining' && <span className="tms-pill">Joining…</span>}
          {room.state === 'removed' && <span className="tms-pill is-warn">You were taken out</span>}
          <span className="tm-spacer" />
          {room.code && <button type="button" className="tms-code" onClick={copy} title="Copy the room code" data-testid="tms-code-chip">
            Room code <b>{room.code}</b>{copied ? <Check size={13} /> : <Copy size={13} />}</button>}
        </div>
        {waiting && <ShareStep room={room} />}
        {menu && <RoomMenu room={room} v={v} act={act} api={api} busy={busy} onClose={() => setMenu(false)} />}
        <Messages folded={folded} room={room} leads={leads} people={v.people} web={v.ks_web}
          pending={shown.filter((p) => !p.thread || p.thread === 'main')} onThread={setThread} />
        <Composer room={room} leads={leads} disabled={room.state === 'removed' || room.state === 'joining'}
          onSend={send} landed={landed} />
        <Progress folded={folded} room={room} leads={leads} people={v.people} onOpen={setThread} />
      </section>
      {thread && <ThreadPanel thread={thread} folded={folded} room={room} leads={leads} people={v.people} web={v.ks_web}
        onSend={send} landed={landed} pending={shown.filter((p) => p.thread === threadOf(folded, thread)?.thread_id)}
        onClose={() => setThread(null)} />}
    </div>
  )
}

// The host's one step after New room: share the document with the friend in Kiro Files.
// Kiro Files asks a person to confirm a share, so the page links there; it never shares.
function ShareStep({ room }) {
  return (
    <div className="tms-share" data-testid="tms-share">
      <b>One step left:</b> share this room with <b>{room.friend}</b> as <b>Editor</b> in Kiro Files, then send them the code <b>{room.code}</b>.
      <div className="tms-row">
        {room.doc_url && <a className="tm-btn is-primary" href={room.doc_url} target="_blank" rel="noreferrer" data-testid="tms-share-link">Open in Kiro Files to share <ExternalLink size={12} /></a>}
      </div>
      {room.share_command && <div className="tms-hint">Or in a terminal: <code>{room.share_command}</code></div>}
    </div>
  )
}

function RoomMenu({ room, v, act, api, busy, onClose }) {
  const remove = (who, label) => act(() => api.post(`${BASE}/simple/rooms/${room.id}/remove`, { who }), `${label} is out`)
  const b = room.budget || {}
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="tms-menu" role="dialog" aria-label="Room settings" data-testid="tms-menu">
      <div className="tms-row"><b>{room.title}</b><span className="tm-spacer" />
        <button className="tms-x" aria-label="Close" onClick={onClose}><X size={14} /></button></div>
      <div className="tms-sec">In this room</div>
      {room.people.map((p) => (
        <div key={p.id} className="tms-member" data-testid="tms-person">
          <Avatar who={{ kind: 'person', you: p.you }} /><Name who={{ kind: 'person', name: p.name, you: p.you }} />
          <span className="tm-spacer" />
          {room.host && !p.you && <button className="tms-x" aria-label={`Remove ${p.name}`} disabled={busy} onClick={() => remove(p.id, p.name)}><X size={14} /></button>}
        </div>
      ))}
      {room.bots.map((bt) => (
        <div key={bt.lead_id} className="tms-member" data-testid="tms-bot">
          <Avatar who={{ kind: 'bot' }} now={bt.now || null} /><Name who={{ kind: 'bot', name: bt.name, owner: bt.owner }} />
        </div>
      ))}
      <RoomRules room={room} act={act} api={api} busy={busy} />
      <div className="tms-row" data-testid="tms-budget">
        <span>Budget: {Math.round((b.used || 0) / 1000)}k of {Math.round((b.cap || 0) / 1000)}k tokens</span><span className="tm-spacer" />
        <Btn disabled={busy} onClick={() => act(() => api.post(`${BASE}/simple/rooms/${room.id}/budget`, {}), 'Budget added')} data-testid="tms-add-budget"><Plus size={12} />Add budget</Btn>
      </div>
      <label className="tms-row tms-soon" title="Coming soon" data-testid="tms-wake-filter">
        <input type="checkbox" disabled checked={false} readOnly /> Check each message before waking a Bot <span className="tms-pill">Coming soon</span>
      </label>
      <div className="tms-row">
        {v.stopped
          ? <Btn onClick={() => act(() => api.post(`${BASE}/resume`, {}), 'Bots can talk again')} data-testid="tms-resume">Resume all Bots</Btn>
          : <Btn onClick={() => act(() => api.post(`${BASE}/stop`, {}), 'All Bots stopped')} data-testid="tms-stop"><Square size={12} />Stop all Bots</Btn>}
        <span className="tm-spacer" />
        {!room.host && room.state === 'joined' && <Btn onClick={() => act(() => api.post(`${BASE}/simple/rooms/${room.id}/leave`, {}), 'You left')}><LogOut size={14} />Leave room</Btn>}
      </div>
    </div>
  )
}

// One line per task at the bottom: who asked whom, where it stands, when it moved last.
function Progress({ folded, room, leads, people, onOpen }) {
  const rows = useMemo(() => progressRows(folded, (id) => speaker(id, room, leads, people).name), [folded, room, leads, people])
  const live = liveLines(room.bots)
  if (!rows.length && !live.length) return null
  return (
    <div className="tms-progress" aria-label="Progress" data-testid="tms-progress">
      {live.map((l) => <div key={l.id} className="tms-live-line"><span className="tms-typing" aria-hidden="true"><i /><i /><i /></span>{l.text}</div>)}
      {rows.map((r) => (
        <button key={r.id} type="button" className="tms-prog-row" data-state={r.state} onClick={() => onOpen(r.root)} data-testid="tms-prog-row">
          <span><b>{cap(r.from)}</b> → <b>{r.to}</b>: {r.ask}</span>
          <span className="tm-spacer" />
          <span className={`tms-state ${r.tone}`}>{r.label}</span>
          <span className="tms-time">{fmtClock(r.updated)}</span>
          {r.result && <span className="tms-pill is-ok">Result</span>}
        </button>
      ))}
    </div>
  )
}

function ThreadPanel({ thread, folded, room, leads, people, web, onSend, landed, pending, onClose }) {
  const root = folded.bySeq.get(thread)
  const th = threadOf(folded, thread)
  const names = useMemo(() => roomNames(room, leads), [room, leads])
  const { cards } = useMemo(() => taskCards(folded), [folded])
  const nowOf = (id) => room.bots.find((b) => b.lead_id === id)?.now
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  if (!root) return null
  return (
    <aside className="tms-thread" aria-label="Thread" data-testid="tms-thread">
      <div className="tms-row"><b>Thread</b><span className="tm-spacer" />
        <button className="tms-x" aria-label="Close thread" onClick={onClose}><X size={14} /></button></div>
      <div className="tms-scroll">
        <MessageRow m={root} room={room} leads={leads} people={people} names={names} cards={cards} nowOf={nowOf} web={web} />
        <div className="tms-sec">{th?.count || 0} {(th?.count || 0) === 1 ? 'reply' : 'replies'}</div>
        {(th?.replies || []).map((m) => <MessageRow key={m.seq} m={m} room={room} leads={leads} people={people} names={names} cards={new Map()} nowOf={nowOf} web={web} />)}
        {pending.map((p) => <div key={p.client_id} className="tms-msg is-person is-pending"><div className="tms-bubble">{p.text}</div></div>)}
      </div>
      <Composer room={room} leads={leads} onSend={onSend} landed={landed}
        thread={th ? th.thread_id : 'new'} rootSeq={th ? undefined : thread} placeholder="Reply in this thread" />
    </aside>
  )
}

// The @ names to light up: the room's Bots (by handle and name) and its people.
function roomNames(room, leads) {
  const out = new Set()
  for (const b of room.bots) for (const n of [b.name, b.handle, leads?.get?.(b.lead_id)?.handle]) if (n) { out.add(n); out.add(n.toLowerCase()) }
  for (const p of room.people) if (p.name) { out.add(p.name); out.add(p.name.toLowerCase()) }
  return out
}

// A long message shows its first lines; "Show more" opens the rest.
function Text({ text, names }) {
  const [open, setOpen] = useState(false)
  const long = isLong(text)
  return (
    <>
      <div className={`tms-rich ${long && !open ? 'is-folded' : ''}`} data-testid="tms-rich"><Rich text={text} names={names} /></div>
      {long && <button type="button" className="tms-more" onClick={() => setOpen(!open)} data-testid="tms-more" aria-expanded={open}>
        {open ? <><ChevronUp size={13} />Show less</> : <><ChevronDown size={13} />Show more</>}</button>}
    </>
  )
}

// One @ is one card: who gave it to whom, where it stands, and the result once it is back.
function TaskCard({ m, rows, room, leads, people, names, nowOf, web }) {
  return (
    <div className="tms-task" data-testid="tms-task">
      <div className="tms-task-ask"><Text text={m.text} names={names} /></div>
      {rows.map((r) => {
        const to = speaker(r.to, room, leads, people)
        const live = r.state === 'open' && dotState(nowOf(r.to)) === 'working'
        return (
          <div key={r.assignment_id} className="tms-task-row" data-testid="tms-task-row" data-state={r.state}>
            <div className="tms-task-head">
              <span className="tms-task-who">to <b>{to.name}</b>{to.kind === 'bot' && <span className="tms-owner">· {botLine(to)}</span>}</span>
              <span className="tm-spacer" />
              <span className={`tms-state ${live ? 'is-work' : r.tone}`} data-testid="tms-task-state">{live ? 'In progress' : r.label}</span>
            </div>
            {r.result && <TaskResult m={r.result} names={names} web={web} mine={to.mine !== false} />}
          </div>
        )
      })}
    </div>
  )
}

function TaskResult({ m, names, web, mine }) {
  const [open, setOpen] = useState(false)
  const s = summary(m.text)
  return (
    <div className="tms-result" data-testid="tms-result">
      <div className="tms-result-label"><Check size={12} />Result · {fmtClock(m.ts)}</div>
      {open ? <div className="tms-rich"><Rich text={m.text} names={names} /></div> : <div className="tms-result-sum">{s.text}</div>}
      {s.cut && <button type="button" className="tms-more" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="tms-result-more">
        {open ? <><ChevronUp size={13} />Show less</> : <><ChevronDown size={13} />Show all</>}</button>}
      {m.files?.length > 0 && <FileCard files={m.files} web={web} mine={mine} />}
    </div>
  )
}

function Messages({ folded, room, leads, people, web, pending, onThread }) {
  const ref = useRef(null)
  const bottom = useRef(true)
  const [unseen, setUnseen] = useState(0)
  const toBottom = () => { const el = ref.current; if (el) el.scrollTop = el.scrollHeight; bottom.current = true; setUnseen(0) }
  const names = useMemo(() => roomNames(room, leads), [room, leads])
  const { cards, hidden } = useMemo(() => taskCards(folded), [folded])
  const nowOf = (id) => room.bots.find((b) => b.lead_id === id)?.now
  const items = useMemo(() => folded.main.filter((m) => !hidden.has(m.seq)), [folded, hidden])
  const count = items.length + pending.length
  const prev = useRef(null)
  // scroll lock: follow new rows only when already at the bottom (or when I sent one)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (prev.current === null) toBottom()
    else {
      const mine = pending.length > prev.current.pending
      const d = onNewRows(unseen, count - prev.current.count, { bottom: bottom.current, mine })
      if (d.follow) toBottom()
      else if (d.unseen !== unseen) setUnseen(d.unseen)
    }
    prev.current = { count, pending: pending.length }
  }, [count]) // eslint-disable-line react-hooks/exhaustive-deps
  const onScroll = () => { bottom.current = atBottom(ref.current); if (bottom.current && unseen) setUnseen(0) }
  return (
    <div className="tms-scroll-wrap">
      <div className="tms-scroll" ref={ref} data-testid="tms-messages" onScroll={onScroll}>
        {count === 0 && <div className="tm-empty">No messages yet. Type @ to call a Bot.</div>}
        {items.map((m) => <MessageRow key={m.seq} m={m} room={room} leads={leads} people={people} names={names}
          cards={cards} nowOf={nowOf} web={web} replies={threadOf(folded, m.seq)} onThread={onThread} />)}
        {pending.map((p) => (
          <div key={p.client_id} className="tms-msg is-person is-pending" data-testid="tms-pending" data-client-id={p.client_id}>
            <Avatar who={{ kind: 'person', you: true }} />
            <div className="tms-msg-body">
              <div className="tms-msg-head"><Name who={speaker('owner', room)} /><span className="tms-time">Sending…</span></div>
              <div className="tms-bubble"><Text text={p.text} names={names} /></div>
            </div>
          </div>
        ))}
      </div>
      {unseen > 0 && <button type="button" className="tms-jump" onClick={toBottom} data-testid="tms-jump">
        <ArrowDown size={14} />{unseen} new {unseen === 1 ? 'message' : 'messages'}</button>}
    </div>
  )
}

function MessageRow({ m, room, leads, people, names, cards, nowOf, web, replies, onThread }) {
  const who = speaker(m.by, room, leads, people)
  if (who.kind === 'app' || m.kind === 'system' || m.kind === 'pause') {
    return <div className={`tms-note ${isWarnNote(m.text) ? 'is-warn' : ''} ${isBarRaiser(m.text) ? 'is-br' : ''}`}
      role="note" data-testid="tms-note">{m.text}</div>
  }
  const rows = cards.get(m.seq)
  return (
    <div className={`tms-msg is-${who.kind}`} data-testid="tms-msg" data-kind={who.kind}>
      <Avatar who={who} now={who.kind === 'bot' ? nowOf(m.by) : undefined} />
      <div className="tms-msg-body">
        <div className="tms-msg-head"><Name who={who} /><span className="tms-time">{fmtClock(m.ts)}</span>
          {rows && <span className="tms-pill">Task</span>}
        </div>
        {rows
          ? <TaskCard m={m} rows={rows} room={room} leads={leads} people={people} names={names} nowOf={nowOf} web={web} />
          : <div className="tms-bubble"><Text text={m.text} names={names} /></div>}
        {!rows && m.files?.length > 0 && <FileCard files={m.files} web={web} mine={who.mine !== false} />}
        {onThread && (replies?.count
          ? <button type="button" className="tms-replies" onClick={() => onThread(m.seq)} data-testid="tms-replies">
            <MessageSquare size={12} />{replies.count} {replies.count === 1 ? 'reply' : 'replies'}</button>
          : <button type="button" className="tms-replies is-quiet" onClick={() => onThread(m.seq)} aria-label="Reply in thread">
            <MessageSquare size={12} />Reply</button>)}
      </div>
    </div>
  )
}

function Composer({ room, leads, disabled, onSend, landed, thread = 'main', rootSeq, placeholder }) {
  const [text, setText] = useState('')
  const [shut, setShut] = useState(false) // Escape closed the pop-up for this @word
  const [hi, setHi] = useState(0)
  const [failed, setFailed] = useState(null) // {client_id, text, why}: a retry of these words keeps the id
  // a send that timed out may still have arrived: once the room shows it, there is nothing to retry
  const arrived = !!failed && landed(failed.client_id)
  useEffect(() => {
    if (!arrived) return
    setText((t) => (t === failed.text ? '' : t))
    setFailed(null)
  }, [arrived]) // eslint-disable-line react-hooks/exhaustive-deps
  const ta = useRef(null)
  const q = mentionQuery(text)
  const options = q === null || shut ? [] : mentionOptions(room, leads, q, botLine)
  const pick = (o) => { setText((t) => `${t.replace(/@[\w.-]*$/, '')}@${o.insert} `); setShut(false); setHi(0); ta.current?.focus() }
  const send = async () => {
    const body = text.trim()
    if (!body || disabled) return
    const mentions = roomMentions(body, room.bots, leads)
    setText('') // it shows in the room at once
    const r = await onSend({ channel_id: room.id, thread, ...(rootSeq ? { root_seq: rootSeq } : {}), text: body, mentions, cc: [], everyone: false }, failed)
    if (r.ok) { setFailed(null); return }
    setFailed({ client_id: r.client_id, text: body, why: r.why })
    setText((t) => t || body) // the words come back, unless something new was typed meanwhile
  }
  const onKey = (e) => {
    if (e.nativeEvent.isComposing) return
    if (options.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setHi((i) => moveIndex(i, options.length, e.key)); return }
    if (options.length && (e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) { e.preventDefault(); pick(options[Math.min(hi, options.length - 1)]); return }
    if (options.length && e.key === 'Escape') { e.preventDefault(); setShut(true); return }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() }
  }
  return (
    <div className="tms-composer">
      {options.length > 0 && (
        <div className="tms-pop" role="listbox" aria-label="Mention someone" data-testid="tms-pop">
          {options.map((o, i) => (
            <button key={o.key} role="option" aria-selected={i === hi} className={`tms-pop-item ${i === hi ? 'is-hi' : ''}`}
              onMouseEnter={() => setHi(i)} onMouseDown={(e) => { e.preventDefault(); pick(o) }} data-kind={o.kind}>
              {o.kind === 'bot'
                ? <span className="tms-av is-bot sm"><Bot size={13} /></span>
                : <span className="tms-av is-person sm"><User size={13} /></span>}
              <b>{o.label}</b><span className="tms-owner">· {o.sub}</span>
            </button>
          ))}
        </div>
      )}
      {failed && text === failed.text && <div className="tms-send-err" role="alert" data-testid="tms-send-err">Not sent: {failed.why}</div>}
      <div className="tms-composer-box">
        <textarea ref={ta} className="tm-textarea" rows={1} value={text} disabled={disabled} aria-label="Message"
          placeholder={placeholder || 'Say something. Type @ to mention someone.'}
          onChange={(e) => { setText(e.target.value); setShut(false); setHi(0) }} onKeyDown={onKey} />
        <button className="tm-send" onClick={send} disabled={disabled || !text.trim()} aria-label="Send"><ArrowUp size={16} /></button>
      </div>
    </div>
  )
}

// The room's rules: every Bot in the room reads them on each wake, after its own owner's
// floor rules. Only the room's maker edits them; empty is fine.
function RoomRules({ room, act, api, busy }) {
  const r = room.rules || { text: '', editable: false, max: 2000 }
  const [text, setText] = useState(r.text)
  const [open, setOpen] = useState(false)
  useEffect(() => { if (!open) setText(r.text) }, [r.text, open])
  const save = () => act(() => api.post(`${BASE}/simple/rooms/${room.id}/rules`, { text }), 'Room rules saved')
  return (
    <details className="tms-rules" data-testid="tms-rules" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Room rules</summary>
      <div className="tms-hint">Every Bot here follows these. Each Bot's own owner's rules come first.</div>
      {r.withheld
        ? <div className="tms-hint is-warn">The rules were withheld: {r.withheld}.</div>
        : r.editable
          ? <>
            <textarea className="tm-textarea tms-rules-box" rows={7} value={text} maxLength={r.max}
              aria-label="Room rules" data-testid="tms-rules-box" onChange={(e) => setText(e.target.value)} />
            <div className="tms-row">
              <span className="tms-hint">{text.length}/{r.max}</span><span className="tm-spacer" />
              <Btn primary disabled={busy || text === r.text} onClick={save} data-testid="tms-rules-save">Save</Btn>
            </div>
          </>
          : <div className="tms-rules-text">{r.text}</div>}
    </details>
  )
}
