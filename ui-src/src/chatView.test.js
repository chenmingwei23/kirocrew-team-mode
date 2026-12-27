import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  applyMention, botLine, composerKey, dayLabel, fileKind, firstUnreadId, fullTime, GROUP_MS, hue, initials, isMyAt, jumpLabel, layout,
  mentionAt, mentionNote, mentionOptions, mentionsMe, messageLink, readMessageLink, roomLabels, startsBlock,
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

test('a thread under its root: no day line for a reply on the root\'s day (R5)', () => {
  const r = [{ id: 'x', by: 'bob', ts: at(10, 0) }, { id: 'y', by: 'bob', ts: at(10, 1) }]
  assert.deepEqual(layout(r, { now: NOW, after: at(9, 0) }).map((x) => x.day), ['', ''])
  assert.deepEqual(layout(r, { now: NOW, after: at(9, 0, -1) }).map((x) => x.day), ['Today', ''])
  assert.equal(layout(r, { now: NOW }).map((x) => x.day)[0], 'Today')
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
  assert.deepEqual(mentionOptions(room, '').map((m) => m.name), ['Pike', 'Sage', 'bob']) // never me (ana)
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

test('grouping: one Bot id per block; a message that names me starts its own block', () => {
  const rows = layout([
    { id: '1', by: 'ana/sage', ts: at(9, 0) },
    { id: '2', by: 'bob/sage', ts: at(9, 1) }, // same name, other owner: new block
    { id: '3', by: 'bob/sage', ts: at(9, 2), text: 'hi @ana' },
    { id: '4', by: 'bob/sage', ts: at(9, 3) },
  ], { now: NOW })
  assert.deepEqual(rows.map((r) => r.cont), [false, false, true, true])
  const lit = rows.map((r) => mentionsMe(r.m, room, 'ana'))
  assert.deepEqual(rows.map((r, i) => startsBlock(r, lit[i])), [true, true, true, false])
})

test('@ pills, @ list notes, BOT tooltip, jump words and message links', () => {
  assert.equal(isMyAt('@ANA', room, 'ana'), true)
  assert.equal(isMyAt('@bob', room, 'ana'), false)
  assert.equal(isMyAt('@ana', room, 'nobody'), false)
  assert.deepEqual(room.members.map(mentionNote), ['you', 'person', "ana's Bot", "bob's Bot"])
  assert.equal(botLine(room.members[3]), "Pike · bob's Bot, from their crew")
  assert.equal(botLine(room.members[2]), "Sage · ana's Bot")
  assert.deepEqual([0, 1, 3].map(jumpLabel), ['Jump to latest', '1 new message', '3 new messages'])
  assert.equal(messageLink('http://h/apps/team-mode#old', 'K7Q-29M', 'cmt_1'), 'http://h/apps/team-mode#room=K7Q-29M&msg=cmt_1')
  assert.deepEqual(readMessageLink('#room=K7Q-29M&msg=cmt_1'), { room: 'K7Q-29M', msg: 'cmt_1' })
  assert.deepEqual(readMessageLink(new URL(messageLink('http://h/x', 'A B', 'c&d')).hash), { room: 'A B', msg: 'c&d' })
  assert.equal(readMessageLink('#other'), null)
  assert.equal(fullTime(new Date(2026, 11, 26, 23, 49).getTime()), 'Saturday, Dec 26, 11:49 PM')
})

test('box keys: arrows wrap in the @ list, Enter or Tab picks, Esc closes; else Enter sends', () => {
  const list = { open: true, pick: 0, count: 3 }
  assert.deepEqual(composerKey({ key: 'ArrowDown' }, list), { do: 'move', pick: 1 })
  assert.deepEqual(composerKey({ key: 'ArrowUp' }, list), { do: 'move', pick: 2 })
  assert.deepEqual(composerKey({ key: 'Enter' }, list), { do: 'choose' })
  assert.deepEqual(composerKey({ key: 'Tab' }, list), { do: 'choose' })
  assert.deepEqual(composerKey({ key: 'Escape' }, list), { do: 'close' })
  assert.deepEqual(composerKey({ key: 'Enter' }), { do: 'send' })
  assert.equal(composerKey({ key: 'Enter', shiftKey: true }), null) // new line
  assert.equal(composerKey({ key: 'Enter', isComposing: true }), null) // IME still composing
  assert.equal(composerKey({ key: 'Tab' }), null)
  assert.equal(composerKey({ key: 'ArrowDown' }, { open: true, count: 0 }), null) // empty list: keys act as usual
})
