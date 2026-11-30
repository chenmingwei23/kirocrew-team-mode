// The first version's page: make a room, invite a person, pick your Bots, talk with @,
// give work and get results, take someone out. Everything else (meetings, secretary,
// bar raiser, limits ...) lives on in App.jsx, shown only when the backend runs with
// every feature on (GET /simple -> full).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAppApi, useNavigate, useNotify } from '@kirocrew/app-sdk'
import { Btn, Input } from '@kirocrew/app-sdk/ui'
import { ArrowRight, ArrowUp, Bot, Check, ChevronDown, ChevronUp, ExternalLink, LogOut, Plus, User, UserPlus, X } from 'lucide-react'
import css from './styles.css?inline'
import FullPage, { useTeamState } from './App.jsx'
import RoomMemo from './RoomMemo.jsx'
import { addBody, CHAT_TOOLS, chatToolsBody, chatToolsSwitch } from './botSource.js'
import { useBots } from './useBots.js'
import { fmtClock, foldChannel, leadIndex } from './model.js'
import { botLine, cap, errorText, isBarRaiser, isWarnNote, notWokenLine, speaker, steps } from './simpleModel.js'
import { DOT_WORDS, blocks, dotState, inline, isLong, liveLines, roomBar, roomMentions, sleepLines, summary, taskCards } from './roomModel.js'
import FileCard from './FileCard.jsx'

const BASE = '/api/apps/team-mode'
const DOC = 'https://space.kiro.aws.dev/artifact/'
const HIDE_KEY = 'kirocrew.team-mode.hidden-invites'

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
  const [making, setMaking] = useState(false)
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
  // "Not now" hides an invite on this browser only; it stays in the room document
  const [hidden, setHidden] = useState(() => { try { return JSON.parse(localStorage.getItem(HIDE_KEY) || '[]') } catch { return [] } })
  const hide = (id) => { const next = [...hidden, id]; setHidden(next); try { localStorage.setItem(HIDE_KEY, JSON.stringify(next)) } catch { /* private mode */ } }
  const invites = v.invites.filter((i) => !hidden.includes(i.invite))
  const blank = rooms.length === 0 && invites.length === 0
  return (
    <div className="tms-body">
      <nav className="tms-rail" aria-label="Rooms">
        <div className="tms-brand">Team Mode</div>
        {invites.map((inv) => <InviteCard key={inv.room} inv={inv} v={v} bots={bots} api={api} act={act} busy={busy}
          onJoined={() => setCurrent(inv.room)} onHide={() => hide(inv.invite)} />)}
        {rooms.length > 0 && <div className="tms-sec">Rooms</div>}
        {rooms.map((r) => (
          <button key={r.id} className="tms-room" aria-current={r.id === current && !making} onClick={() => { setCurrent(r.id); setMaking(false) }}>
            <span className="tms-room-name">{r.title}</span>
            <span className="tms-room-meta">{r.people.length} people · {r.bots.length} Bots</span>
          </button>
        ))}
        {!blank && <Btn onClick={() => setMaking(true)} data-testid="tms-new-room"><Plus size={14} />New room</Btn>}
      </nav>
      <main className="tms-main">
        {(making || blank) ? (
          <MakeRoom v={v} busy={busy} act={act} api={api} onMade={(id) => { setCurrent(id); setMaking(false) }} />
        ) : room ? (
          <RoomView key={room.id} room={room} v={v} state={state} leads={leads} bots={bots} api={api} act={act} busy={busy} />
        ) : <div className="tm-empty">{rooms.length ? 'Pick a room.' : 'Press Join to enter the room.'}</div>}
      </main>
    </div>
  )
}

// ───────────────────────────────────────────── setup

function StepNum({ n, done }) {
  return <span className={`tms-num ${done ? 'is-done' : ''}`} aria-hidden="true">{done ? <Check size={16} /> : n}</span>
}

function MakeRoom({ v, busy, act, api, onMade }) {
  const [title, setTitle] = useState('')
  const [name, setName] = useState(v.name || v.ks_user || '')
  const go = async () => {
    const r = await act(() => api.post(`${BASE}/simple/rooms`, { title: title.trim(), ...(v.name ? {} : { name: name.trim() }) }), 'Room made')
    if (r?.room) onMade(r.room)
  }
  return (
    <div className="tms-steps" data-testid="tms-make-room">
      <div className="tms-step is-now">
        <StepNum n={1} />
        <div className="tms-step-body">
          <div className="tms-step-say">Name your chat room.</div>
          {!v.name && <label className="tms-field"><span>Your name</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="alice" data-testid="tms-your-name" /></label>}
          <label className="tms-field"><span>Room name</span>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Bake sale" data-testid="tms-room-name"
              onKeyDown={(e) => { if (e.key === 'Enter' && title.trim()) go() }} /></label>
          <Btn primary className="tms-big" disabled={busy || !title.trim() || (!v.name && !name.trim())} onClick={go} data-testid="tms-make">Make room</Btn>
        </div>
      </div>
      <div className="tms-step"><StepNum n={2} /><div className="tms-step-body"><div className="tms-step-say is-later">Invite a friend.</div></div></div>
      <div className="tms-step"><StepNum n={3} /><div className="tms-step-body"><div className="tms-step-say is-later">Pick your Bots.</div></div></div>
    </div>
  )
}

function InviteStep({ room, busy, act, api, done, now }) {
  const [person, setPerson] = useState('')
  const [share, setShare] = useState(null) // the person to share with in Kiro Space
  const go = async () => {
    const who = person.trim()
    const r = await act(() => api.post(`${BASE}/simple/rooms/${room.id}/invite`, { person: who }), `${who} is invited`)
    if (r) { setPerson(''); setShare(r.share_needed ? who : null) }
  }
  return (
    <div className={`tms-step ${now ? 'is-now' : ''}`} data-testid="tms-step-invite">
      <StepNum n={2} done={done && !share} />
      <div className="tms-step-body">
        <div className="tms-step-say">Invite a friend by their alias.</div>
        {share ? (
          <>
            <div className="tms-hint" data-testid="tms-share-hint">In Kiro Space, press Share and add {share}.</div>
            <a className="tms-big tms-link-btn" href={`${DOC}${room.doc}`} target="_blank" rel="noreferrer"
              onClick={() => setShare(null)} data-testid="tms-open-ks"><ExternalLink size={16} />Open Kiro Space</a>
          </>
        ) : (
          <div className="tms-row">
            <Input value={person} onChange={(e) => setPerson(e.target.value)} placeholder="bob" data-testid="tms-invite-who"
              onKeyDown={(e) => { if (e.key === 'Enter' && person.trim()) go() }} />
            <Btn primary className="tms-big" disabled={busy || !person.trim()} onClick={go} data-testid="tms-invite"><UserPlus size={16} />Invite</Btn>
          </div>
        )}
        {room.invited.length > 0 && <div className="tms-invited">
          {room.invited.map((i) => <span key={i.person} className="tms-pill">{i.person} · {i.joined ? 'joined' : 'invited'}</span>)}
        </div>}
      </div>
    </div>
  )
}

// Bot tiles: tick your own Bots. Only Bots whose chat was opened once can join.
function BotPicker({ bots, picked, setPicked, inRoom }) {
  const navigate = useNavigate()
  const mine = (bots || []).filter((b) => !inRoom?.has(b.bot))
  if (bots === null || bots === undefined) return <div className="tms-hint">Looking for your Bots…</div>
  if (!mine.length) {
    return (bots.length
      ? <div className="tms-hint">All your Bots are here.</div>
      : <div className="tms-row"><span className="tms-hint">You have no Bots yet.</span>
        <Btn onClick={() => navigate('/members')}><Bot size={14} />Make a Bot</Btn></div>)
  }
  return (
    <div className="tms-tiles">
      {mine.map((b) => {
        const on = picked.includes(b.bot)
        return (
          <button key={b.bot} type="button" className={`tms-tile ${on ? 'is-on' : ''}`} aria-pressed={on} disabled={!b.slot_key}
            title={b.slot_key ? '' : 'Open this Bot once first.'} data-testid="tms-bot-tile"
            onClick={() => setPicked((p) => (on ? p.filter((x) => x !== b.bot) : [...p, b.bot]))}>
            <span className="tms-av is-bot"><Bot size={18} /></span><span>{b.name}</span>{on && <Check size={16} />}
          </button>
        )
      })}
    </div>
  )
}

// A ticked Bot also needs Team Mode's tools in its own chat (the host's per-app list).
async function grantTools(api, crews) {
  const view = await api.get(CHAT_TOOLS)
  if (!chatToolsSwitch(view, '').approved) return
  let body = { bots: Array.isArray(view?.bots) ? view.bots : [] }
  for (const c of crews) if (c && !body.bots.includes(c)) body = chatToolsBody(body, c, true)
  await api.put(CHAT_TOOLS, body)
}

function BotsStep({ room, bots, busy, act, api, done, now }) {
  const [picked, setPicked] = useState([])
  const inRoom = new Set((bots || []).filter((b) => room.bots.some((x) => x.mine && x.name === b.handle)).map((b) => b.bot))
  const go = async () => {
    const rows = bots.filter((b) => picked.includes(b.bot))
    const r = await act(async () => {
      await grantTools(api, rows.map((b) => b.slug))
      return api.post(`${BASE}/simple/rooms/${room.id}/bots`, { add: rows.map(addBody) })
    }, 'Bots added')
    if (r) setPicked([])
  }
  return (
    <div className={`tms-step ${now ? 'is-now' : ''}`} data-testid="tms-step-bots">
      <StepNum n={3} done={done} />
      <div className="tms-step-body">
        <div className="tms-step-say">Pick which of your Bots join.</div>
        <BotPicker bots={bots} picked={picked} setPicked={setPicked} inRoom={inRoom} />
        {picked.length > 0 && <Btn primary className="tms-big" disabled={busy} onClick={go} data-testid="tms-add-bots"><Bot size={16} />Add Bots</Btn>}
      </div>
    </div>
  )
}

function InviteCard({ inv, v, bots, api, act, busy, onJoined, onHide }) {
  const [picked, setPicked] = useState([])
  const [name, setName] = useState(v.name || v.ks_user || '')
  useEffect(() => { if (!picked.length && bots?.length) setPicked([bots.find((b) => b.slot_key)?.bot].filter(Boolean)) }, [bots]) // eslint-disable-line react-hooks/exhaustive-deps
  const go = async () => {
    const rows = (bots || []).filter((b) => picked.includes(b.bot))
    const r = await act(async () => {
      await grantTools(api, rows.map((b) => b.slug))
      return api.post(`${BASE}/simple/rooms/${inv.room}/join`, { bots: rows.map(addBody), ...(v.name ? {} : { name: name.trim() }) })
    }, `You joined ${inv.title}`)
    if (r) onJoined()
  }
  return (
    <div className="tms-invite" data-testid="tms-invite-card">
      <div className="tms-invite-say"><b>{cap(inv.from)}</b> invited you to <b>{inv.title}</b>.
        <button className="tms-x" style={{ float: 'right' }} aria-label="Not now" title="Not now" onClick={onHide}><X size={14} /></button></div>
      {!v.name && <label className="tms-field"><span>Your name</span>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="bob" data-testid="tms-join-name" /></label>}
      <div className="tms-hint">Your Bots that come along:</div>
      <BotPicker bots={bots} picked={picked} setPicked={setPicked} />
      <Btn primary className="tms-big" disabled={busy || !picked.length || (!v.name && !name.trim())} onClick={go} data-testid="tms-join">Join</Btn>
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

function RoomView({ room, v, state, leads, bots, api, act, busy }) {
  const s = steps(room)
  const folded = useMemo(() => foldChannel(state?.entries?.[room.id] || []), [state, room.id])
  const [showSetup, setShowSetup] = useState(false)
  const setup = room.host && (!s.all || showSetup)
  return (
    <div className="tms-room-grid">
      <section className="tms-center">
        <div className="tms-head">
          <span className="tms-title">{room.title}</span>
          {!room.host && <span className="tms-owner">made by {cap(room.host_name)}</span>}
          {room.state === 'joining' && <span className="tms-pill">Joining…</span>}
          {room.state === 'removed' && <span className="tms-pill is-warn">You were taken out</span>}
          <span className="tm-spacer" />
          {room.doc && <a className="tms-small-link" href={`${DOC}${room.doc}`} target="_blank" rel="noreferrer">Open in Kiro Space <ExternalLink size={12} /></a>}
        </div>
        <div className="tms-bar" data-testid="tms-bar">
          {roomBar(room, v.budget).map((t, i) => <span key={i}>{t}</span>)}
        </div>
        <div className="tms-memo"><RoomMemo room={room} act={act} api={api} busy={busy} /></div>
        {setup && (
          <div className="tms-steps is-inline" data-testid="tms-setup">
            <div className="tms-step"><StepNum n={1} done /><div className="tms-step-body"><div className="tms-step-say">Room made.</div></div></div>
            <InviteStep room={room} busy={busy} act={act} api={api} done={s.done[1]} now={s.next === 1} />
            <BotsStep room={room} bots={bots} busy={busy} act={act} api={api} done={s.done[2]} now={s.next === 2} />
            {s.all && <Btn onClick={() => setShowSetup(false)}>Done</Btn>}
          </div>
        )}
        <Messages folded={folded} room={room} leads={leads} people={v.people} serverNow={v.now} web={v.ks_web} />
        <LiveLines room={room} />
        <Composer room={room} leads={leads} busy={busy} disabled={room.state === 'removed' || room.state === 'joining'}
          onSend={(body) => act(() => api.post(`${BASE}/messages`, body))} />
      </section>
      <Members room={room} act={act} api={api} busy={busy} onSetup={() => setShowSetup(true)} />
    </div>
  )
}

// The @ names to light up: the room's Bots (by handle and name) and its people.
function roomNames(room, leads) {
  const out = new Set()
  for (const b of room.bots) for (const n of [b.name, b.handle, leads?.get?.(b.lead_id)?.handle]) if (n) { out.add(n); out.add(n.toLowerCase()) }
  for (const p of room.people) if (p.name) { out.add(p.name); out.add(p.name.toLowerCase()) }
  return out
}

function Inline({ text, names }) {
  return <>{inline(text, names).map((p, i) => p.t === 'code' ? <code key={i} className="tms-code">{p.v}</code>
    : p.t === 'bold' ? <b key={i}>{p.v}</b>
      : p.t === 'mention' ? <span key={i} className="tm-mention">{p.v}</span> : <span key={i}>{p.v}</span>)}</>
}

// Light Markdown (roomModel.blocks), drawn as elements: no message can inject HTML.
function Rich({ text, names }) {
  return <>{blocks(text).map((b, i) => b.type === 'code'
    ? <pre key={i} className="tms-pre" data-lang={b.lang || undefined}><code>{b.text}</code></pre>
    : b.type === 'list'
      ? (b.ordered
        ? <ol key={i} className="tms-list">{b.items.map((t, j) => <li key={j}><Inline text={t} names={names} /></li>)}</ol>
        : <ul key={i} className="tms-list">{b.items.map((t, j) => <li key={j}><Inline text={t} names={names} /></li>)}</ul>)
      : <p key={i} className="tms-p"><Inline text={b.text} names={names} /></p>)}</>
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

function LiveLines({ room }) {
  const lines = liveLines(room.bots)
  if (!lines.length) return null
  return (
    <div className="tms-live" aria-live="polite" data-testid="tms-live">
      {lines.map((l) => <div key={l.id} className="tms-live-line"><span className="tms-typing" aria-hidden="true"><i /><i /><i /></span>{l.text}</div>)}
    </div>
  )
}

// One @ is one card: who gave it to whom, what they asked for, where it stands, and
// the result once it is back (its first lines; "Show all" opens the whole answer).
function TaskCard({ m, rows, room, leads, people, names, nowOf, web }) {
  const from = speaker(m.by, room, leads, people)
  return (
    <div className="tms-task" data-testid="tms-task">
      <div className="tms-task-ask"><Text text={m.text} names={names} /></div>
      {rows.map((r) => {
        const to = speaker(r.to, room, leads, people)
        return (
          <div key={r.assignment_id} className="tms-task-row" data-testid="tms-task-row" data-state={r.state}>
            <div className="tms-task-head">
              <span className="tms-task-who"><b>{from.kind === 'bot' ? from.name : cap(from.name)}</b><ArrowRight size={13} aria-label="to" />
                <Avatar who={to} now={nowOf(r.to)} /><b>{to.name}</b>{to.kind === 'bot' && <span className="tms-owner">· {botLine(to)}</span>}</span>
              <span className="tm-spacer" />
              {(() => {
                // an @ nobody has taken yet, while its Bot is already at work, reads "In progress"
                const live = r.state === 'open' && dotState(nowOf(r.to)) === 'working'
                return <span className={`tms-state ${live ? 'is-work' : r.tone}`} data-testid="tms-task-state">{live ? 'In progress' : r.label}</span>
              })()}
            </div>
            {r.take && r.state !== 'closed' && r.take.text && <div className="tms-task-take">{to.name}: {summary(r.take.text, 140).text}</div>}
            {r.reason && (r.state === 'declined' || r.state === 'unanswered') && <div className="tms-task-take">{r.reason}</div>}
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

function Messages({ folded, room, leads, people, serverNow, web }) {
  const ref = useRef(null)
  const names = useMemo(() => roomNames(room, leads), [room, leads])
  const { cards, hidden } = useMemo(() => taskCards(folded), [folded])
  const nowOf = (id) => room.bots.find((b) => b.lead_id === id)?.now
  // the chat, with each held-back wake as a grey line at its time; results live on their card
  const items = useMemo(() => {
    const out = folded.main.filter((m) => !hidden.has(m.seq)).map((m) => ({ ts: m.ts, m }))
    for (const s of sleepLines(room.bots, serverNow)) out.push({ ts: s.ts, s })
    return out.sort((a, b) => a.ts - b.ts)
  }, [folded, hidden, room.bots, serverNow])
  const count = items.length
  useEffect(() => { const el = ref.current; if (el) el.scrollTop = el.scrollHeight }, [count])
  return (
    <div className="tms-scroll" ref={ref} data-testid="tms-messages">
      {count === 0 && <div className="tm-empty">No messages yet. Say hi, and type @ to call a Bot.</div>}
      {items.map(({ m, s }) => {
        if (s) return <div key={s.key} className="tms-sleep" role="note" data-testid="tms-sleep">{s.text} · {fmtClock(s.ts)}</div>
        const who = speaker(m.by, room, leads, people)
        if (who.kind === 'app' || m.kind === 'system' || m.kind === 'pause') {
          return <div key={m.seq} className={`tms-note ${isWarnNote(m.text) ? 'is-warn' : ''} ${isBarRaiser(m.text) ? 'is-br' : ''}`}
            role="note" data-testid="tms-note">{m.text}</div>
        }
        const rows = cards.get(m.seq)
        return (
          <div key={m.seq} className={`tms-msg is-${who.kind}`} data-testid="tms-msg" data-kind={who.kind}>
            <Avatar who={who} now={who.kind === 'bot' ? nowOf(m.by) : undefined} />
            <div className="tms-msg-body">
              <div className="tms-msg-head"><Name who={who} /><span className="tms-time">{fmtClock(m.ts)}</span>
                {rows && <span className="tms-pill">Task</span>}
              </div>
              {rows
                ? <TaskCard m={m} rows={rows} room={room} leads={leads} people={people} names={names} nowOf={nowOf} web={web} />
                : <div className="tms-bubble"><Text text={m.text} names={names} /></div>}
              {!rows && m.files?.length > 0 && <FileCard files={m.files} web={web} mine={who.mine !== false} />}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function Composer({ room, leads, busy, disabled, onSend }) {
  const [text, setText] = useState('')
  const [pop, setPop] = useState(false)
  const ta = useRef(null)
  const handles = room.bots.map((b) => ({ ...b, handle: leads.get(b.lead_id)?.handle || b.name }))
  const pick = (h) => { setText((t) => `${t.replace(/@[\w.-]*$/, '')}@${h} `); setPop(false); ta.current?.focus() }
  const send = async () => {
    const body = text.trim()
    if (!body || disabled) return
    const mentions = roomMentions(body, room.bots, leads)
    const ok = await onSend({ channel_id: room.id, thread: 'main', text: body, mentions, cc: [], everyone: false })
    if (ok) setText('')
  }
  return (
    <div className="tms-composer">
      {pop && handles.length > 0 && (
        <div className="tms-pop" role="listbox" aria-label="Call a Bot">
          {handles.map((b) => (
            <button key={b.lead_id} role="option" className="tms-pop-item" onMouseDown={(e) => { e.preventDefault(); pick(b.handle) }}>
              <span className="tms-av is-bot sm"><Bot size={13} /></span><b>{b.name}</b><span className="tms-owner">· {botLine(b)}</span>
            </button>
          ))}
        </div>
      )}
      <div className="tms-composer-box">
        <textarea ref={ta} className="tm-textarea" rows={1} value={text} disabled={disabled || busy} aria-label="Message"
          placeholder="Say something. Type @ to call a Bot."
          onChange={(e) => { setText(e.target.value); setPop(/(^|\s)@[\w.-]*$/.test(e.target.value)) }}
          onKeyDown={(e) => { if (e.nativeEvent.isComposing) return; if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} />
        <button className="tm-send" onClick={send} disabled={disabled || busy || !text.trim()} aria-label="Send"><ArrowUp size={16} /></button>
      </div>
    </div>
  )
}

function Members({ room, act, api, busy, onSetup }) {
  const remove = (who, label) => act(() => api.post(`${BASE}/simple/rooms/${room.id}/remove`, { who }), `${label} is out`)
  const removeBot = (b) => act(() => api.post(`${BASE}/simple/rooms/${room.id}/bots`, { remove: [b.lead_id] }), `${b.name} is out`)
  return (
    <aside className="tms-members" aria-label="Who is here" data-testid="tms-members">
      <div className="tms-sec">People</div>
      {room.people.map((p) => (
        <div key={p.id} className="tms-member" data-testid="tms-person">
          <Avatar who={{ kind: 'person', you: p.you }} /><Name who={{ kind: 'person', name: p.name, you: p.you }} />
          <span className="tm-spacer" />
          {room.host && !p.you && <button className="tms-x" aria-label={`Remove ${p.name}`} disabled={busy} onClick={() => remove(p.id, p.name)}><X size={14} /></button>}
        </div>
      ))}
      <div className="tms-sec">Bots</div>
      {room.bots.length === 0 && <div className="tms-hint">No Bots yet.</div>}
      {room.bots.map((b) => (
        <div key={b.lead_id} className="tms-member-wrap">
          <div className="tms-member" data-testid="tms-bot">
            <Avatar who={{ kind: 'bot' }} now={b.now || null} /><Name who={{ kind: 'bot', name: b.name, owner: b.owner }} />
            <span className="tm-spacer" />
            {room.host && <button className="tms-x" aria-label={`Remove ${b.name}`} disabled={busy} onClick={() => removeBot(b)}><X size={14} /></button>}
          </div>
          {(b.not_woken || []).slice(0, 1).map((n) => (
            <div key={n.ts} className="tms-not-woken" data-testid="tms-not-woken" title="Its secretary saw nothing worth a wake.">
              {notWokenLine(n, fmtClock(n.ts))}</div>
          ))}
        </div>
      ))}
      <RoomRules room={room} act={act} api={api} busy={busy} />
      <div className="tms-member-actions">
        {room.host
          ? <Btn onClick={onSetup} data-testid="tms-more-people"><UserPlus size={14} />Invite or add Bots</Btn>
          : room.state === 'joined' && <Btn onClick={() => act(() => api.post(`${BASE}/simple/rooms/${room.id}/leave`, {}), 'You left')}><LogOut size={14} />Leave room</Btn>}
      </div>
    </aside>
  )
}

// The room's house rules: one prefilled box, folded away. Every Bot in the room reads
// them on each wake, after its own owner's floor rules. Only the room's maker edits them.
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
            <textarea className="tm-textarea tms-rules-box" rows={9} value={text} maxLength={r.max}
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
