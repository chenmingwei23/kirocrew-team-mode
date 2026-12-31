// RoomList: the left column. Rooms (a count when something new came in), New room and
// Join room. On narrow screens the page shows it as a drawer (`onClose` set).
import { useEffect, useMemo, useState } from 'react'
import { Btn, Input } from '@kirocrew/app-sdk/ui'
import { Hash, LogIn, MessageSquare, Plus, X } from 'lucide-react'
import { useBots } from '../useBots.js'
import { errorWords } from '../remoteModel.js'
import { roomRows, unreadText } from '../roomList.js'
import { BASE } from './shared.jsx'

export default function RoomList({ rooms, current, pick, api, reload, slack, onClose }) {
  const [form, setForm] = useState('') // '' | 'new' | 'join'
  const done = async (r) => { setForm(''); await reload(); if (r?.code) pick(r.code) }
  const labels = useMemo(() => roomRows(rooms), [rooms])
  // Esc closes the dialog wherever focus is (a disabled button drops focus to the page)
  useEffect(() => {
    if (!form) return undefined
    const k = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); setForm('') } }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [form])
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
      {form && <div className="rr-dialog-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) setForm('') }} data-testid="rr-dialog">
        <RoomForm key={form} kind={form} api={api} slack={slack} onDone={done} onClose={() => setForm('')} />
      </div>}
      <div className="rr-section">Rooms<span className="rr-section-n">{rooms.length}</span></div>
      <div className="rr-rooms">
        {rooms.map((r) => {
          const on = r.code === current
          const n = on ? '' : unreadText(r.unread)
          const { name, code } = labels[r.code] || { name: r.title, code: '' }
          return (
            <button key={r.code} type="button" className={`rr-room ${n ? 'is-unread' : ''}`} aria-current={on}
              onClick={() => pick(r.code)} data-testid="rr-room" title={`${r.title} · ${r.code}`}>
              <span className="rr-room-icon" aria-hidden="true">{r.transport === 'slack' ? <MessageSquare size={16} /> : <Hash size={16} />}</span>
              <span className="rr-room-name" data-testid="rr-room-name">{name}</span>
              {code && <span className="rr-room-code" data-testid="rr-room-code">{code}</span>}
              {n && <span className="rr-badge" role="img" aria-label={`${r.unread} new messages`} data-testid="rr-unread">{n}</span>}
            </button>
          )
        })}
        {!rooms.length && <div className="rr-rail-empty" data-testid="rr-rail-empty">
          <span className="rr-rail-empty-icon" aria-hidden="true"><Hash size={18} /></span>
          <b>No rooms yet</b>
          <span>A room is you and the people you share it with, each with their Bots.</span>
          <span className="rr-rail-empty-acts">
            <button type="button" className="rr-link" onClick={() => setForm('new')}>New room</button>
            <span aria-hidden="true">·</span>
            <button type="button" className="rr-link" onClick={() => setForm('join')}>Join room</button>
          </span>
        </div>}
      </div>
      <div className="rr-rail-foot rr-muted"><kbd>Alt</kbd> <kbd>↑</kbd> <kbd>↓</kbd> switch rooms</div>
    </nav>
  )
}

function RoomForm({ kind, api, slack, onDone, onClose }) {
  const { bots } = useBots(api)
  const [text, setText] = useState('')
  const [title, setTitle] = useState('')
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
        ? await api.post(`${BASE}/rooms`, { friend: text.trim(), bot, transport: via, ...(title.trim() ? { title: title.trim() } : {}) })
        : await api.post(`${BASE}/rooms/join`, { code: text.trim(), bot })
      onDone(r)
    } catch (ex) { setErr(errorWords(ex)) } finally { setBusy(false) }
  }
  return (
    <form className="rr-form" role="dialog" aria-modal="true" aria-label={isNew ? 'New room' : 'Join room'} onSubmit={go}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onClose() } }} data-testid={`rr-form-${kind}`}>
      <div className="rr-row rr-form-head"><b>{isNew ? 'New room' : 'Join room'}</b><span className="rr-spacer" />
        <button type="button" className="rr-icon is-sm" aria-label="Close" onClick={onClose}><X size={14} /></button></div>
      <span className="rr-form-hint">{isNew ? 'Start with one person; share it with more later.' : 'Paste the code you were sent.'}</span>
      {isNew && <label className="rr-field"><span>Room name <i>(optional)</i></span>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus maxLength={80}
          placeholder="Release notes" aria-label="Room name" data-testid="rr-form-title" /></label>}
      <label className={`rr-field ${err ? 'is-bad' : ''}`}><span>{isNew ? "Friend's alias" : 'Room code'}</span>
        <Input value={text} onChange={(e) => setText(e.target.value)} autoFocus={!isNew}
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
      {/* R8: Cancel and the main button bottom right; the main button names its result */}
      <div className="rr-form-acts">
        <Btn type="button" onClick={onClose} data-testid="rr-form-cancel">Cancel</Btn>
        <Btn primary type="submit" disabled={busy || !text.trim() || !bot} data-testid="rr-form-go">{isNew ? 'Create room' : 'Join room'}</Btn>
      </div>
    </form>
  )
}
