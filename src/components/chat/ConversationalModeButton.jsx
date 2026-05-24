// src/components/chat/ConversationalModeButton.jsx
// Toggle button for real-time conversational voice mode.
// Shows a pulsing animated ring while listening, thinking, or speaking.

import { Mic, MicOff } from 'lucide-react'
import { CONV_STATE } from '../../hooks/useConversationalVoice.js'

const STATE_LABEL = {
  [CONV_STATE.IDLE]:      'Conversational voice OFF',
  [CONV_STATE.LISTENING]: 'Listening…',
  [CONV_STATE.THINKING]:  'Thinking…',
  [CONV_STATE.SPEAKING]:  'Speaking…',
}

const STATE_COLOR = {
  [CONV_STATE.IDLE]:      null,
  [CONV_STATE.LISTENING]: '#34d399', // emerald
  [CONV_STATE.THINKING]:  '#a78bfa', // violet
  [CONV_STATE.SPEAKING]:  '#60a5fa', // blue
}

export default function ConversationalModeButton({
  isActive,
  convState,
  interimTranscript,
  onClick,
  disabled,
}) {
  const color  = STATE_COLOR[convState] ?? null
  const pulsing = isActive && convState !== CONV_STATE.IDLE

  return (
    <div className="relative flex items-center gap-1.5">
      <button
        onClick={onClick}
        disabled={disabled}
        title={isActive ? STATE_LABEL[convState] : 'Start conversational voice mode'}
        aria-label={isActive ? 'Stop conversational mode' : 'Start conversational mode'}
        className={[
          'relative h-10 w-10 flex items-center justify-center rounded-lg transition-colors',
          'disabled:opacity-40 disabled:cursor-not-allowed',
          isActive
            ? 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
            : 'text-white/30 hover:text-white/60 hover:bg-white/[0.08]',
        ].join(' ')}
      >
        {isActive ? <Mic size={15} /> : <MicOff size={15} />}

        {/* Animated ring while active */}
        {pulsing && (
          <span
            className="absolute inset-0 rounded-lg animate-ping opacity-30"
            style={{ background: color ?? 'rgba(52,211,153,0.4)' }}
          />
        )}

        {/* State dot */}
        {isActive && (
          <span
            className="absolute bottom-1.5 right-1.5 w-1.5 h-1.5 rounded-full"
            style={{ background: color ?? '#34d399' }}
          />
        )}
      </button>

      {/* Interim transcript bubble — shows while user is speaking */}
      {isActive && interimTranscript && (
        <span
          className="absolute bottom-full right-0 mb-2 max-w-[220px] px-2.5 py-1.5 rounded-lg text-[11px] leading-snug whitespace-pre-wrap pointer-events-none z-50"
          style={{
            background: 'rgba(15,18,32,0.96)',
            border: '1px solid var(--color-border-subtle)',
            color: 'rgba(255,255,255,0.7)',
            boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
          }}
        >
          {interimTranscript}
        </span>
      )}
    </div>
  )
}
