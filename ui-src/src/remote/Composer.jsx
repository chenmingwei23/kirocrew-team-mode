// Composer: the message box. Enter sends, Shift+Enter is a new line, @ opens a list of the
// room's people and Bots (arrows move, Enter or Tab picks, Esc closes). The box grows with its
// text up to 40% of the window, and a draft stays per room and thread while the page lives.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AtSign, RotateCw, SendHorizontal } from 'lucide-react'
import { errorWords } from '../remoteModel.js'
import { applyMention, composerKey, draftKey, mentionAt, mentionNote, mentionOptions } from '../chatView.js'
import { workingWords } from '../progressModel.js'
import { Avatar } from './shared.jsx'

const drafts = new Map()

export default function Composer({ disabled, onSend, placeholder, room, draft, working }) {
  const [text, setTextRaw] = useState(() => drafts.get(draft) || '')
  const setText = (v) => setTextRaw((x) => { const n = typeof v === 'function' ? v(x) : v; drafts.set(draft, n); return n })
  const [err, setErr] = useState(null) // { words, text }: the last send that failed
  const [at, setAt] = useState(null) // the @ word under the caret
  const [pick, setPick] = useState(0)
  const box = useRef(null)
  const options = useMemo(() => (at ? mentionOptions(room, at.query) : []), [at, room])
  const open = !!at && options.length > 0
  // where the caret goes after a programmatic change (an @ pick, the @ button, the intro example);
  // set in the same commit as the text, so a key typed right after lands at the caret
  const caretTo = useRef(null)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    if (caretTo.current != null) { el.focus(); el.setSelectionRange(caretTo.current, caretTo.current); caretTo.current = null }
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, Math.round(window.innerHeight * 0.4))}px`
  }, [text])
  // keep the picked @ row in view when the arrows move past the list's edge
  useEffect(() => {
    if (open) document.getElementById(`${listId}-${pick}`)?.scrollIntoView?.({ block: 'nearest' })
  }) // eslint-disable-line react-hooks/exhaustive-deps
  // the room's intro example ("Try: @Sage what can you do?") lands in the room's own box
  useEffect(() => {
    const f = (e) => {
      if (disabled || draft !== draftKey(e.detail?.code)) return
      caretTo.current = e.detail.text.length
      setText(e.detail.text)
    }
    window.addEventListener('rr-fill', f)
    return () => window.removeEventListener('rr-fill', f)
  }, [draft, disabled]) // eslint-disable-line react-hooks/exhaustive-deps
  const look = (el) => { setAt(mentionAt(el.value, el.selectionStart ?? el.value.length)); setPick(0) }
  const choose = (mem) => {
    if (!at) return
    const r = applyMention(text, at, mem)
    caretTo.current = r.caret
    setText(r.text); setAt(null)
  }
  const send = async (t) => {
    if (!t || disabled) return
    setErr(null); setAt(null)
    try { await onSend(t) } catch (e) { setText((x) => x || t); setErr({ words: errorWords(e), text: t }) }
  }
  const go = () => { const t = text.trim(); if (!t || disabled) return; setText(''); send(t) }
  // Retry sends the failed text again, when the box still holds it (nothing typed over it)
  const retry = () => { if (err && text.trim() === err.text) { setText(''); send(err.text) } else go() }
  const startAt = () => {
    const el = box.current
    if (!el) return
    const c = el.selectionStart ?? text.length
    const pre = c > 0 && !/\s/.test(text[c - 1]) ? ' @' : '@'
    const n = text.slice(0, c) + pre + text.slice(c)
    const p = c + pre.length
    caretTo.current = p
    setText(n); setAt(mentionAt(n, p)); setPick(0)
  }
  const onKey = (e) => {
    const k = composerKey({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing }, { open, pick, count: options.length })
    if (!k) return
    e.preventDefault()
    if (k.do === 'move') setPick(k.pick)
    else if (k.do === 'choose') choose(options[pick])
    else if (k.do === 'close') { e.stopPropagation(); setAt(null) } else if (k.do === 'send') go()
  }
  const listId = `rr-at-${draft.replace(/[^\w-]/g, '_')}`
  const has = !!text.trim()
  return (
    <div className="rr-composer">
      {err && <div className="rr-send-err" role="alert" data-testid="rr-send-err">
        {/* R7: two words; the reason sits in the tooltip and is read out by screen readers */}
        <span title={err.words || undefined}>Not sent</span><span className="rr-sr">{err.words}</span><span aria-hidden="true">·</span>
        <button type="button" className="rr-retry" onClick={retry} data-testid="rr-retry"><RotateCw size={12} aria-hidden="true" />Retry</button></div>}
      <div className={`rr-box ${disabled ? 'is-off' : ''} ${has ? 'has-text' : 'is-empty'}`}>
        {open && <ul className="rr-at-list" role="listbox" id={listId} aria-label="People and Bots" data-testid="rr-at-list">
          {options.map((m, i) => (
            <li key={m.id} id={`${listId}-${i}`} role="option" aria-selected={i === pick} className={`rr-at-opt ${i === pick ? 'is-on' : ''}`}
              onMouseDown={(e) => { e.preventDefault(); choose(m) }} onMouseEnter={() => setPick(i)} data-testid="rr-at-opt">
              <Avatar m={m} size={24} /><b>{m.name}</b><span className="rr-at-note">{mentionNote(m)}</span>
            </li>
          ))}
        </ul>}
        <textarea ref={box} rows={2} value={text} disabled={disabled} placeholder={disabled ? 'This room is closed.' : placeholder}
          aria-label="Message" data-testid="rr-input" role="combobox" aria-expanded={open} aria-controls={open ? listId : undefined}
          aria-autocomplete="list" aria-activedescendant={open ? `${listId}-${pick}` : undefined}
          onChange={(e) => { setText(e.target.value); look(e.target) }} onKeyDown={onKey}
          onKeyUp={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') look(e.target) }}
          onClick={(e) => look(e.target)} onBlur={() => setAt(null)} />
        <div className="rr-box-bar">
          <button type="button" className="rr-box-btn" title="Mention a person or Bot" aria-label="Mention a person or Bot" disabled={disabled}
            onMouseDown={(e) => e.preventDefault()} onClick={startAt} data-testid="rr-at-btn"><AtSign size={16} /></button>
          <span className="rr-box-hint" data-testid="rr-box-hint"><kbd>Enter</kbd> to send · <kbd>Shift</kbd> + <kbd>Enter</kbd> new line</span>
          <span className="rr-spacer" />
          <button type="button" className="rr-send" aria-label="Send" title="Send (Enter)" disabled={disabled || !has} onClick={go} data-testid="rr-send">
            <SendHorizontal size={16} /></button>
        </div>
      </div>
      {/* M13: which Bots are working on this room's messages right now (from the board) */}
      <div className="rr-working" aria-live="polite" data-testid="rr-working">
        {working?.length > 0 && <><span className="rr-dots" aria-hidden="true"><i /><i /><i /></span>
          {workingWords(working)}</>}
      </div>
    </div>
  )
}

