import { test } from 'node:test'
import assert from 'node:assert/strict'
import { otherPerson, replyText, roomName, roomRows, unreadText } from './roomList.js'

const host = (friend, extra = {}) => ({ code: 'A1', host: true, host_alias: 'mingweic', friend, title: `mingweic + ${friend}`, ...extra })

test('otherPerson: members first, then friend for a host and host_alias for a guest', () => {
  assert.equal(otherPerson({ members: [{ kind: 'person', name: 'me', mine: true }, { kind: 'person', name: 'bob', mine: false }] }), 'bob')
  assert.equal(otherPerson(host('zejiangg')), 'zejiangg')
  assert.equal(otherPerson({ host: false, host_alias: 'joe', friend: 'me' }), 'joe')
  assert.equal(otherPerson({ host: true, friend: '' }), '')
  const p = (name, mine = false) => ({ kind: 'person', name, mine })
  assert.equal(otherPerson({ members: [p('me', true), p('bob'), p('carol')] }), 'bob, carol')
  assert.equal(otherPerson({ members: [p('me', true), p('bob'), p('carol'), p('dave'), p('erin')] }), 'bob, carol +2')
})

test('roomName: a typed topic wins; the default pairing becomes the other person', () => {
  assert.equal(roomName(host('zejiangg', { title: 'Release notes' }), 'mingweic'), 'Release notes')
  assert.equal(roomName(host('zejiangg'), 'mingweic'), 'zejiangg')
  assert.equal(roomName(host('mingweic'), 'mingweic'), 'mingweic (you)')
  // friend not set yet: keep the title
  assert.equal(roomName({ code: 'Q', host: true, host_alias: 'mingweic', friend: '', title: 'mingweic + ' }, 'mingweic'), 'mingweic +')
  assert.equal(roomName({ code: 'Q', title: '' }, 'me'), 'Q')
  // no `me` passed (the rail does not get one): taken from my member, else host_alias
  assert.equal(roomName(host('mingweic')), 'mingweic (you)')
  assert.equal(roomName(host('bob')), 'bob')
})

test('roomRows: the code shows only on rows whose name repeats', () => {
  const rooms = [host('mingweic', { code: 'A' }), host('mingweic', { code: 'B' }), host('bob', { code: 'C' }), host('x', { code: 'D', title: 'Plan' })]
  assert.deepEqual(roomRows(rooms, 'mingweic'), {
    A: { name: 'mingweic (you)', code: 'A' },
    B: { name: 'mingweic (you)', code: 'B' },
    C: { name: 'bob', code: '' },
    D: { name: 'Plan', code: '' },
  })
  assert.deepEqual(roomRows(null, 'me'), {})
})

test('unreadText and replyText', () => {
  assert.equal(unreadText(0), '')
  assert.equal(unreadText(undefined), '')
  assert.equal(unreadText(7), '7')
  assert.equal(unreadText(100), '99+')
  assert.equal(replyText(0), 'No replies yet')
  assert.equal(replyText(1), '1 reply')
  assert.equal(replyText(3), '3 replies')
})
