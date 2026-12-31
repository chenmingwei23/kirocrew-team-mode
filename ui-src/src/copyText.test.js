import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyText } from './copyText.js'

// A tiny stand-in for document: one body, textareas that remember their value, and an
// execCommand that copies whatever textarea was selected last.
function fakeDoc({ exec = true } = {}) {
  const doc = { kids: [], copied: null, selected: null, activeElement: null }
  doc.body = {
    appendChild: (el) => { doc.kids.push(el) },
    removeChild: (el) => { doc.kids = doc.kids.filter((k) => k !== el) },
  }
  doc.createElement = () => {
    const el = { value: '', style: {}, attrs: {} }
    el.setAttribute = (k, v) => { el.attrs[k] = v }
    el.select = () => { doc.selected = el }
    return el
  }
  doc.execCommand = (cmd) => {
    if (cmd !== 'copy' || !exec) return false
    doc.copied = doc.selected?.value ?? null
    return true
  }
  return doc
}

test('copyText: uses navigator.clipboard when it is there', async () => {
  let got = null
  const nav = { clipboard: { writeText: async (s) => { got = s } } }
  const doc = fakeDoc()
  assert.equal(await copyText('R6R-6GY', { nav, doc }), true)
  assert.equal(got, 'R6R-6GY')
  assert.equal(doc.copied, null)
})

test('copyText: plain http (no navigator.clipboard) falls back to a hidden textarea', async () => {
  const doc = fakeDoc()
  const focusBack = { focused: false, focus() { this.focused = true } }
  doc.activeElement = focusBack
  assert.equal(await copyText('R6R-6GY', { nav: {}, doc }), true)
  assert.equal(doc.copied, 'R6R-6GY')
  assert.equal(doc.kids.length, 0, 'the textarea is removed again')
  assert.equal(focusBack.focused, true, 'focus goes back where it was')
})

test('copyText: a refused clipboard write also falls back', async () => {
  const nav = { clipboard: { writeText: async () => { throw new Error('NotAllowedError') } } }
  const doc = fakeDoc()
  assert.equal(await copyText('kiro-files share x', { nav, doc }), true)
  assert.equal(doc.copied, 'kiro-files share x')
})

test('copyText: says false when nothing can copy, and never throws', async () => {
  assert.equal(await copyText('x', { nav: {}, doc: fakeDoc({ exec: false }) }), false)
  const throwing = fakeDoc()
  throwing.execCommand = () => { throw new Error('nope') }
  assert.equal(await copyText('x', { nav: {}, doc: throwing }), false)
  assert.equal(throwing.kids.length, 0)
  assert.equal(await copyText('x', { nav: undefined, doc: undefined }), false)
})
