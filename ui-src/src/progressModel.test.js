import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fitCount, orderChips, workingBots, workingWords } from './progressModel.js'

test('the working line names each working Bot once, people never', () => {
  const room = { members: [{ id: 'ana', kind: 'person', name: 'ana' }, { id: 'ana/sage', kind: 'bot', name: 'Sage', owner: 'ana' },
    { id: 'bob/pike', kind: 'bot', name: 'Pike', owner: 'bob' }] }
  const board = { rows: [{ state: 'working', to: ['ana/sage'] }, { state: 'done', to: ['bob/pike'] }, { state: 'working', to: ['ana/sage', 'ana'] }] }
  assert.deepEqual(workingBots(board, room), ['Sage'])
  assert.deepEqual(workingBots(null, room), [])
  assert.equal(workingWords(['Sage']), 'Sage is working…')
  assert.equal(workingWords(['Sage', 'Pike']), 'Sage and Pike are working…')
  assert.equal(workingWords(['A', 'B', 'C', 'D']), 'A, B and 2 more are working…')
})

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
