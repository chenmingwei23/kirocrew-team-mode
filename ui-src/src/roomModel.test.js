import test from 'node:test'
import assert from 'node:assert/strict'
import { blocks, budgetOut, dotState, inline, isLong, liveLines, roomBar, roomMentions, sleepLines, summary, taskCards } from './roomModel.js'

test('a busy Bot gets one live line; a tool shows only its name', () => {
  const bots = [
    { lead_id: 'L-1', name: 'Sage', now: { state: 'working' } },
    { lead_id: 'L-2', name: 'Pike', now: { state: 'tool', tool: 'team_send' } },
    { lead_id: 'L-3', name: 'Iris', now: { state: 'woken' } },
    { lead_id: 'L-4', name: 'Oak', now: { state: 'done' } },
  ]
  assert.deepEqual(liveLines(bots).map((l) => l.text),
    ['Sage is writing a reply…', 'Pike is using team_send…', 'Iris is waking up…'])
  assert.deepEqual(bots.map((b) => dotState(b.now)), ['working', 'working', 'woken', 'done'])
  assert.equal(dotState(undefined), 'idle')
})

test('a held-back wake is a grey line with its reason, mine and the other owner\'s', () => {
  const lines = sleepLines([
    { lead_id: 'L-1', name: 'Sage', mine: true, not_woken: [{ ts: 20, why: 'only said thanks' }] },
    { lead_id: 'L-2', name: 'Pike', mine: false, now: { state: 'skipped', why: 'not about this Bot', since: 10 } },
  ])
  assert.deepEqual(lines.map((l) => l.text), ['Pike was not woken: not about this Bot', 'Sage was not woken: only said thanks'])
})

test('an @ is one card; the take and the result land on it, a question stays in the chat', () => {
  const ask = { seq: 1, text: '@sage @pike prices?', assignments: [
    { assignment_id: 'A-1', to: 'L-1', from: 'owner', state: 'closed' },
    { assignment_id: 'A-2', to: 'L-2', from: 'owner', state: 'asked' }] }
  const take = { seq: 2, text: 'On it', answers: { assignment_id: 'A-1', response: 'take' } }
  const result = { seq: 3, text: 'Cakes 3, cookies 1', answers: { assignment_id: 'A-1', response: 'result' } }
  const q = { seq: 4, text: 'Which day?', answers: { assignment_id: 'A-2', response: 'ask' } }
  const all = [ask, take, result, q]
  const { cards, hidden } = taskCards({ main: all, messages: all })
  const [r1, r2] = cards.get(1)
  assert.equal(r1.label, 'Delivered')
  assert.equal(r1.result, result)
  assert.equal(r1.take, take)
  assert.equal(r2.label, 'Has a question')
  assert.deepEqual([...hidden].sort(), [2, 3])
})

test('long text folds, and its summary is cut at a word', () => {
  assert.equal(isLong('short'), false)
  assert.equal(isLong('x\n'.repeat(20)), true)
  const s = summary('word '.repeat(100), 50)
  assert.ok(s.cut && s.text.endsWith('…') && s.text.length <= 51)
  assert.deepEqual(summary('All good.'), { text: 'All good.', cut: false })
})

test('light Markdown: code fences, lists, inline code, bold and only known @names', () => {
  const b = blocks('Hi\n\n```py\nprint(1)\n```\n- one\n- two\n1. first\n2. second\nend')
  assert.deepEqual(b.map((x) => x.type), ['p', 'code', 'list', 'list', 'p'])
  assert.equal(b[1].lang, 'py')
  assert.deepEqual(b[2], { type: 'list', ordered: false, items: ['one', 'two'] })
  assert.equal(b[3].ordered, true)
  assert.equal(inline('hi @Sage.alice', new Set(['sage']))[1].t, 'mention')
  const t = inline('ask @sage about `x` **now**, not @nobody', new Set(['sage']))
  assert.deepEqual(t.map((x) => x.t), ['text', 'mention', 'text', 'code', 'text', 'bold', 'text'])
  assert.equal(t.at(-1).v, ', not @nobody')
})

test('typing @Pike calls the other owner\'s Pike, whose handle is Pike.bob', () => {
  const bots = [{ lead_id: 'L-1', name: 'Sage' }, { lead_id: 'L-2', name: 'Pike' }]
  const leads = new Map([['L-1', { handle: 'Sage' }], ['L-2', { handle: 'Pike.bob' }]])
  assert.deepEqual(roomMentions('@Pike and @pike.bob, please. @sage.', bots, leads), ['L-2', 'L-1'])
  assert.deepEqual(roomMentions('mail me at a@b.c', bots, leads), [])
  // the page only knows another owner's Bot as "pike.bob": "@Pike" still names it,
  // but never over a Bot that is called just "pike"
  assert.deepEqual(roomMentions('@Pike go', [{ lead_id: 'L-9', name: 'pike.bob' }], new Map()), ['L-9'])
  assert.deepEqual(roomMentions('@pike go', [{ lead_id: 'L-9', name: 'pike.bob' }, { lead_id: 'L-1', name: 'Pike' }], new Map()), ['L-1'])
})

test('the top bar counts people and Bots and the room\'s own budget', () => {
  const room = { people: [{}, {}], bots: [{}] }
  assert.deepEqual(roomBar(room, { today: 312000, left: 640000, cap: 1000000 }, { stopped: false }),
    ['2 people', '1 Bot', '312k tokens today · 640k of 1M left'])
  assert.deepEqual(roomBar(room, { today: 1020000, left: 0, cap: 1000000, spent: true }, {}).at(-1),
    '1M tokens today · budget used up')
  assert.equal(roomBar(room, { today: 5, left: 9, cap: 9 }, { stopped: true }).at(-1), 'Budget used up for every room')
  assert.equal(budgetOut({ spent: true }, {}), true)
  assert.equal(budgetOut({ spent: false }, { stopped: true }), true)
  assert.equal(budgetOut({ spent: false }, { stopped: false }), false)
})
