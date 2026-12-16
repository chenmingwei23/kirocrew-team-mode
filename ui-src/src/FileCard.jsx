// File cards under a message: the 1-5 files a Bot handed back with its result. Each card
// opens that file in Kiro Space, where Kiro Space itself decides who may see it
// (teamapp/files.py: the message holds pointers only).
//
// Mount it in SimpleApp.jsx Messages, right under the message bubble:
//   {m.files?.length > 0 && <FileCard files={m.files} web={web} mine={who.mine !== false} />}
// with `web={v.ks_web}` passed down from RoomView to Messages.
import { Download, ExternalLink, FileText } from 'lucide-react'
import { fileCards } from './fileCard.js'

const CSS = `
.tmf { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.tmf-card { display: flex; align-items: center; gap: 8px; min-width: 200px; max-width: 320px; padding: 8px 10px; border: 1px solid var(--border); border-radius: var(--radius-md, 8px); background: var(--surface-subtle, transparent); color: inherit; text-decoration: none; }
.tmf-card:hover, .tmf-card:focus-visible { border-color: var(--accent, var(--fg)); background: var(--hover, rgba(127,127,127,.08)); }
.tmf-card:focus-visible { outline: 2px solid var(--accent, var(--fg)); outline-offset: 1px; }
.tmf-icon { flex: none; color: var(--muted); }
.tmf-text { flex: 1; min-width: 0; }
.tmf-text > span { display: block; }
.tmf-name { font-weight: 600; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tmf-meta { font-size: 12px; color: var(--muted); }
.tmf-hint { font-size: 11px; color: var(--muted); }
`

export default function FileCard({ files, web, mine = true }) {
  const cards = fileCards(files, web, mine)
  if (!cards.length) return null
  return (
    <div className="tmf" data-testid="tmf">
      <style>{CSS}</style>
      {cards.map((c) => (
        <a key={c.id} className="tmf-card" href={c.href} {...(c.local ? { download: c.name } : { target: '_blank', rel: 'noopener noreferrer' })}
          data-testid="tmf-card" data-local={c.local ? 'true' : undefined} title={c.hint} aria-label={`${c.name}, ${c.meta}. ${c.hint}`}>
          <FileText size={18} className="tmf-icon" aria-hidden="true" />
          <span className="tmf-text">
            <span className="tmf-name">{c.name}</span>
            <span className="tmf-meta">{c.meta}</span>
            <span className="tmf-hint">{c.hint}</span>
          </span>
          {c.local ? <Download size={14} className="tmf-icon" aria-hidden="true" /> : <ExternalLink size={14} className="tmf-icon" aria-hidden="true" />}
        </a>
      ))}
    </div>
  )
}
