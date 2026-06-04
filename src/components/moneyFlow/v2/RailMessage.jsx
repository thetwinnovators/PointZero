// src/components/moneyFlow/v2/RailMessage.jsx
//
// One Flow AI chat bubble (Redesign Spec §9.5). Used by both the rail greeting
// and the chat panel. `longform` switches to a wider single block; default is a
// compact bubble. Uses the app's chat font for advisor voice. An optional
// `onReplay` renders a "Replay" affordance under an assistant message (e.g. to
// re-read it aloud).

import { RotateCcw, MessageCircleReply } from 'lucide-react'

export default function RailMessage({ role = 'assistant', children, longform = false, onReplay, onReply, onClick, className = '' }) {
  const isUser = role === 'user'
  const clickable = !!onClick && !isUser
  return (
    <div className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} ${className}`}>
      <div
        style={{ fontFamily: 'var(--font-chat)' }}
        onClick={clickable ? onClick : undefined}
        onKeyDown={
          clickable
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onClick()
                }
              }
            : undefined
        }
        role={clickable ? 'button' : undefined}
        tabIndex={clickable ? 0 : undefined}
        className={[
          'rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed',
          longform ? 'max-w-full rounded-xl' : 'max-w-[88%]',
          isUser
            ? 'bg-[rgba(217,70,239,0.18)] text-white'
            : 'bg-[rgba(255,255,255,0.06)] text-[rgba(255,255,255,0.90)]',
          clickable ? 'cursor-pointer transition-colors hover:bg-[rgba(217,70,239,0.14)]' : '',
        ].join(' ')}
      >
        {children}
      </div>
      {(onReply || onReplay) && !isUser ? (
        <div className="mt-1 flex items-center gap-3">
          {onReply ? (
            <button
              type="button"
              onClick={onReply}
              className="inline-flex items-center gap-1 text-xs text-[rgba(255,255,255,0.45)] transition-colors hover:text-[#5eead4]"
            >
              <MessageCircleReply size={16} aria-hidden="true" /> Reply
            </button>
          ) : null}
          {onReplay ? (
            <button
              type="button"
              onClick={onReplay}
              className="inline-flex items-center gap-1 text-xs text-[rgba(255,255,255,0.45)] transition-colors hover:text-[#5eead4]"
            >
              <RotateCcw size={16} aria-hidden="true" /> Replay
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
