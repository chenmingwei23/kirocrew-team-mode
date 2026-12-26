import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chips, errorWords, memberOf, mentionParts, mergeMessages, repliesOf, roots } from './remoteModel.js'

const room = {
  members: [
    { id: 'mingweic', kind: 'person', name: 'mingweic', mine: true },
    { id: 'mingweic/sage', kind: 'bot', name: 'Sage', owner: 'mingweic', mine: true },
    { id: 'zejiangg/pike', kind: 'bot', name: 'Pike', owner: 'zejiangg', mine: false },
  ],
}

test('a newer copy of a message replaces the old one, oldest first', () => {
  // every message is top level; `thread` names the topic's first message (itself on the root)
  const a = [{ id: 'a', ts: 1, text: 'x', thread: 'a' }, { id: 'b', ts: 2, thread: 'a' }]
  const out = mergeMessages(a, [{ id: 'a', ts: 1, text: 'y', thread: 'a' }, { id: 'c', ts: 3 }, { id: 'd', ts: 4, thread: 'a' }])
  assert.deepEqual(out.map((m) => m.id), ['a', 'b', 'c', 'd'])
  assert.equal(out[0].text, 'y')
  assert.deepEqual(roots(out).map((m) => [m.id, m.replies]), [['a', 2], ['c', 0]])
  assert.deepEqual(repliesOf(out, 'a').map((m) => m.id), ['b', 'd'])
})

test('chips: Needs you first, then each task in its words', () => {
  const board = {
    needs_you: [{ id: 'n1', text: 'Spend $200? [ASK HUMAN]', by: 'zejiangg/pike', ts: 5 }],
    rows: [
      { id: 'r1', ask: 'price list', to: ['zejiangg/pike'], state: 'working', updated: 4 },
      { id: 'r2', ask: 'notes', to: ['mingweic/sage'], state: 'waiting', waiting_on: 'zejiangg/pike', updated: 3 },
      { id: 'r3', ask: 'ship', to: ['zejiangg/pike'], state: 'done', updated: 2 },
      { id: 'r4', ask: 'new', to: ['zejiangg/pike'], state: 'open', updated: 1 },
    ],
  }
  assert.deepEqual(chips(board, room).map((c) => [c.stage, c.label]), [
    ['you', 'Needs you'], ['work', 'Pike working'], ['wait', 'Waiting on Pike'], ['done', 'Done'], ['open', 'Asked Pike'],
  ])
})

test('a Bot that left still gets a name; refusals read as words', () => {
  assert.deepEqual([memberOf(room, 'zejiangg/iris').name, memberOf(room, 'zejiangg/iris').mine], ['iris', false])
  assert.equal(errorWords({ body: '{"status":"refused","reason":"bad_code"}' }), 'A room code looks like K7Q-29M.')
  assert.equal(errorWords({ body: { reason: 'x', advice: 'Do this.' } }), 'Do this.')
})

test('only @names in the room light up', () => {
  assert.deepEqual(mentionParts('hi @Pike and @bob', room), [{ t: 'hi ' }, { at: '@Pike' }, { t: ' and @bob' }])
})
