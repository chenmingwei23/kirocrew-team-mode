// ThreadPanel: the right column while a thread is open (covers the room on narrow screens).
// The thread's first message stays on top; its replies are a paged list like the room's.
import { useEffect } from 'react'
import { X } from 'lucide-react'
import { draftKey } from '../chatView.js'
import MessageList, { Message } from './MessageList.jsx'
import Composer from './Composer.jsx'

export default function ThreadPanel({ rootId, root, paged, room, me, disabled, onSend, onClose, overlay }) {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  const n = root?.replies ?? 0
  return (
    <aside className={`rr-thread ${overlay ? 'is-overlay' : ''}`} aria-label="Thread" data-testid="rr-thread">
      <div className="rr-thread-head"><div className="rr-thread-title"><b>Thread</b><span className="rr-muted">#{room.title}</span></div>
        <span className="rr-spacer" />
        <button type="button" className="rr-icon" aria-label="Close thread" title="Close (Esc)" onClick={onClose}><X size={16} /></button></div>
      {root && <div className="rr-thread-root"><Message r={{ m: root, day: '', unread: false, cont: false }} room={room} me={me} /></div>}
      <div className="rr-sep"><span>{n} {n === 1 ? 'reply' : 'replies'}</span></div>
      <MessageList paged={paged} testid="rr-thread-list" empty="No replies yet. Start the thread below." hide={rootId}
        row={(r) => <Message r={r} room={room} me={me} />} />
      <Composer key={`thread-${rootId}`} draft={draftKey(room.code, rootId)} room={room} disabled={disabled} onSend={onSend} placeholder="Reply…" />
    </aside>
  )
}
