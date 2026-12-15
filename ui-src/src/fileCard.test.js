import test from 'node:test'
import assert from 'node:assert/strict'
import { fileCards, fileHref, kindLabel, sizeLabel } from './fileCard.js'

const ART = 'art_' + 'a'.repeat(32)
const PTR = { artifact_id: ART, name: 'README.md', size: 2048, content_type: 'text/markdown' }

test('a card links to the viewer\'s own Kiro Space and says what the file is', () => {
  const [c] = fileCards([PTR], 'https://space.example/')
  assert.equal(c.href, `https://space.example/artifact/${ART}`)
  assert.equal(c.name, 'README.md')
  assert.equal(c.meta, 'Markdown · 2.0 KB')
  assert.match(c.hint, /your Kiro Space/)
})

test('another owner\'s file says it opens only if they shared it', () => {
  assert.match(fileCards([PTR], '', false)[0].hint, /opens if they shared it/)
})

test('a forged or broken pointer draws no card and no link', () => {
  assert.deepEqual(fileCards([{ ...PTR, artifact_id: 'javascript:alert(1)' }], 'https://s'), [])
  assert.deepEqual(fileCards([{ ...PTR, name: '' }]), [])
  assert.deepEqual(fileCards(null), [])
  assert.equal(fileHref('javascript:x', ART), `https://space.kiro.aws.dev/artifact/${ART}`) // only https bases
})

test('a file kept on this computer downloads from the app, never from Kiro Space', () => {
  const loc = { local_id: 'loc_' + 'b'.repeat(32), name: 'notes.md', size: 3, content_type: 'text/markdown' }
  const [c] = fileCards([loc], 'https://s')
  assert.equal(c.href, `/api/apps/team-mode/files/${loc.local_id}`)
  assert.equal(c.local, true)
  assert.equal(c.hint, 'On this computer: downloads')
  assert.deepEqual(fileCards([{ ...loc, local_id: '../../x' }]), [])
})

test('at most five cards, with plain sizes and kinds', () => {
  const six = Array.from({ length: 6 }, (_, i) => ({ ...PTR, artifact_id: 'art_' + String(i).repeat(32) }))
  assert.equal(fileCards(six, '').length, 5)
  assert.equal(sizeLabel(512), '512 B')
  assert.equal(sizeLabel(3 * 1024 * 1024), '3.0 MB')
  assert.equal(kindLabel('notes.csv', 'application/octet-stream'), 'CSV')
  assert.equal(kindLabel('a.pdf', 'application/pdf'), 'PDF')
})
