// Pure helpers for the one-screen room page: threads and the progress line per task.
import { summary, taskCards } from './roomModel.js'

/** The thread under the message with seq `rootSeq` (thread ids are `T-<root seq>`), or null. */
export function threadOf(folded, rootSeq) {
  return folded?.threads?.get?.(`T-${rootSeq}`) || null
}

/** One row per task (an @ that gave work), newest move last: who asked whom, a short ask,
 *  where it stands, when it last moved, and whether a result is in. Built from the room's
 *  own rows, so nobody keeps it up to date by hand. */
export function progressRows(folded, nameOf) {
  const { cards } = taskCards(folded)
  const out = []
  for (const [seq, rows] of cards) {
    const m = folded.bySeq.get(seq)
    if (!m) continue
    const th = threadOf(folded, seq)
    for (const r of rows) {
      const updated = Math.max(m.ts, r.take?.ts || 0, r.result?.ts || 0, th?.last_ts || 0)
      out.push({
        id: r.assignment_id, root: seq, from: nameOf(r.from || m.by), to: nameOf(r.to),
        ask: summary(m.text, 60).text, state: r.state, label: r.label, tone: r.tone,
        updated, result: !!r.result,
      })
    }
  }
  return out.sort((a, b) => a.updated - b.updated)
}
