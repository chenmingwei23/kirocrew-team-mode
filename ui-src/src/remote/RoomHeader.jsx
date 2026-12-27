// RoomHeader: the room's name bar (name opens settings, members, room code, settings button),
// the banners under it (stopped, share step, waiting), and the settings menu.
import { useEffect, useRef, useState } from 'react'
import { Btn } from '@kirocrew/app-sdk/ui'
import { Check, ChevronDown, Copy, ExternalLink, Hash, PanelLeft, Plus, Settings as Gear, Square, X } from 'lucide-react'
import { errorWords, whoLine } from '../remoteModel.js'
import { Avatar, BASE } from './shared.jsx'

export default function RoomHeader({ room, stopped, api, reload, narrow, openRail }) {
  const [menu, setMenu] = useState(false)
  const [copied, setCopied] = useState(false)
  const copy = () => navigator.clipboard?.writeText(room.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }).catch(() => {})
  const where = room.transport === 'slack' ? 'Slack' : 'Kiro Files'
  return (
    <>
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
    </>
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
