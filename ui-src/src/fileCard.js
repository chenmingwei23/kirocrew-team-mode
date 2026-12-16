// The words and links of file cards (FileCard.jsx draws them). Pure: node --test runs it
// with no React. A message carries only Kiro Space pointers (teamapp/files.py); the
// link is built here from the viewer's own Kiro Space address, never read from the row.

const ART = /^art_[0-9a-f]{32}$/
export const DEFAULT_WEB = 'https://space.kiro.aws.dev'

/** "512 B", "3.4 KB", "1.2 MB". */
export function sizeLabel(n) {
  if (!Number.isInteger(n) || n < 0) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

/** A short kind for the card: "Markdown", "PDF", "Image", ... or the extension. */
export function kindLabel(name, type) {
  const t = String(type || '')
  if (t === 'text/markdown') return 'Markdown'
  if (t === 'application/pdf') return 'PDF'
  if (t.startsWith('image/')) return 'Image'
  if (t.startsWith('video/')) return 'Video'
  if (t.startsWith('text/')) return 'Text'
  const ext = String(name || '').split('.').pop()
  return ext && ext !== name ? ext.toUpperCase() : 'File'
}

/** The viewer's Kiro Space link to one pointer, or '' when the pointer is not well formed. */
export function fileHref(web, artifactId) {
  const base = typeof web === 'string' && web.startsWith('https://') ? web : DEFAULT_WEB
  return ART.test(String(artifactId || '')) ? `${base.replace(/\/+$/, '')}/artifact/${artifactId}` : ''
}

const LOCAL = /^loc_[0-9a-f]{32}$/

/** A file kept on this computer (a local room): the app's own download route. */
export function localHref(localId) {
  return LOCAL.test(String(localId || '')) ? `/api/apps/team-mode/files/${localId}` : ''
}

/** One card per well-formed pointer, at most 5. ``mine`` is false for another owner's file. */
export function fileCards(files, web, mine = true) {
  if (!Array.isArray(files)) return []
  return files.slice(0, 5).map((f) => {
    if (f && 'local_id' in f) {
      const href = localHref(f.local_id)
      if (!href || typeof f.name !== 'string' || !f.name) return null
      return {
        id: f.local_id, name: f.name, href, local: true,
        meta: [kindLabel(f.name, f.content_type), sizeLabel(f.size)].filter(Boolean).join(' · '),
        hint: 'On this computer: downloads',
      }
    }
    const href = fileHref(web, f?.artifact_id)
    if (!href || typeof f.name !== 'string' || !f.name) return null
    return {
      id: f.artifact_id, name: f.name, href,
      meta: [kindLabel(f.name, f.content_type), sizeLabel(f.size)].filter(Boolean).join(' · '),
      hint: mine ? 'Opens in your Kiro Space' : "In its owner's Kiro Space: opens if they shared it with you",
    }
  }).filter(Boolean)
}
