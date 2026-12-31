// Team Mode, one screen: two people's Bots in one room across two computers.
// A room is one Kiro Files document (or one Slack channel); a message is a comment, a reply
// names its thread.
//   left    RoomList      rooms, New room and Join room (a drawer on narrow screens)
//   middle  RoomHeader    name (opens settings), members, room code, banners
//           MessageList   the messages, paged
//           Composer      the box
//           ProgressRow   one line of task chips
//   right   ThreadPanel   a thread, while one is open (covers the room on narrow screens)
// Parts live in ./remote/, one .jsx and one .css each; ./remote/tokens.css holds every colour,
// space, size and radius. The wire is ./remote/data.js (API notes: GET /rooms, /rooms/{code}/...).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAppApi } from '@kirocrew/app-sdk'
import { Btn } from '@kirocrew/app-sdk/ui'
import { Hash, Menu, X } from 'lucide-react'
import tokensCss from './remote/tokens.css?inline'
import baseCss from './remote/base.css?inline'
import roomListCss from './remote/RoomList.css?inline'
import roomHeaderCss from './remote/RoomHeader.css?inline'
import messageListCss from './remote/MessageList.css?inline'
import composerCss from './remote/Composer.css?inline'
import progressCss from './remote/ProgressRow.css?inline'
import threadCss from './remote/ThreadPanel.css?inline'
import { errorWords } from './remoteModel.js'
import { draftKey, firstUnreadId, readMessageLink } from './chatView.js'
import { workingBots } from './progressModel.js'
import { roomName } from './roomList.js'
import { find, shown } from './pageModel.js'
import { BASE, Note, SkeletonRows, useMedia, useNote, usePoll } from './remote/shared.jsx'
import { useRoom } from './remote/data.js'
import RoomList from './remote/RoomList.jsx'
import RoomHeader from './remote/RoomHeader.jsx'
import MessageList, { Intro, Message } from './remote/MessageList.jsx'
import Composer from './remote/Composer.jsx'
import ProgressRow from './remote/ProgressRow.jsx'
import ThreadPanel from './remote/ThreadPanel.jsx'

const css = [tokensCss, baseCss, roomListCss, roomHeaderCss, messageListCss, composerCss, progressCss, threadCss].join('\n')
const ROOMS_MS = 3000
const NARROW = '(max-width: 900px)' // N1: under 900px the room list is a drawer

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
  // one name everywhere: the header, the box and the thread say what the room list says (S1)
  const shownRoom = useMemo(() => room && { ...room, title: roomName(room) }, [room])
  // a copied message link (#room=..&msg=..) opens that room and shows that message once
  const link = useRef(readMessageLink(typeof location !== 'undefined' ? location.hash : ''))
  useEffect(() => {
    if (!room && rooms.length) {
      const l = link.current
      setCurrent(l && rooms.some((r) => r.code === l.room) ? l.room : rooms[0].code)
    }
  }, [room, rooms])
  const pick = useCallback((code) => { setCurrent(code); setDrawer(false) }, [])
  // Alt+Up / Alt+Down walk the room list, the way Slack moves between channels
  useEffect(() => {
    const k = (e) => {
      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || !rooms.length) return
      e.preventDefault()
      const i = Math.max(0, rooms.findIndex((r) => r.code === current))
      const step = e.key === 'ArrowDown' ? 1 : rooms.length - 1
      // S8: with Shift, skip to the next room that has something new
      for (let k = 1; k <= rooms.length; k += 1) {
        const r = rooms[(i + step * k) % rooms.length]
        if (!e.shiftKey || (r.unread > 0 && r.code !== current)) { pick(r.code); return }
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [rooms, current, pick])
  return (
    <div className={`rr ${narrow ? 'is-narrow' : ''}`} data-testid="rr-page">
      <style>{css}</style>
      {!view ? (error ? <ErrorState text={error} retry={load} /> : <LoadingPage />) : (
        <div className="rr-grid">
          {(!narrow || drawer) && <RoomList rooms={rooms} current={current} pick={pick} api={api} reload={load} slack={view?.slack}
            onClose={narrow ? () => setDrawer(false) : null} />}
          {narrow && drawer && <button type="button" className="rr-scrim" aria-label="Close the room list" onClick={() => setDrawer(false)} />}
          {room
            ? <RoomView key={room.code} room={shownRoom} me={view.me} stopped={view.stopped} api={api} reload={load}
              narrow={narrow} openRail={() => setDrawer(true)}
              goTo={link.current?.room === room.code ? link.current.msg : null} onGone={() => { link.current = null }} />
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
      {narrow && <header className="rr-head"><button type="button" className="rr-icon" aria-label="Rooms" onClick={openRail}><Menu size={17} /></button></header>}
      <div className="rr-state" data-testid="rr-none">
        <div className="rr-state-icon"><Hash size={22} /></div>
        <b>No rooms yet.</b>
        <span className="rr-muted">Start a room with other people, or join one with the code you were sent.</span>
      </div>
    </>
  )
}

function RoomView({ room, me, stopped, api, reload, narrow, openRail, goTo, onGone }) {
  const [thread, setThread] = useState(null)
  const { main, side, board, load, add } = useRoom(api, room.code, thread, me)
  const halted = stopped || !!room.stopped_by
  // R1: a stopped room shows no Bot at work, even while the board catches up
  const working = useMemo(() => (halted ? [] : workingBots(board, room)), [board, room, halted])
  // a message link: once that message is loaded, bring it into view and flash it
  const went = useRef(false)
  useEffect(() => {
    if (!goTo || went.current || !main.list) return
    went.current = true
    onGone()
    if (!find(main.list, goTo)) return // not in the newest page: the room opens as usual
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const el = document.querySelector(`[data-testid="rr-messages"] [data-id="${CSS.escape(goTo)}"]`)
      if (!el) return
      el.scrollIntoView({ block: 'center' })
      el.classList.add('rr-flash')
      setTimeout(() => el.classList.remove('rr-flash'), 1300)
    }))
  }, [goTo, main.list, onGone])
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
  const readOnly = room.state === 'removed'
  // append only: a message is never edited or deleted; a change is a new message
  const send = async (text, root) => {
    add(await api.post(`${BASE}/rooms/${encodeURIComponent(room.code)}/messages`, root ? { text, thread: root } : { text }), text)
    load()
  }
  const row = (r) => <Message key={r.m.id} r={r} room={room} me={me} onThread={setThread} active={r.m.id === thread} />
  const [note, say] = useNote()
  // B2: a task chip opens its thread, and the message it points at flashes once
  const openTask = useCallback((id) => {
    setThread(id)
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const els = [document.querySelector(`[data-testid="rr-messages"] [data-id="${CSS.escape(id)}"]`), document.querySelector('.rr-thread-root')]
      for (const el of els) {
        if (!el) continue
        el.classList.remove('rr-flash'); void el.offsetWidth; el.classList.add('rr-flash') // eslint-disable-line no-void
        setTimeout(() => el.classList.remove('rr-flash'), 1300)
      }
    }))
  }, [])
  return (
    <>
      <main className="rr-main">
        <RoomHeader room={room} stopped={stopped} api={api} reload={reload} narrow={narrow} openRail={openRail} say={say} />
        <MessageList paged={main} testid="rr-messages" newLine={newLine} empty={<Intro room={room} />} row={row} />
        <Note text={note} />
        <Composer key={`main-${room.code}`} draft={draftKey(room.code)} room={room} disabled={readOnly} working={working}
          onSend={(t) => send(t)} placeholder={halted ? 'Bots are stopped. Messages still reach people.' : `Message #${room.title}`} />
        <ProgressRow board={board} room={room} onOpen={openTask} halted={halted} />
      </main>
      {thread && <ThreadPanel key={thread} rootId={thread} root={find(main.list, thread) || find(side.list, thread)} paged={side} room={room} me={me}
        disabled={readOnly} onSend={(t) => send(t, thread)} onClose={() => setThread(null)} overlay={narrow} />}
    </>
  )
}
