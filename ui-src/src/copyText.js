// Copy a string to the clipboard and say whether it worked.
// navigator.clipboard only exists in a secure context (https or localhost). The app is often
// opened over plain http on a desktop host, so fall back to a hidden textarea and
// document.execCommand('copy'), which still works there. Resolves true or false; never throws,
// so every caller can show "Copied" or "Couldn't copy" instead of failing silently.
export async function copyText(text, { nav = globalThis.navigator, doc = globalThis.document } = {}) {
  const s = String(text ?? '')
  try {
    if (nav?.clipboard?.writeText) { await nav.clipboard.writeText(s); return true }
  } catch { /* denied or not focused: try the old way */ }
  return copyByTextarea(s, doc)
}

function copyByTextarea(s, doc) {
  if (!doc?.createElement || !doc.body) return false
  const prev = doc.activeElement
  const ta = doc.createElement('textarea')
  ta.value = s
  ta.setAttribute('readonly', '')
  ta.setAttribute('aria-hidden', 'true')
  ta.style.position = 'fixed'
  ta.style.top = '0'
  ta.style.left = '-9999px'
  ta.style.opacity = '0'
  doc.body.appendChild(ta)
  let ok = false
  try {
    ta.select()
    ta.setSelectionRange?.(0, s.length)
    ok = !!doc.execCommand?.('copy')
  } catch { ok = false }
  doc.body.removeChild(ta)
  prev?.focus?.()
  return ok
}
