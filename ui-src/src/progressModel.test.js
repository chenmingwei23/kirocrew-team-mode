import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fitCount, orderChips } from './progressModel.js'

test('chips: Needs you, Working, Waiting, Asked, Done; board order kept inside a stage', () => {
  const list = [{ id: 'd', stage: 'done' }, { id: 'w1', stage: 'wait' }, { id: 'y', stage: 'you' }, { id: 'k', stage: 'work' },
    { id: 'o', stage: 'open' }, { id: 'w2', stage: 'wait' }]
  assert.deepEqual(orderChips(list).map((c) => c.id), ['y', 'k', 'w1', 'w2', 'o', 'd'])
})

test('as many chips as fit, leaving room for "+N more"; never fewer than one', () => {
  assert.equal(fitCount([100, 100, 100], 320, 6, 70), 3) // all fit, no more chip
  assert.equal(fitCount([100, 100, 100], 300, 6, 70), 2) // 100+6+100+6+70 = 282
  assert.equal(fitCount([100, 100, 100], 200, 6, 70), 1) // 100+6+70 = 176
  assert.equal(fitCount([300, 100], 120, 6, 70), 1)
  assert.equal(fitCount([], 100, 6, 70), 0)
})
