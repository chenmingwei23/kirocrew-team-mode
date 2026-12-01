import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { atBottom, dividerSeq, draftId, mentionOptions, mentionQuery, moveIndex, newClientId, onNewRows, rollback, sendError, visiblePending } from './chatModel.js'
import { Rich } from './rich.js'

test('Markdown never lets HTML in: tags stay text, only http(s) links become links', () => {
  const html = renderToStaticMarkup(h(Rich, {
    text: '<img src=x onerror=alert(1)> <script>alert(2)</script>\n[ok](https://kiro.dev/docs) and [bad](javascript:alert(3))\n- see https://kiro.dev.\n```\n<b>not bold</b>\n```',
    names: new Set(),
  }))
  assert.ok(!/<img|<script|<b>not/.test(html), html)
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'))
  assert.ok(html.includes('<a class="tms-a" href="https://kiro.dev/docs" target="_blank" rel="noreferrer noopener">ok</a>'))
  assert.ok(!html.includes('href="javascript'))
  const shared = renderToStaticMarkup(h(Rich, { text: 'see (market rules)(https://kiro.dev/docs)', names: new Set() }))
  assert.ok(shared.includes('>market rules</a>'), 'a link whose brackets a shared room turned round still works')
  assert.ok(html.includes('href="https://kiro.dev"'), 'a bare link drops the full stop after it')
  assert.ok(html.includes('<ul class="tms-list"><li>'))
})

test('a send shows at once, goes away when the room echoes it, and is rolled back on failure', () => {
  const p = [{ client_id: 'c-1', text: 'hi', afterSeq: 4 }, { client_id: 'c-2', text: 'yo', afterSeq: 4 }]
  assert.equal(visiblePending(p, [{ seq: 5, by: 'owner', client_id: 'c-1', text: 'hi' }]).length, 1)
  // older rows of a room another owner hosts: no id, or the host's own x- key -> same words
  assert.deepEqual(visiblePending(p, [{ seq: 5, by: 'owner', text: 'yo' }]).map((x) => x.client_id), ['c-1'])
  assert.deepEqual(visiblePending(p, [{ seq: 5, by: 'owner', client_id: 'x-ab12', text: 'yo' }]).map((x) => x.client_id), ['c-1'])
  assert.equal(visiblePending(p, [{ seq: 3, by: 'owner', text: 'yo' }]).length, 2, 'an older same-words message is not the echo')
})

test('a guest\'s message comes back with its own client_id and is matched by it, not by its words', () => {
  const p = [{ client_id: 'c-1', text: 'ok', afterSeq: 4 }, { client_id: 'c-2', text: 'ok', afterSeq: 4 }]
  // the host now writes my id: the first "ok" landed, the second (same words) has not
  assert.deepEqual(visiblePending(p, [{ seq: 5, by: 'owner', client_id: 'c-1', text: 'ok' }]).map((x) => x.client_id), ['c-2'])
  // another message with the same words but its own different id is not my echo
  assert.equal(visiblePending(p, [{ seq: 6, by: 'owner', client_id: 'c-9', text: 'ok' }]).length, 2)
  assert.deepEqual(rollback(p, 'c-1').map((x) => x.client_id), ['c-2'])
  assert.match(sendError({ name: 'TypeError' }), /Could not reach/)
  assert.match(sendError({ timeout: true }), /took too long/)
  assert.equal(sendError({ status: 400, body: '{"reason":"group_closed"}' }, () => 'The room is closed.'), 'The room is closed.')
})

test('a retry of the same words keeps the client_id, new words get a new one', () => {
  let n = 0
  const make = () => `c-${++n}`
  const failed = { client_id: 'c-9', text: 'price list please' }
  assert.equal(draftId(failed, 'price list please', make), 'c-9')
  assert.equal(draftId(failed, 'something else', make), 'c-1')
  assert.equal(draftId(null, 'x', make), 'c-2')
  assert.match(newClientId(), /^[A-Za-z0-9_.:-]{1,64}$/)
})

test('scroll lock: scrolled up, new rows are counted instead of pulling the view down', () => {
  assert.deepEqual(onNewRows(0, 2, { bottom: true, mine: false }), { follow: true, unseen: 0 })
  assert.deepEqual(onNewRows(0, 2, { bottom: false, mine: false }), { follow: false, unseen: 2 })
  assert.deepEqual(onNewRows(2, 1, { bottom: false, mine: false }), { follow: false, unseen: 3 })
  assert.deepEqual(onNewRows(3, 1, { bottom: false, mine: true }), { follow: true, unseen: 0 }, 'my own send goes to the end')
  assert.equal(atBottom({ scrollHeight: 1000, scrollTop: 560, clientHeight: 400 }), true)
  assert.equal(atBottom({ scrollHeight: 1000, scrollTop: 100, clientHeight: 400 }), false)
})

test('the New messages line sits before the first message someone else wrote since last time', () => {
  const ms = [{ seq: 3, by: 'L-1' }, { seq: 5, by: 'owner' }, { seq: 6, by: 'L-1' }]
  const mine = (m) => m.by === 'owner'
  assert.equal(dividerSeq(ms, 4, mine), 6)
  assert.equal(dividerSeq(ms, 6, mine), null)
  assert.equal(dividerSeq(ms, null, mine), null, 'a room opened for the first time has no line')
})

test('the @ pop-up lists Bots and people, filters by what is typed, and wraps with the arrows', () => {
  const room = { bots: [{ lead_id: 'L-1', name: 'Sage' }, { lead_id: 'L-2', name: 'Pike' }],
    people: [{ id: 'owner', name: 'alice', you: true }, { id: 'peer:P-1', name: 'bob' }] }
  const leads = new Map([['L-2', { handle: 'Pike.bob' }]])
  assert.deepEqual(mentionOptions(room, leads, '').map((o) => [o.kind, o.label, o.insert]),
    [['bot', 'Sage', 'Sage'], ['bot', 'Pike', 'Pike.bob'], ['person', 'Bob', 'bob']])
  assert.deepEqual(mentionOptions(room, leads, 'b').map((o) => o.label), ['Bob'])
  assert.equal(mentionQuery('hi @Pi'), 'Pi')
  assert.equal(mentionQuery('mail a@b'), null)
  assert.equal(moveIndex(0, 3, 'ArrowUp'), 2)
  assert.equal(moveIndex(2, 3, 'ArrowDown'), 0)
})
