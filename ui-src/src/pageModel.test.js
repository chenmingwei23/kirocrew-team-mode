import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addLive, addOlder, bottom, canDown, countReplies, down, find, first, MAX_PAGES, olderCursor, PAGE, shown, up } from './pageModel.js'

test('a live reply bumps its root once', () => {
  let s = first([{ id: 'r', ts: 1, replies: 2 }], null)
  s = countReplies(s, [{ id: 'x', root: 'r' }])
  s = countReplies(s, [{ id: 'x', root: 'r' }, { id: 'y', root: 'gone' }])
  assert.equal(find(s, 'r').replies, 3)
})

const msgs = (from, to) => Array.from({ length: to - from }, (_, i) => ({ id: `m${from + i}`, ts: from + i, replies: 0 }))

test('scrolling up loads older pages and keeps at most MAX_PAGES in the DOM', () => {
  let s = first(msgs(950, 1000), 'c950')
  assert.equal(olderCursor(s), 'c950')
  for (let p = 950; p > 750; p -= PAGE) s = addOlder(s, msgs(p - PAGE, p), `c${p - PAGE}`)
  assert.equal(s.pages.length, 5)
  assert.equal(shown(s).length, MAX_PAGES * PAGE)
  assert.equal(shown(s)[0].id, 'm750')
  // back down: the window slides, the oldest page leaves the DOM
  while (canDown(s)) s = down(s)
  assert.deepEqual([shown(s)[0].id, shown(s).at(-1).id], ['m850', 'm999'])
  s = up(s)
  assert.equal(shown(s)[0].id, 'm800')
})

test('the last page has no cursor; an overlapping page drops duplicates', () => {
  let s = first(msgs(10, 20), 'c10')
  s = addOlder(s, msgs(0, 12), null)
  assert.equal(olderCursor(s), null)
  assert.equal(shown(s).length, 20)
})

test('live messages: follow at the bottom, count while scrolled up; a known id only refreshes', () => {
  let s = first(msgs(0, PAGE), 'c')
  s = addLive(s, [{ id: 'n1', ts: 100 }])
  assert.equal(s.pages.length, 2) // the newest page split at PAGE
  assert.equal(shown(s).at(-1).id, 'n1')
  s = addOlder(addOlder(s, msgs(-100, -50), 'c2'), msgs(-150, -100), 'c3')
  assert.equal(canDown(s), true)
  s = addLive(s, [{ id: 'n2', ts: 101 }, { id: 'm0', ts: 0, replies: 4 }])
  assert.equal(s.unseen, 1)
  assert.equal(s.pages.flatMap((p) => p.items).find((m) => m.id === 'm0').replies, 4)
  s = bottom(s)
  assert.deepEqual([s.unseen, shown(s).at(-1).id], [0, 'n2'])
})
