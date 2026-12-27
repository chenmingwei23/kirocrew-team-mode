import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  applyMention, dayLabel, fileKind, firstUnreadId, GROUP_MS, hue, initials, layout, mentionAt, mentionOptions, mentionsMe, roomLabels,
} from './chatView.js'

const room = {
  members: [
    { id: 'ana', kind: 'person', name: 'ana', mine: true },
    { id: 'bob', kind: 'person', name: 'bob', mine: false },
    { id: 'ana/sage', kind: 'bot', name: 'Sage', owner: 'ana', mine: true },
    { id: 'bob/pike', kind: 'bot', name: 'Pike', owner: 'bob', mine: false },
  ],
}
const NOW = new Date(2026, 11, 27, 12, 0).getTime()
const at = (h, m, dayOff = 0) => new Date(2026, 11, 27 + dayOff, h, m).getTime()

test('one author close in time reads as one block; a new day, a thread or a file breaks it', () => {
  const rows = layout([
    { id: '1', by: 'ana', ts: at(9, 0, -1) },
    { id: '2', by: 'ana', ts: at(9, 1) }, // next day: new block, day line
    { id: '3', by: 'ana', ts: at(9, 2) }, // same author, 1 min: continuation
    { id: '4', by: 'ana', ts: at(9, 2) + GROUP_MS }, // 5 min later: new block
    { id: '5', by: 'bob', ts: at(9, 8), replies: 2 },
    { id: '6', by: 'bob', ts: at(9, 9) }, // after a message with replies: new block
    { id: '7', by: 'bob', ts: at(9, 9), files: [{ name: 'a.md', url: 'u' }] },
    { id: '8', by: 'bob', ts: at(9, 10) }, // after a file: new block
  ], { now: NOW })
  assert.deepEqual(rows.map((r) => r.cont), [false, false, true, false, false, false, true, false])
  assert.deepEqual(rows.map((r) => r.day), ['Yesterday', 'Today', '', '', '', '', '', ''])
})

test('the New line sits on the oldest unread message and breaks a block there', () => {
  const items = [{ id: 'a', by: 'bob', ts: at(10, 0) }, { id: 'b', by: 'bob', ts: at(10, 1) }, { id: 'c', by: 'bob', ts: at(10, 2) }]
  assert.equal(firstUnreadId(items, 2), 'b')
  assert.equal(firstUnreadId(items, 9), 'a')
  assert.equal(firstUnreadId(items, 0), null)
  const rows = layout(items, { firstUnread: 'b', now: NOW })
  assert.deepEqual(rows.map((r) => [r.unread, r.cont]), [[false, false], [true, false], [false, true]])
})

test('day labels: today, yesterday, then a date (with the year only when it differs)', () => {
  assert.equal(dayLabel(at(8, 0), NOW), 'Today')
  assert.equal(dayLabel(at(8, 0, -1), NOW), 'Yesterday')
  assert.equal(dayLabel(new Date(2026, 11, 21, 8).getTime(), NOW), 'Mon, Dec 21')
  assert.match(dayLabel(new Date(2025, 0, 3).getTime(), NOW), /2025/)
})

test('@ under the caret: only at a word start, not inside an email', () => {
  assert.deepEqual(mentionAt('hi @Pi', 6), { query: 'Pi', start: 3, end: 6 })
  assert.deepEqual(mentionAt('@', 1), { query: '', start: 0, end: 1 })
  assert.equal(mentionAt('mail ana@x.com', 14), null)
  assert.equal(mentionAt('hi @Pike done', 13), null) // caret after a space: no longer in the word
  assert.deepEqual(mentionAt('hi @Pike', 5), { query: 'P', start: 3, end: 8 }) // caret mid-word: the whole word goes
})

test('@ options: Bots first, then prefix matches; picking one replaces the word', () => {
  assert.deepEqual(mentionOptions(room, '').map((m) => m.name), ['Pike', 'Sage', 'ana', 'bob'])
  assert.deepEqual(mentionOptions(room, 'p').map((m) => m.name), ['Pike'])
  assert.deepEqual(mentionOptions(room, 'bo').map((m) => m.name), ['bob', 'Pike']) // a name match first, then bob's Bot
  const w = mentionAt('ask @si now', 7)
  assert.deepEqual(applyMention('ask @si now', w, room.members[2]), { text: 'ask @Sage now', caret: 10 })
})

test('a message lights up when someone else names me', () => {
  assert.equal(mentionsMe({ by: 'bob', text: 'hey @ana look' }, room, 'ana'), true)
  assert.equal(mentionsMe({ by: 'bob', text: 'hey @anabel' }, room, 'ana'), false)
  assert.equal(mentionsMe({ by: 'ana', text: '@ana note to self' }, room, 'ana'), false)
  assert.equal(mentionsMe({ by: 'bob/pike', text: 'x', mentions: ['ana'] }, room, 'ana'), true)
})

test('avatars, file kinds and repeated room titles', () => {
  assert.equal(initials('mingweic'), 'MI')
  assert.equal(initials('Ana Lopez'), 'AL')
  assert.equal(initials(''), '?')
  assert.equal(hue('bob'), hue('bob'))
  assert.ok(hue('bob') >= 0 && hue('bob') < 360)
  assert.equal(fileKind('price-list.md'), 'MD')
  assert.equal(fileKind('notes'), 'FILE')
  assert.deepEqual(roomLabels([{ code: 'A', title: 'x' }, { code: 'B', title: 'x' }, { code: 'C', title: 'y' }]), { A: 'A', B: 'B', C: '' })
})
