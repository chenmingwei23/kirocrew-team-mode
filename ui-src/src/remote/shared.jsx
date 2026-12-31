// Small pieces every part of the room page uses: the app's API base, the poll, media and copy
// hooks, the avatar, and the loading rows.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Bot, Globe } from 'lucide-react'
import { whoLine } from '../remoteModel.js'
import { hue, initials } from '../chatView.js'
import { copyText } from '../copyText.js'

export const BASE = '/api/apps/team-mode'

export function usePoll(fn, ms, deps) {
  useEffect(() => {
    let live = true
    const tick = () => { if (live && !document.hidden) fn() }
    tick()
    const id = setInterval(tick, ms)
    return () => { live = false; clearInterval(id) }
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
}

export function useMedia(q) {
  const get = () => typeof window !== 'undefined' && !!window.matchMedia?.(q).matches
  const [on, setOn] = useState(get)
  useEffect(() => {
    const mq = window.matchMedia?.(q)
    if (!mq) return undefined
    const f = () => setOn(mq.matches)
    mq.addEventListener('change', f)
    return () => mq.removeEventListener('change', f)
  }, [q])
  return on
}

/** A person is coloured initials; a Bot a tinted tile with a Bot glyph; a Bot from the other
 *  person's crew carries a small globe. */
export function Avatar({ m, size = 36 }) {
  return (
    // a message avatar (36) takes its size from the CSS, so the narrow rule (32px) can win
    <span className="rr-av-wrap" title={whoLine(m)} style={size === 36 ? undefined : { '--av': `${size}px` }}>
      <span className={`rr-av ${m.kind === 'bot' ? 'is-bot' : 'is-person'}`} style={{ '--h': hue(m.id) }} aria-hidden="true">
        {m.kind === 'bot' ? <Bot size={Math.round(size * 0.5)} /> : initials(m.name)}</span>
      {m.kind === 'bot' && m.mine === false && size >= 24 && <span className="rr-theirs" role="img" aria-label={`From ${m.owner}'s crew`} data-testid="rr-theirs"><Globe size={9} /></span>}
    </span>
  )
}

/** A short note at the bottom of the room (D4): `[note, say]`; `say('Room code copied')`
 *  shows it for 2 s. Render `<Note text={note} />` once inside the room. */
export function useNote() {
  const [text, setText] = useState('')
  const timer = useRef(null)
  const say = useCallback((t) => {
    clearTimeout(timer.current)
    setText(t)
    timer.current = setTimeout(() => setText(''), 2000)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])
  return [text, say]
}
export function Note({ text }) {
  return <div className="rr-note-wrap" aria-live="polite">{text && <div className="rr-note" role="status" data-testid="rr-note">{text}</div>}</div>
}

export { copyText }

/** `[shown, copy]`: `copy(key, text)` copies (with the plain-http fallback) and resolves true
 *  or false; `shown` is `{ key, ok }` for `ms`, then null, so a button can show a check or a
 *  "Couldn't copy" for the right thing. */
export function useCopy(ms = 1500) {
  const [shown, setShown] = useState(null)
  const timer = useRef(null)
  const copy = useCallback(async (key, text) => {
    const ok = await copyText(text)
    clearTimeout(timer.current)
    setShown({ key, ok })
    timer.current = setTimeout(() => setShown(null), ms)
    return ok
  }, [ms])
  useEffect(() => () => clearTimeout(timer.current), [])
  return [shown, copy]
}

export function SkeletonRows() {
  return (
    <div className="rr-skel-list" aria-hidden="true">
      {[[68, 40], [52, 85], [74, 60]].map(([a, b], i) => (
        <div key={i} className="rr-skel-row"><span className="rr-skel rr-skel-av" />
          <div className="rr-skel-lines"><span className="rr-skel" style={{ width: `${a / 3}%` }} /><span className="rr-skel" style={{ width: `${b}%` }} /></div></div>
      ))}
    </div>
  )
}
