// Composer: the message box. Enter sends, Shift+Enter is a new line, @ opens a list of the
// room's people and Bots (arrows move, Enter or Tab picks, Esc closes). The box grows with its
// text, and a draft stays per room and thread while the page lives.
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AtSign, SendHorizontal } from 'lucide-react'
import { errorWords } from '../remoteModel.js'
import { applyMention, mentionAt, mentionOptions } from '../chatView.js'
import { Avatar } from './shared.jsx'

const drafts = new Map()

export default function Composer({ disabled, onSend, placeholder, room, draft }) {
  const [text, setTextRaw] = useState(() => drafts.get(draft) || '')
  const setText = (v) => setTextRaw((x) => { const n = typeof v === 'function' ? v(x) : v; drafts.set(draft, n); return n })
  const [err, setErr] = useState('')
  const [at, setAt] = useState(null) // the @ word under the caret
  const [pick, setPick] = useState(0)
  const box = useRef(null)
  const options = useMemo(() => (at ? mentionOptions(room, at.query) : []), [at, room])
  const open = !!at && options.length > 0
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
