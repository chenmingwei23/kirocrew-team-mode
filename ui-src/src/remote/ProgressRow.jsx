// ProgressRow: one line, one chip per task, Needs you first. A chip opens its thread.
import { useMemo } from 'react'
import { CircleCheck } from 'lucide-react'
import { chips } from '../remoteModel.js'
import { timeLabel } from '../chatView.js'

export default function ProgressRow({ board, room, onOpen }) {
  const list = useMemo(() => chips(board, room), [board, room])
  if (!list.length) return null
  return (
    <div className="rr-progress" aria-label="Progress" data-testid="rr-progress">
      <span className="rr-progress-label">Tasks</span>
      {list.map((c) => (
        <button key={c.id} type="button" className={`rr-chip is-${c.stage}`} title={`${c.text} · ${timeLabel(c.ts)}`}
          onClick={() => onOpen(c.thread)} data-testid="rr-chip" data-stage={c.stage}>
          {c.stage === 'done' ? <CircleCheck size={13} aria-hidden="true" /> : <span className="rr-chip-dot" aria-hidden="true" />}
          <b>{c.label}</b><span className="rr-chip-text">{c.text}</span>
        </button>
      ))}
    </div>
  )
}
