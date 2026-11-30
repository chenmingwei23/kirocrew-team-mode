// The room memo, pinned above the messages: what this room decided ("Decided") and what
// it ruled out ("Don't"). Every Bot reads it on each wake, after its owner's floor rules
// and the room's house rules (teamapp/memo.py). A Bot or its secretary may suggest a
// line; it counts only when the person who made the room presses Confirm.
//
// Mount it in SimpleApp.jsx RoomView, right under the room's header row:
//   <RoomMemo room={room} act={act} api={api} busy={busy} />
import { useState } from 'react'
import { Btn, Input } from '@kirocrew/app-sdk/ui'
import { Check, Pin, Plus, X } from 'lucide-react'
import { memoBody, memoError, memoModel, reasonOf, suggestedBy } from './roomMemo.js'

const BASE = '/api/apps/team-mode'

const CSS = `
.tmm { margin: 8px 0 4px; border: 1px solid var(--border); border-radius: var(--radius-md, 8px); padding: 8px 12px; background: var(--surface-subtle, transparent); font-size: 13px; }
.tmm-head { display: flex; align-items: center; gap: 6px; font-weight: 600; }
.tmm-head .tm-spacer { flex: 1; }
.tmm-part { margin-top: 6px; }
.tmm-part-title { font-size: 12px; font-weight: 600; color: var(--muted); text-transform: none; margin-bottom: 2px; }
.tmm-part.is-dont .tmm-part-title { color: var(--warn-text, var(--warn)); }
.tmm-line { display: flex; align-items: flex-start; gap: 6px; line-height: 1.4; padding: 1px 0; }
.tmm-line > span { flex: 1; }
.tmm-x { background: none; border: 0; padding: 2px; color: var(--muted); cursor: pointer; border-radius: 4px; }
.tmm-x:hover { color: var(--fg); background: var(--hover, rgba(127,127,127,.12)); }
.tmm-sugg { margin-top: 8px; border-top: 1px dashed var(--border); padding-top: 6px; }
.tmm-sugg-line { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 3px 0; }
.tmm-sugg-line > .tmm-sugg-text { flex: 1; min-width: 160px; }
.tmm-tag { font-size: 11px; padding: 0 6px; border-radius: 999px; border: 1px solid var(--border); color: var(--muted); }
.tmm-tag.is-dont { color: var(--warn-text, var(--warn)); border-color: color-mix(in srgb, var(--warn) 45%, transparent); }
.tmm-by { font-size: 12px; color: var(--muted); }
.tmm-add { display: flex; gap: 6px; align-items: center; margin-top: 8px; flex-wrap: wrap; }
.tmm-add select { font: inherit; padding: 4px 6px; border-radius: 6px; border: 1px solid var(--border); background: transparent; color: inherit; }
.tmm-add > div:nth-child(2) { flex: 1; min-width: 180px; }
.tmm-hint { color: var(--muted); font-size: 12px; }
`

function Line({ it, editable, busy, onRemove }) {
  return (
    <div className="tmm-line" data-testid="tmm-line">
      <span>{it.withheld ? `(withheld: ${it.withheld})` : it.text}</span>
      {editable && <button type="button" className="tmm-x" aria-label={`Remove: ${it.text}`} disabled={busy}
        onClick={() => onRemove(it)}><X size={13} /></button>}
    </div>
  )
}

export default function RoomMemo({ room, act, api, busy }) {
  const m = memoModel(room?.memo)
  const [adding, setAdding] = useState(false)
  const [section, setSection] = useState('dont')
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  if (!room?.memo) return null
  // a refusal also shows here in its own words (the page's toast only knows its own list)
  const send = (action, arg, ok) => act(async () => {
    setErr('')
    try {
      return await api.post(`${BASE}/simple/rooms/${room.id}/memo`, memoBody(action, arg))
    } catch (e) {
      setErr(memoError(reasonOf(e)))
      throw e
    }
  }, ok)
  const add = async () => {
    if (await send('add', { section, text }, 'Pinned')) { setText(''); setAdding(false) }
  }
  const host = room.host_name ? `${room.host_name.charAt(0).toUpperCase()}${room.host_name.slice(1)}` : 'the room maker'
  return (
    <section className="tmm" data-testid="tmm" aria-label="Room memo">
      <style>{CSS}</style>
      <div className="tmm-head">
        <Pin size={14} /> Room memo
        <span className="tm-spacer" />
        {m.editable && !adding && <Btn onClick={() => setAdding(true)} data-testid="tmm-add-open"><Plus size={13} />Pin a line</Btn>}
      </div>
      {m.empty && !adding && (
        <div className="tmm-hint">Nothing pinned yet. Bots read this on every wake.</div>
      )}
      {m.dont.length > 0 && (
        <div className="tmm-part is-dont" data-testid="tmm-dont">
          <div className="tmm-part-title">Don't</div>
          {m.dont.map((it) => <Line key={it.item_id} it={it} editable={m.editable} busy={busy}
            onRemove={(x) => send('remove', x, 'Removed')} />)}
        </div>
      )}
      {m.decided.length > 0 && (
        <div className="tmm-part" data-testid="tmm-decided">
          <div className="tmm-part-title">Decided</div>
          {m.decided.map((it) => <Line key={it.item_id} it={it} editable={m.editable} busy={busy}
            onRemove={(x) => send('remove', x, 'Removed')} />)}
        </div>
      )}
      {m.pending.length > 0 && (
        <div className="tmm-sugg" data-testid="tmm-suggestions">
          <div className="tmm-part-title">
            {m.editable ? 'Suggested. Nothing counts until you confirm.' : `Suggested. Waiting for ${host} to confirm.`}
          </div>
          {m.pending.map((p) => (
            <div key={p.proposal_id} className="tmm-sugg-line" data-testid="tmm-suggestion">
              <span className={`tmm-tag${p.section === 'dont' ? ' is-dont' : ''}`}>{p.section === 'dont' ? "Don't" : 'Decided'}</span>
              <span className="tmm-sugg-text">{p.text} <span className="tmm-by">by {suggestedBy(p, room)}</span></span>
              {m.editable && <>
                <Btn primary disabled={busy || (p.section === 'dont' && m.dontFull)} data-testid="tmm-confirm"
                  onClick={() => send('confirm', p, 'Pinned')}><Check size={13} />Confirm</Btn>
                <Btn disabled={busy} data-testid="tmm-dismiss" onClick={() => send('dismiss', p, 'Dismissed')}>Dismiss</Btn>
              </>}
            </div>
          ))}
        </div>
      )}
      {adding && (
        <div className="tmm-add" data-testid="tmm-add">
          <select aria-label="Part" value={section} onChange={(e) => setSection(e.target.value)}>
            <option value="dont">Don't</option>
            <option value="decided">Decided</option>
          </select>
          <Input value={text} maxLength={m.max} placeholder={section === 'dont' ? 'e.g. Do not use Slack' : 'e.g. Ship on Tuesday'}
            aria-label="Memo line" onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && text.trim()) add() }} />
          <Btn primary disabled={busy || !text.trim() || (section === 'dont' && m.dontFull)} onClick={add} data-testid="tmm-add-save">Pin</Btn>
          <Btn onClick={() => { setAdding(false); setText('') }}>Cancel</Btn>
        </div>
      )}
      {err ? <div className="tmm-hint" role="status">{err}</div>
        : m.editable && m.dontFull && <div className="tmm-hint">{memoError('dont_full')}</div>}
    </section>
  )
}
