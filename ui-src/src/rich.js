// Light Markdown drawn as React elements (roomModel.blocks / inline). It never sets
// innerHTML, so a message cannot inject markup; a link is only ever http(s).
// Plain createElement (no JSX), so node --test can render it to a string.
import { createElement as h, Fragment } from 'react'
import { blocks, inline } from './roomModel.js'

const SAFE = /^https?:\/\//i

export function Inline({ text, names }) {
  return h(Fragment, null, ...inline(text, names).map((p, i) => {
    if (p.t === 'code') return h('code', { key: i, className: 'tms-code' }, p.v)
    if (p.t === 'bold') return h('b', { key: i }, p.v)
    if (p.t === 'mention') return h('span', { key: i, className: 'tm-mention' }, p.v)
    if (p.t === 'link' && SAFE.test(p.href)) {
      return h('a', { key: i, className: 'tms-a', href: p.href, target: '_blank', rel: 'noreferrer noopener' }, p.v)
    }
    return h('span', { key: i }, p.v)
  }))
}

export function Rich({ text, names }) {
  return h(Fragment, null, ...blocks(text).map((b, i) => {
    if (b.type === 'code') return h('pre', { key: i, className: 'tms-pre', 'data-lang': b.lang || undefined }, h('code', null, b.text))
    if (b.type === 'list') {
      return h(b.ordered ? 'ol' : 'ul', { key: i, className: 'tms-list' },
        ...b.items.map((t, j) => h('li', { key: j }, h(Inline, { text: t, names }))))
    }
    return h('p', { key: i, className: 'tms-p' }, h(Inline, { text: b.text, names }))
  }))
}
