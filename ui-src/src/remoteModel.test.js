import { test } from 'node:test'
import assert from 'node:assert/strict'
import { foldChannel } from './model.js'
import { progressRows, threadOf } from './remoteModel.js'

const rows = [
  { seq: 1, ts: 100, type: 'message/posted', by: 'lead:L-aaaaaaaa', data: { msg_id: 'M-1', text: '@pike price list please', mentions: ['L-bbbbbbbb'] } },
  { seq: 2, ts: 100, type: 'assignment/opened', by: 'app', data: { assignment_id: 'A-1', msg_seq: 1, from: 'L-aaaaaaaa', to: 'L-bbbbbbbb' } },
  { seq: 3, ts: 110, type: 'thread/opened', by: 'lead:L-bbbbbbbb', data: { thread_id: 'T-1', root_seq: 1, opener: 'L-bbbbbbbb' } },
  { seq: 4, ts: 120, type: 'message/posted', by: 'lead:L-bbbbbbbb', data: { msg_id: 'M-2', thread_id: 'T-1', text: 'on it' } },
]

test('threadOf finds the thread under a message', () => {
  const f = foldChannel(rows)
  assert.equal(threadOf(f, 1).count, 1)
  assert.equal(threadOf(f, 4), null)
})

test('one progress row per task, moved by its thread', () => {
  const f = foldChannel(rows)
  const out = progressRows(f, (id) => ({ 'L-aaaaaaaa': 'Sage', 'L-bbbbbbbb': 'Pike' })[id] || id)
  assert.equal(out.length, 1)
  assert.deepEqual([out[0].from, out[0].to, out[0].updated, out[0].result], ['Sage', 'Pike', 120, false])
  assert.match(out[0].ask, /price list/)
})
