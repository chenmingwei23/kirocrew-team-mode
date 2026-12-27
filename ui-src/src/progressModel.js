// Pure helpers for the progress line (remote/ProgressRow.jsx): chip order and how many fit.

const RANK = { you: 0, work: 1, wait: 2, open: 3, done: 4 }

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
