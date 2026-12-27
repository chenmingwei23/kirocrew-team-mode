// Pure helpers for the progress line (remote/ProgressRow.jsx): chip order and how many fit;
// and the "Sage is working…" line under the box (M13), both read from the room's board.
import { memberOf } from './remoteModel.js'

/** Names of the Bots the board says are working now, once each, in board order. */
export function workingBots(board, room) {
  const out = []
  for (const r of board?.rows || []) {
    if (r.state !== 'working') continue
    for (const id of r.to || []) {
      const m = memberOf(room, id)
      if (m.kind === 'bot' && !out.includes(m.name)) out.push(m.name)
    }
  }
  return out
}

/** "Sage is working…", "Sage and Pike are working…", "Sage, Pike and 1 more are working…" */
export function workingWords(names) {
  const n = names.length
  if (n === 1) return `${names[0]} is working…`
  if (n === 2) return `${names[0]} and ${names[1]} are working…`
  return `${names[0]}, ${names[1]} and ${n - 2} more are working…`
}

const RANK = { you: 0, work: 1, stopped: 1, wait: 2, open: 3, done: 4 }

/** Needs you, then Working, Waiting, Asked, Done; the board's own order inside each stage. */
export function orderChips(list) {
  return (list || []).map((c, i) => [c, i]).sort((a, b) => (RANK[a[0].stage] ?? 9) - (RANK[b[0].stage] ?? 9) || a[1] - b[1]).map(([c]) => c)
}

/**
 * How many chips fit in `room` px, given each chip's width, the gap between them, and the
 * width of the "+N more" chip that must fit too once any chip is left out. At least one shows.
 */
export function fitCount(widths, room, gap, moreW) {
  const n = widths.length
  const total = widths.reduce((s, w) => s + w, 0) + gap * Math.max(0, n - 1)
  if (total <= room) return n
  let used = 0
  for (let i = 0; i < n; i += 1) {
    const next = used + (i ? gap : 0) + widths[i]
    if (next + gap + moreW > room) return Math.max(1, i)
    used = next
  }
  return n
}
