// ProgressRow: one line of task chips, Needs you first, then Working, Waiting, Asked, Done.
// A chip opens its thread. Chips that do not fit fold into "+N more", which opens a list
// upward. Only the stage word is coloured; Needs you alone gets a coloured edge (B1).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronUp, CircleCheck } from 'lucide-react'
import { chips } from '../remoteModel.js'
import { timeLabel } from '../chatView.js'
import { fitCount, orderChips } from '../progressModel.js'

const GAP = 6
const MORE_W = 84

function Chip({ c, onOpen, row, ruler }) {
  return (
    <button type="button" className={`rr-chip is-${c.stage} ${row ? 'is-row' : ''}`} title={ruler ? undefined : `${c.text} · ${timeLabel(c.ts)}`}
      onClick={() => onOpen(c.thread)} data-testid={ruler ? undefined : 'rr-chip'} data-stage={c.stage} tabIndex={ruler ? -1 : undefined}>
      {c.stage === 'done' ? <CircleCheck size={13} aria-hidden="true" /> : <span className="rr-chip-dot" aria-hidden="true" />}
      <b>{c.label}</b><span className="rr-chip-text">{c.text}</span>
    </button>
  )
}

export default function ProgressRow({ board, room, onOpen, halted }) {
  // R1: while Bots are stopped nobody is working, whatever the board still says
  const list = useMemo(() => orderChips(chips(board, room)).map((c) => (halted && c.stage === 'work' ? { ...c, stage: 'stopped', label: 'Stopped' } : c)),
    [board, room, halted])
  const line = useRef(null)
  const ruler = useRef(null)
  const [fit, setFit] = useState(list.length)
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  // measure every chip once in a hidden copy, then show as many as the line holds
  useLayoutEffect(() => {
    const el = line.current
    const r = ruler.current
    if (!el || !r) return undefined
    const measure = () => {
      const label = el.querySelector('.rr-progress-label')
      const cs = getComputedStyle(el)
      const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight)
      const room = el.clientWidth - pad - (label ? label.offsetWidth + GAP + 4 : 0)
      const widths = [...r.children].map((c) => c.offsetWidth)
      setFit(fitCount(widths, room, GAP, MORE_W))
    }
    measure()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [list])
  useEffect(() => {
    if (!open) return undefined
    const k = (e) => { if (e.key === 'Escape') { e.preventDefault(); setOpen(false) } }
    const out = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false) }
    window.addEventListener('keydown', k)
    window.addEventListener('mousedown', out)
    return () => { window.removeEventListener('keydown', k); window.removeEventListener('mousedown', out) }
  }, [open])
  if (!list.length) return null
  const shown = list.slice(0, fit)
  const rest = list.slice(fit)
  const pick = (t) => { setOpen(false); onOpen(t) }
  return (
    <div className="rr-progress" ref={line} aria-label="Progress" data-testid="rr-progress">
      <span className="rr-progress-label">Tasks</span>
      {shown.map((c) => <Chip key={c.id} c={c} onOpen={pick} />)}
      {rest.length > 0 && <div className="rr-more-wrap" ref={box}>
        <button type="button" className="rr-chip is-more" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(!open)} data-testid="rr-chip-more">
          <b>+{rest.length} more</b><ChevronUp size={13} aria-hidden="true" /></button>
        {open && <div className="rr-more-list" role="menu" aria-label="More tasks" data-testid="rr-chip-list">
          {rest.map((c) => <Chip key={c.id} c={c} onOpen={pick} row />)}</div>}
      </div>}
      <div className="rr-progress-ruler" ref={ruler} aria-hidden="true">{list.map((c) => <Chip key={c.id} c={c} onOpen={() => {}} ruler />)}</div>
    </div>
  )
}
