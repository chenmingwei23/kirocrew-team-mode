// MessageList: a scrolled, paged list of messages (the room or a thread) and one message row.
// Rows are grouped (one author close in time shows one name), with day lines, a "New" line,
// hover actions, file cards and the thread link.
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, Check, CircleCheck, Copy, ExternalLink, FileText, Hash, MessageSquare } from 'lucide-react'
import { memberOf, mentionParts } from '../remoteModel.js'
import { fileKind, layout, mentionsMe, timeLabel } from '../chatView.js'
import { bottom, canDown, canUp, down, olderCursor, shown, up } from '../pageModel.js'
import { Avatar, SkeletonRows } from './shared.jsx'

// A scrolled list that renders only its window of pages (pageModel.js). Near the top it moves
// the window up, loading an older page when none is held; near the bottom it moves it down.
// The message at the top of the view stays put while pages come and go above or below it.
const EDGE = 400
export default function MessageList({ paged, row, testid, empty: none, hide, newLine = null }) {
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

/** The empty room, and the top of a room whose oldest message is loaded. */
export function Intro({ room }) {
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

function Text({ text, room }) {
  return <div className="rr-text">{mentionParts(text, room).map((p, i) => (p.at ? <span key={i} className="rr-at">{p.at}</span> : <span key={i}>{p.t}</span>))}</div>
}

/** One row, `r` from chatView.layout: `{ m, day, unread, cont }`. */
export function Message({ r, room, me, onThread, active }) {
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
