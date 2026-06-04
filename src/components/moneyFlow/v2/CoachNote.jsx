// src/components/moneyFlow/v2/CoachNote.jsx
//
// Inline Flow AI coaching annotation. Money Flow is a finance coach + advisor, so
// raw numbers should never sit alone — a CoachNote attaches the "what this means
// / what to do" voice to any metric, graph, or card. Bot marker + chat-font text.
// Tones map to the brand palette (insight = magenta, positive = teal, caution =
// maroon). Use `label` for a colored lead-in ("On track.", "Heads up.").
//
// Every note ends with a Reply affordance: it dispatches `mf2:reply-to-flowai`
// with the note's text so the advisor rail can open the chat and continue the
// thread about that specific insight.

import { useRef } from 'react'
import { Bot, MessageCircleReply } from 'lucide-react'

const TONE = {
  insight: '#d946ef', // Flow AI highlight
  positive: '#2dd4bf', // teal / good
  caution: '#c14a5c', // maroon / watch-out
}

export default function CoachNote({ children, tone = 'insight', label, icon = true, reply = true, className = '' }) {
  const color = TONE[tone] ?? TONE.insight
  const textRef = useRef(null)

  const handleReply = () => {
    const text = (textRef.current?.textContent || '').trim()
    window.dispatchEvent(new CustomEvent('mf2:reply-to-flowai', { detail: { text } }))
  }

  return (
    <div className={`flex items-start gap-2 ${className}`}>
      {icon ? <Bot size={16} className="mt-0.5 shrink-0" style={{ color }} /> : null}
      <p ref={textRef} style={{ fontFamily: 'var(--font-chat)' }} className="text-sm leading-relaxed text-[rgba(255,255,255,0.72)]">
        {label ? (
          <span className="font-semibold" style={{ color }}>
            {label}{' '}
          </span>
        ) : null}
        {children}
        {reply ? (
          <button
            type="button"
            onClick={handleReply}
            aria-label="Reply to Flow AI"
            title="Reply to Flow AI"
            className="ml-1.5 inline-flex translate-y-[3px] items-center gap-1 rounded px-1 py-0.5 text-xs font-medium text-[rgba(255,255,255,0.35)] transition-colors hover:text-[#5eead4]"
          >
            <MessageCircleReply size={16} aria-hidden="true" /> Reply
          </button>
        ) : null}
      </p>
    </div>
  )
}
