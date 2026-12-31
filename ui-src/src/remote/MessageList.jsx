// MessageList: a scrolled, paged list of messages (the room or a thread) and one message row.
// Rows are grouped (one author close in time shows one name), with day lines, a "New" line,
// hover actions, file cards and the thread link.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, Check, ChevronRight, CircleCheck, Copy, ExternalLink, FileText, Hash, Link2, MessageSquare, X } from 'lucide-react'
import { memberOf, mentionParts } from '../remoteModel.js'
import { botLine, fileKind, fullTime, isMyAt, jumpLabel, layout, mentionsMe, messageLink, startsBlock, timeLabel } from '../chatView.js'
import { bottom, canDown, canUp, down, olderCursor, shown, up } from '../pageModel.js'
import { Avatar, SkeletonRows, useCopy } from './shared.jsx'

// A scrolled list that renders only its window of pages (pageModel.js). Near the top it moves
// the window up, loading an older page when none is held; near the bottom it moves it down.
// The message at the top of the view stays put while pages come and go above or below it.
const EDGE = 400
export default function MessageList({ paged, row, testid, empty: none, hide, newLine = null, after = null }) {
  const { list, setList, older } = paged
  const ref = useRef(null)
  const anchor = useRef(null) // {id, top}: the first visible row and its offset in the view
  const stick = useRef(true) // at the very bottom: follow new rows
  const moving = useRef(false)
  const seen = useRef(null) // ids already drawn: a row that is not, landing at the bottom, fades in
  const newest = useRef(0) // the newest time drawn so far
  const [away, setAway] = useState(false) // read up more than a screen from the bottom (M14)
  const [awayNew, setAwayNew] = useState(0) // rows that came while away
  // Esc takes the "New" line away (M6); leaving the room drops it with the room view
  const [newGone, setNewGone] = useState(false)
  useEffect(() => {
    if (!newLine || newGone) return undefined
    const f = (e) => { if (e.key === 'Escape') setNewGone(true) }
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [newLine, newGone])
  const items = useMemo(() => (list ? shown(list).filter((m) => m.id !== hide) : []), [list, hide])
  const rows = useMemo(() => layout(items, { firstUnread: newGone ? null : newLine, after }), [items, newLine, newGone, after])
  const fresh = new Set()
  if (seen.current && stick.current) for (const m of items) if (!seen.current.has(m.id)) fresh.add(m.id)
  const save = () => {
    const el = ref.current
    if (!el) return
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 4 && !canDown(list)
    // anchor on a message row, never on the loading rows or the intro at the top: those stay
    // at offset 0 when an older page lands above, so the view would stay pinned to the top
    for (const c of el.children) {
      if (!c.dataset.id || c.dataset.id.startsWith('__')) continue
      if (c.offsetTop + c.offsetHeight > el.scrollTop) { anchor.current = { id: c.dataset.id, top: c.offsetTop - el.scrollTop }; break }
    }
  }
  // Where the list opens (R4). Until the person scrolls, types or clicks in it, this runs again
  // on every layout and size change, so rows and lines that land late (the New line, a file
  // card, the working line under the box) cannot leave the last row half hidden.
  //   a New line that still shows from the bottom: the bottom; one that would scroll off the
  //   top: near the top, one row of context above it; no New line: the bottom.
  const settling = useRef(true)
  const place = () => {
    const el = ref.current
    if (!el || !list) return
    const max = el.scrollHeight - el.clientHeight
    const nl = newLine && el.querySelector('[data-testid="rr-new-line"]')
    el.scrollTop = !nl || nl.offsetTop - 16 >= max ? max : Math.max(0, nl.offsetTop - 64)
    stick.current = el.scrollTop >= max - 4 && !canDown(list)
  }
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const settle = () => { settling.current = false }
    const opts = { passive: true }
    for (const ev of ['wheel', 'touchstart', 'pointerdown', 'keydown']) el.addEventListener(ev, settle, opts)
    return () => { for (const ev of ['wheel', 'touchstart', 'pointerdown', 'keydown']) el.removeEventListener(ev, settle, opts) }
  }, [])
  useLayoutEffect(() => {
    const el = ref.current
    moving.current = false
    // rows that land at the bottom while I read further up count toward "N new messages"
    // (an older page has older times, so it never counts)
    if (list && seen.current && !stick.current) {
      const late = items.filter((m) => !seen.current.has(m.id) && m.ts > newest.current).length
      if (late) setAwayNew((n) => n + late)
    }
    if (items.length) newest.current = Math.max(newest.current, items.at(-1).ts || 0)
    if (list) seen.current = new Set([...(seen.current || []), ...items.map((m) => m.id)])
    if (!el || !list) return
    if (settling.current) { place(); return }
    if (stick.current) { el.scrollTop = el.scrollHeight; return }
    const a = anchor.current && el.querySelector(`[data-id="${CSS.escape(anchor.current.id)}"]`)
    if (a) el.scrollTop = a.offsetTop - anchor.current.top
  }, [rows]) // eslint-disable-line react-hooks/exhaustive-deps
  // R4: when the view gets shorter (the working line or the task line arrives under the box)
  // or a row grows (a file card), a list that sits at the bottom stays at the bottom
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const keep = () => { if (settling.current) place(); else if (stick.current) el.scrollTop = el.scrollHeight }
    const ro = new ResizeObserver(keep)
    ro.observe(el)
    for (const c of el.children) ro.observe(c)
    return () => ro.disconnect()
  }, [rows])
  const onScroll = () => {
    const el = ref.current
    if (el && list) {
      const far = el.scrollHeight - el.scrollTop - el.clientHeight > el.clientHeight
      if (far !== away) setAway(far)
      if (!far && awayNew && !canDown(list)) setAwayNew(0)
    }
    if (!el || !list || moving.current) { save(); return }
    save()
    if (el.scrollTop < EDGE) {
      if (canUp(list)) { moving.current = true; setList(up) } else if (olderCursor(list)) older()
    } else if (el.scrollHeight - el.scrollTop - el.clientHeight < EDGE && canDown(list)) {
      moving.current = true; setList(down)
    }
  }
  const jump = () => {
    stick.current = true; setAway(false); setAwayNew(0); setList(bottom)
    const el = ref.current
    if (el) el.scrollTop = el.scrollHeight // the newest page may be drawn already: then no re-layout runs
  }
  const unseen = (list?.unseen || 0) + awayNew
  return (
    <div className="rr-scroll-wrap">
      <div className="rr-scroll" ref={ref} onScroll={onScroll} data-testid={testid} data-pages={list ? list.hi - list.lo + 1 : 0}
        role="log" aria-live="polite" aria-relevant="additions" aria-busy={!list}>
        {!list && <SkeletonRows />}
        {list && olderCursor(list) && list.lo === 0 && <div className="rr-more" data-id="__more" data-testid="rr-more">
          <span className="rr-sr">Loading earlier messages…</span><OlderRows /></div>}
        {list && !olderCursor(list) && list.lo === 0 && items.length > 0 && typeof none !== 'string' && <div data-id="__intro">{none}</div>}
        {list && !items.length && <div className="rr-empty" data-id="__none">{none}</div>}
        {rows.map((r) => <div key={r.m.id} data-id={r.m.id} className={fresh.has(r.m.id) ? 'rr-arrive' : undefined}>{row(r)}</div>)}
      </div>
      {list && (unseen > 0 || canDown(list) || away) && <button type="button" className="rr-jump" onClick={jump} data-testid="rr-jump">
        <ArrowDown size={14} />{jumpLabel(unseen)}</button>}
    </div>
  )
}

// two skeleton rows while an older page loads (M15)
function OlderRows() {
  return (
    <div className="rr-more-rows" aria-hidden="true">
      {[[22, 70], [16, 48]].map(([a, b], i) => (
        <div key={i} className="rr-skel-row"><span className="rr-skel rr-skel-av" />
          <div className="rr-skel-lines"><span className="rr-skel" style={{ width: `${a}%` }} /><span className="rr-skel" style={{ width: `${b}%` }} /></div></div>
      ))}
    </div>
  )
}

/** Fill the room's message box (the intro's example); Composer listens for it. */
export function fillBox(code, text) {
  window.dispatchEvent(new CustomEvent('rr-fill', { detail: { code, text } }))
}

/** The empty room, and the top of a room whose oldest message is loaded. */
export function Intro({ room }) {
  const bots = (room.members || []).filter((m) => m.kind === 'bot')
  const ask = bots.length ? `@${bots[0].name} what can you do?` : ''
  return (
    <div className="rr-intro" data-testid="rr-intro">
      <div className="rr-intro-icon"><Hash size={24} /></div>
      <h2>This is the very beginning of <b>#{room.title}</b></h2>
      <p className="rr-intro-say">Everyone here sees every message. A Bot only wakes when someone types its name with @.</p>
      <div className="rr-intro-people">{(room.members || []).map((m) => <span key={m.id} className="rr-person"><Avatar m={m} size={18} />{m.name}</span>)}</div>
      {ask && <p className="rr-intro-say">Try: <button type="button" className="rr-intro-try" onClick={() => fillBox(room.code, ask)} data-testid="rr-intro-try"
        title="Put this in the message box">{ask}</button></p>}
    </div>
  )
}

function Text({ text, room, me }) {
  return (
    <div className="rr-text">{mentionParts(text, room).map((p, i) => (p.at
      ? <span key={i} className={`rr-at ${isMyAt(p.at, room, me) ? 'is-me' : ''}`}>{p.at}</span>
      : <span key={i}>{p.t}</span>))}</div>
  )
}

const shortTime = (ms) => timeLabel(ms).replace(/ [AP]M$/, '')

/** One row, `r` from chatView.layout: `{ m, day, unread, cont }`. Keys while the row has focus:
 *  R opens its thread, C copies its text. */
export function Message({ r, room, me, onThread, active }) {
  const { m, day, unread } = r
  const who = memberOf(room, m.by)
  const [copyState, copy] = useCopy(1200)
  const copied = copyState?.ok ? copyState.key : ''
  const failed = copyState && !copyState.ok ? copyState.key : ''
  const copyText = () => copy('text', m.text || '')
  const copyLink = () => copy('link', messageLink(window.location.href, room.code, m.id))
  const lit = mentionsMe(m, room, me)
  const cont = !startsBlock(r, lit)
  const onKey = (e) => {
    if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey) return
    const k = e.key.toLowerCase()
    if (k === 'r' && onThread) { e.preventDefault(); onThread(m.id) } else if (k === 'c') { e.preventDefault(); copyText() }
  }
  const when = new Date(m.ts).toISOString()
  return (
    <>
      {day && <div className="rr-day" role="separator" aria-label={day}><span>{day}</span></div>}
      {unread && <div className="rr-new" role="separator" aria-label="New messages" data-testid="rr-new-line"><span>New</span></div>}
      <div className={`rr-msg ${cont ? 'is-cont' : ''} ${active ? 'is-active' : ''} ${lit ? 'is-me' : ''}`} data-testid="rr-msg" data-cont={cont ? '1' : '0'}
        tabIndex={0} onKeyDown={onKey}>
        <div className="rr-gutter">{cont
          ? <time className="rr-hover-time" dateTime={when} title={fullTime(m.ts)}>{shortTime(m.ts)}</time>
          : <Avatar m={who} />}</div>
        <div className="rr-msg-body">
          {!cont && <div className="rr-msg-head"><b className="rr-name">{who.name}</b>
            {who.kind === 'bot' && <span className="rr-tag" title={botLine(who)} data-testid="rr-bot-tag">Bot</span>}
            <time className="rr-time" dateTime={when} title={fullTime(m.ts)}>{timeLabel(m.ts)}</time>
            {m.result && <span className="rr-result"><CircleCheck size={12} />Result</span>}
          </div>}
          <Text text={m.text} room={room} me={me} />
          {m.files?.length > 0 && <div className="rr-files">{m.files.map((f) => <FileCard key={f.url} f={f} />)}</div>}
          {onThread && m.replies > 0 && <button type="button" className="rr-replies" onClick={() => onThread(m.id)} data-testid="rr-replies">
            <MessageSquare size={14} aria-hidden="true" /><b>{m.replies} {m.replies === 1 ? 'reply' : 'replies'}</b>
            <span className="rr-replies-more">View thread<ChevronRight size={13} aria-hidden="true" /></span></button>}
        </div>
        <div className="rr-tools" role="toolbar" aria-label="Message actions">
          {onThread && <Tool label="Reply in thread" keys="R" onClick={() => onThread(m.id)} testid="rr-reply"><MessageSquare size={16} /></Tool>}
          <Tool label={copied === 'text' ? 'Copied' : failed === 'text' ? "Couldn't copy" : 'Copy text'} keys="C" onClick={copyText} testid="rr-copy">
            {copied === 'text' ? <Check size={16} className="rr-ok" /> : failed === 'text' ? <X size={16} className="rr-bad" /> : <Copy size={16} />}</Tool>
          <Tool label={copied === 'link' ? 'Link copied' : failed === 'link' ? "Couldn't copy" : 'Copy link'} onClick={copyLink} testid="rr-copy-link">
            {copied === 'link' ? <Check size={16} className="rr-ok" /> : failed === 'link' ? <X size={16} className="rr-bad" /> : <Link2 size={16} />}</Tool>
        </div>
      </div>
    </>
  )
}

// one hover-bar button with its tooltip (name and key)
function Tool({ label, keys, onClick, testid, children }) {
  return (
    <button type="button" className="rr-tool" aria-label={label} onClick={onClick} data-testid={testid} aria-keyshortcuts={keys}>
      {children}<span className="rr-tip" role="tooltip">{label}{keys && <kbd>{keys}</kbd>}</span>
    </button>
  )
}

function FileCard({ f }) {
  return (
    <a className="rr-file" href={f.url} target="_blank" rel="noreferrer" title={`Open ${f.name}`} data-testid="rr-file">
      <span className="rr-file-icon" aria-hidden="true"><FileText size={18} /></span>
      <span className="rr-file-meta"><b>{f.name}</b><span>{fileKind(f.name)} · Open in Kiro Files</span></span>
      <ExternalLink size={14} className="rr-file-go" aria-hidden="true" />
    </a>
  )
}
