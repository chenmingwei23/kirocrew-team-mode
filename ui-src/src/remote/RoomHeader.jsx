// RoomHeader: the room's name bar (name opens settings, members, room code, settings button),
// the banners under it (stopped, share step, waiting), and the settings menu.
import { useEffect, useRef, useState } from 'react'
import { Btn } from '@kirocrew/app-sdk/ui'
import { Check, ChevronDown, Copy, ExternalLink, Hash, Menu, Plus, Settings as Gear, Square, X } from 'lucide-react'
import { errorWords, whoLine } from '../remoteModel.js'
import { Avatar, BASE, copyText, useCopy } from './shared.jsx'

// H1: `#` name ⌄, a base pill, then members (3 faces + count), the room code, the gear.
// H2: the code button copies, its icon turns into a check for 1.5 s and a note says so.
// H3: a stopped room says so under the bar, with Resume at the end.
export default function RoomHeader({ room, stopped, api, reload, narrow, openRail, say }) {
  const [menu, setMenu] = useState(false)
  const [shown, copyIt] = useCopy()
  const copied = shown?.ok === true
  const [busy, setBusy] = useState(false)
  const copy = () => copyIt('code', room.code)
    .then((ok) => say?.(ok ? 'Room code copied' : `Couldn't copy. The room code is ${room.code}`))
  const resume = async () => {
    setBusy(true)
    try { await api.post(`${BASE}/resume`, {}); await reload() } catch (e) { say?.(errorWords(e)) } finally { setBusy(false) }
  }
  const where = room.transport === 'slack' ? 'Slack' : 'Kiro Files'
  return (
    <>
      <header className="rr-head">
        {narrow && <button type="button" className="rr-icon" aria-label="Rooms" title="Rooms" onClick={openRail} data-testid="rr-rail-open"><Menu size={17} /></button>}
        <button type="button" className="rr-title" aria-expanded={menu} aria-haspopup="dialog" onClick={() => setMenu(!menu)} data-testid="rr-title"
          title={`${room.title} · room settings`}>
          <Hash size={17} className="rr-title-hash" aria-hidden="true" /><span className="rr-title-text">{room.title}</span><ChevronDown size={15} className="rr-title-chev" /></button>
        {!narrow && <span className="rr-where" title={`This room lives in ${where}`}>{where}</span>}
        <span className="rr-spacer" />
        <Heads room={room} onClick={() => setMenu(true)} />
        <button type="button" className="rr-code" onClick={copy} title={`Room code ${room.code}: copy it and send it to your friend`}
          aria-label={`Copy the room code ${room.code}`} data-testid="rr-code">
          {!narrow && <b>{room.code}</b>}{copied ? <Check size={14} className="rr-ok" /> : <Copy size={14} />}</button>
        <button type="button" className="rr-icon" aria-label="Room settings" title="Room settings" aria-expanded={menu} onClick={() => setMenu(!menu)}><Gear size={17} /></button>
      </header>
      {menu && <Settings room={room} stopped={stopped} api={api} reload={reload} onClose={() => setMenu(false)} />}
      {(stopped || room.stopped_by) && <div className="rr-banner is-stop" role="status" data-testid="rr-stopped">
        <Square size={14} aria-hidden="true" /><b>{room.stopped_by ? `${room.stopped_by} stopped all Bots in this room.` : 'All Bots in this room are stopped.'}</b>
        <span className="rr-banner-sub">Messages still reach people.</span><span className="rr-spacer" />
        {stopped && <button type="button" className="rr-banner-btn" disabled={busy} onClick={resume} data-testid="rr-banner-resume">Resume</button>}</div>}
      {room.state === 'waiting_share' && <ShareStep room={room} say={say} />}
      {room.state === 'waiting_friend' && <div className="rr-banner is-quiet" data-testid="rr-waiting">
        {room.transport === 'slack' ? `Waiting for ${room.friend} to join.` : 'Shared. Waiting for someone to join with the room code.'}</div>}
    </>
  )
}

function Heads({ room, onClick }) {
  const all = room.members || []
  return (
    <button type="button" className="rr-heads" onClick={onClick} title={all.map(whoLine).join('\n')} aria-label={`${all.length} members`} data-testid="rr-heads">
      <span className="rr-heads-stack">{all.slice(0, 3).map((m) => <Avatar key={m.id} m={m} size={24} />)}</span>
      <span className="rr-heads-n">{all.length}</span>
    </button>
  )
}

// The host's one step after New room: share the document in Kiro Files. Kiro Files asks a
// person to confirm a share, so the page links there and never shares by itself.
// R2: one sentence, the link, and the terminal command behind a small Copy button (its words
// in the tooltip), so nobody has to read a command line to get going.
function ShareStep({ room, say }) {
  const where = room.transport === 'slack' ? 'Slack' : 'Kiro Files'
  const copy = () => copyText(room.share_command)
    .then((ok) => say?.(ok ? 'Share command copied' : "Couldn't copy. Hover the button to see the command"))
  return (
    <div className="rr-banner is-warn" data-testid="rr-share">
      <span>Share this room with <b>{room.friend}</b> in {where}{room.transport === 'slack' ? '' : ' (and anyone else, or a group, as Editor)'}, then send them the room code.</span>
      <span className="rr-spacer" />
      {room.doc_url && <a className="rr-link" href={room.doc_url} target="_blank" rel="noreferrer">Open in {where} <ExternalLink size={12} /></a>}
      {room.share_command && <button type="button" className="rr-banner-btn is-quiet" onClick={copy} title={room.share_command}
        aria-label="Copy the share command for a terminal" data-testid="rr-share-copy"><Copy size={12} />Copy command</button>}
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
  const [sure, setSure] = useState(false)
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
      {/* D3: no switch that is not built yet; the row shows once the app says it is ready */}
      {room.wake_filter?.ready && <label className="rr-row rr-off" data-testid="rr-wake">
        <input type="checkbox" checked={!!room.wake_filter?.on} readOnly />Check before waking a Bot</label>}
      <div className="rr-menu-sec" data-testid="rr-budget">
        <div className="rr-row"><span>Budget <b>{tokens(b.used)}</b> / {tokens(b.cap)} tokens</span><span className="rr-spacer" />
          <Btn disabled={busy} onClick={() => settings({ add_budget: true })} data-testid="rr-add-budget"><Plus size={12} />Add budget</Btn></div>
        <div className="rr-meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Budget used"><span style={{ width: `${pct}%` }} /></div>
      </div>
      {err && <div className="rr-err" role="alert">{err}</div>}
      {!room.host && room.state !== 'removed' && <div className="rr-row"><span className="rr-spacer" /><Btn disabled={busy}
        onClick={() => run(() => api.post(`${BASE}/rooms/${encodeURIComponent(room.code)}/leave`, {}))} data-testid="rr-leave">Leave room</Btn></div>}
      {/* D3: Stop all Bots last, behind a line, and it asks once more before it stops */}
      <div className="rr-menu-foot">
        {stopped
          ? <Btn disabled={busy} onClick={() => run(() => api.post(`${BASE}/resume`, {}))} data-testid="rr-resume">Resume all Bots</Btn>
          : !sure
            ? <button type="button" className="rr-stop-btn" disabled={busy} onClick={() => setSure(true)} data-testid="rr-stop"><Square size={12} />Stop all Bots</button>
            : <div className="rr-confirm" role="group" aria-label="Confirm stop">
              <span>Stop every Bot in every room? Nobody's Bot wakes until someone resumes.</span>
              <div className="rr-row"><span className="rr-spacer" />
                <Btn disabled={busy} onClick={() => setSure(false)} data-testid="rr-stop-cancel">Cancel</Btn>
                <Btn danger disabled={busy} autoFocus onClick={() => run(() => api.post(`${BASE}/stop`, {})).then(() => setSure(false))} data-testid="rr-stop-confirm">
                  <Square size={12} />Stop all Bots</Btn></div>
            </div>}
      </div>
    </div>
  )
}
