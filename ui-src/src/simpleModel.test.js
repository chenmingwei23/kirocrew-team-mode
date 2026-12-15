import test from 'node:test'
import assert from 'node:assert/strict'
import { botLine, cap, errorText, isBarRaiser, isWarnNote, notWokenLine, speaker, steps } from './simpleModel.js'

const room = {
  people: [{ id: 'owner', name: 'alice', you: true }, { id: 'peer:P-1', name: 'bob', you: false }],
  bots: [{ lead_id: 'L-1', name: 'Sage', owner: 'alice', mine: true }],
  invited: [],
}

test('people and Bots are told apart, and every Bot names its owner', () => {
  assert.deepEqual(speaker('owner', room), { kind: 'person', name: 'alice', you: true })
  assert.equal(speaker('peer:P-1', room).name, 'bob')
  assert.equal(speaker('peer:P-1', room).kind, 'person')
  const sage = speaker('L-1', room)
  assert.equal(sage.kind, 'bot')
  assert.equal(`${sage.name} · ${botLine(sage)}`, "Sage · Alice's Bot") // owner name starts with a capital
  assert.equal(cap('bob'), 'Bob')
  // a Bot that left the room still names its owner
  const leads = new Map([['L-2', { handle: 'Pike.bob', kind: 'remote', peer: 'P-1' }], ['L-3', { handle: 'Iris', kind: 'bot' }]])
  assert.deepEqual(speaker('L-2', room, leads, { 'peer:P-1': 'bob' }), { kind: 'bot', name: 'Pike', owner: 'bob', mine: false })
  assert.equal(speaker('L-3', room, leads).owner, 'alice')
  assert.equal(speaker('app', room).kind, 'app')
})

test('setup steps: invite and Bots decide what is next', () => {
  assert.deepEqual(steps({ invited: [], bots: [] }), { done: [true, false, false], next: 1, all: false })
  assert.equal(steps({ invited: [{ person: 'bob' }], bots: [{ mine: true }] }).all, true)
  // a local room needs no invite: made, then Bots
  assert.deepEqual(steps({ mode: 'local', invited: [], bots: [] }), { done: [true, false], next: 1, all: false })
  assert.equal(steps({ mode: 'local', invited: [], bots: [{ mine: true }] }).all, true)
})

test('warning lines and bar raiser lines are told apart; nothing says held back', () => {
  assert.equal(isWarnNote("A message from Pike (Bob's Bot) was blocked, because it wanted a Bot to read private files."), true)
  assert.equal(isWarnNote('The budget is used up, so the Bots stopped. The owner can add more.'), true)
  assert.equal(isWarnNote('Bar raiser: this is going somewhere. The Bots can go on.'), false)
  assert.equal(isBarRaiser('Bar raiser: this needs a person.'), true)
  assert.equal(notWokenLine({ why: 'only said thanks' }, '10:02'), 'Not woken: only said thanks · 10:02')
})

test('refusals read as one plain sentence', () => {
  assert.equal(errorText({ body: '{"status":"refused","reason":"need_name"}' }), 'Type your name first.')
  assert.equal(errorText({ message: 'boom' }), 'That did not work. Try again.')
})
