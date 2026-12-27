// ThreadPanel: the right column while a thread is open (UI-REVIEW T1-T3, N2).
// Head: "Thread #room" and close. Then the thread's first message, a "N replies" line, the
// replies as a paged list like the room's, and a reply box. 901-1100px: it floats over the
// room with a shadow. Narrow (overlay): it covers the room and its head starts with "Back".
// Esc closes it and puts the cursor back in the room's message box.
import { useCallback, useEffect } from 'react'
import { ChevronLeft, MessageSquare, X } from 'lucide-react'
import { draftKey } from '../chatView.js'
import { replyText } from '../roomList.js'
import { shown } from '../pageModel.js'
import MessageList, { Message } from './MessageList.jsx'
import Composer from './Composer.jsx'

export default function ThreadPanel({ rootId, root, paged, room, me, disabled, onSend, onClose, overlay }) {
  const close = useCallback(() => {
    onClose()
    // T3: back to the room's own box (the thread's box is gone with the panel)
    requestAnimationFrame(() => document.querySelector('.rr-main [data-testid="rr-input"]')?.focus())
  }, [onClose])
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) close() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [close])
  const n = root?.replies ?? 0
  return (
    <aside className={`rr-thread ${overlay ? 'is-overlay' : ''}`} aria-label="Thread" data-testid="rr-thread">
      <div className="rr-thread-head">
        {overlay && <button type="button" className="rr-thread-back" onClick={close} data-testid="rr-thread-back">
          <ChevronLeft size={18} />Back</button>}
        <div className="rr-thread-title"><b>Thread</b><span className="rr-thread-room">#{room.title}</span></div>
        <span className="rr-spacer" />
        {!overlay && <button type="button" className="rr-icon" aria-label="Close thread" title="Close (Esc)" onClick={close}
          data-testid="rr-thread-close"><X size={16} /></button>}
      </div>
      <div className="rr-thread-root" data-testid="rr-thread-root">
        {root
          ? <Message r={{ m: root, day: '', unread: false, cont: false }} room={room} me={me} />
          : <div className="rr-thread-gone">The first message is further up in the room.</div>}
      </div>
      {n > 0 && <div className="rr-thread-sep" data-testid="rr-thread-count"><span>{replyText(n)}</span></div>}
      {/* MessageList also draws a non-string `empty` above a full list once its oldest page is
          in, so the empty card goes in only while there is no reply to show */}
      <MessageList paged={paged} testid="rr-thread-list" hide={rootId} after={root?.ts ?? null}
        empty={hasReplies(paged.list, rootId) ? '' : <ThreadEmpty />}
        row={(r) => <Message r={r} room={room} me={me} />} />
      <Composer key={`thread-${rootId}`} draft={draftKey(room.code, rootId)} room={room} disabled={disabled} onSend={onSend} placeholder="Reply…" />
    </aside>
  )
}

function hasReplies(list, rootId) {
  return !!list && shown(list).some((m) => m.id !== rootId)
}

function ThreadEmpty() {
  return (
    <div className="rr-thread-empty" data-testid="rr-thread-empty">
      <span className="rr-thread-empty-icon" aria-hidden="true"><MessageSquare size={18} /></span>
      <b>No replies yet</b>
      <span>Reply below. @ a Bot to hand it this thread's work.</span>
    </div>
  )
}
