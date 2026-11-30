import test from 'node:test'
import assert from 'node:assert/strict'
import { memoBody, memoError, memoModel, reasonOf, suggestedBy } from './roomMemo.js'

const room = { bots: [{ lead_id: 'L-1', name: 'Sage', owner: 'alice' }, { lead_id: 'L-2', name: 'Pike', owner: 'bob' }] }

test('the memo model reads both parts and the suggestions', () => {
  const m = memoModel({ dont: [{ item_id: 'MI-1', text: 'No Slack' }], decided: [], pending: [], editable: true,
    dont_used: 10, dont_tokens: 700 })
  assert.equal(m.empty, false)
  assert.equal(m.editable, true)
  assert.equal(m.dontFull, false)
  assert.equal(memoModel(null).empty, true)
  assert.equal(memoModel(undefined).editable, false) // a guest copy is read-only
  assert.equal(memoModel({ dont_used: 700, dont_tokens: 700 }).dontFull, true)
})

test('a suggestion says whose Bot made it, and when it came from another owner', () => {
  assert.equal(suggestedBy({ by: 'L-1', source: 'bot' }, room), "Sage (Alice's Bot)")
  assert.equal(suggestedBy({ by: 'L-1', source: 'secretary' }, room), "Sage's secretary (Alice's Bot)")
  assert.equal(suggestedBy({ by: 'L-2', outside: true }, room), "Pike (Bob's Bot, another owner)")
  assert.equal(suggestedBy({ by: 'L-9', by_name: 'Iris' }, room), 'Iris (Bot)')
})

test('each action sends only its own fields', () => {
  assert.deepEqual(memoBody('confirm', { proposal_id: 'MP-1', text: 'x' }), { action: 'confirm', proposal_id: 'MP-1' })
  assert.deepEqual(memoBody('dismiss', { proposal_id: 'MP-1' }), { action: 'dismiss', proposal_id: 'MP-1' })
  assert.deepEqual(memoBody('remove', { item_id: 'MI-1' }), { action: 'remove', item_id: 'MI-1' })
  assert.deepEqual(memoBody('add', { section: 'dont', text: '  No Slack ' }), { action: 'add', section: 'dont', text: 'No Slack' })
  assert.equal(memoBody('add', { section: 'other', text: 'x' }).section, 'decided')
  assert.throws(() => memoBody('approve_all'))
})

test('refusals read as plain words', () => {
  assert.match(memoError('dont_full'), /Remove a line/)
  assert.equal(memoError('something_else'), '')
  assert.equal(reasonOf({ body: '{"status":"refused","reason":"dont_full"}' }), 'dont_full')
  assert.equal(reasonOf(new Error('409 {"reason": "not_your_room"}')), 'not_your_room')
  assert.equal(reasonOf(null), '')
})
