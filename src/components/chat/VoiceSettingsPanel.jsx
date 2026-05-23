// src/components/chat/VoiceSettingsPanel.jsx
// Floating panel for voice preferences — voice selection and playback speed.
// Rendered by Composer; positioned above the voice-settings trigger button.
import { useEffect, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import {
  VOICE_CONFIG,
  VOICE_PRESETS,
  SPEED_PRESETS,
  setVoiceId,
  setVoiceSpeed,
} from '../../lib/voice/voiceConfig.js'
import { ELEVEN_CONFIG } from '../../lib/voice/elevenLabsConfig.js'
import { isWebSpeechSupported } from '../../lib/voice/webSpeechPlayer.js'
import { isWakeWordSupported } from '../../lib/voice/voiceCapability.js'

export default function VoiceSettingsPanel({ anchorRef, onClose }) {
  const panelRef = useRef(null)
  const [selectedVoiceId, setSelectedVoiceId] = useState(VOICE_CONFIG.voiceId)
  const [selectedSpeed,   setSelectedSpeed]   = useState(VOICE_CONFIG.speed ?? 1.0)

  // Close on outside click
  useEffect(() => {
    function onDown(e) {
      if (
        panelRef.current && !panelRef.current.contains(e.target) &&
        anchorRef?.current && !anchorRef.current.contains(e.target)
      ) onClose()
    }
    function onKey(e) { if (e.key === 'Escape') onClose() }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown',   onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown',   onKey)
    }
  }, [onClose, anchorRef])

  function pickVoice(id) {
    setSelectedVoiceId(id)
    setVoiceId(id)
  }

  function pickSpeed(value) {
    setSelectedSpeed(value)
    setVoiceSpeed(value)
  }

  return (
    <div
      ref={panelRef}
      className="absolute bottom-full right-0 mb-2 z-50"
      style={{
        width: 260,
        background: '#0f1220',
        border: '1px solid rgba(255,255,255,0.10)',
        borderRadius: 12,
        boxShadow: '0 16px 48px rgba(0,0,0,0.65)',
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <div
        className="px-3.5 py-2.5 flex items-center justify-between"
        style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}
      >
        <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'rgba(255,255,255,0.35)' }}>
          Voice
        </span>
        {/* Provider pill */}
        {ELEVEN_CONFIG.key ? (
          <span
            className="text-[10px] font-medium px-2 py-0.5 rounded-full"
            style={{ background: 'rgba(139,92,246,0.15)', border: '1px solid rgba(139,92,246,0.35)', color: 'rgba(196,181,253,0.85)' }}
          >
            ElevenLabs
          </span>
        ) : isWebSpeechSupported() ? (
          <span
            className="text-[10px] font-medium px-2 py-0.5 rounded-full"
            style={{ background: 'rgba(20,184,166,0.12)', border: '1px solid rgba(20,184,166,0.3)', color: 'rgba(94,234,212,0.85)' }}
          >
            Browser · free
          </span>
        ) : (
          <span
            className="text-[10px] font-medium px-2 py-0.5 rounded-full"
            style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.35)' }}
          >
            No TTS
          </span>
        )}
      </div>

      {/* Voice list */}
      <div className={`py-1 ${!ELEVEN_CONFIG.key ? 'opacity-40 pointer-events-none select-none' : ''}`}>
        {VOICE_PRESETS.map((preset) => {
          const active = selectedVoiceId === preset.id
          return (
            <button
              key={preset.id}
              onClick={() => pickVoice(preset.id)}
              className="w-full flex items-center gap-3 px-3.5 py-2 text-left transition-colors hover:bg-white/[0.04]"
            >
              {/* Active indicator */}
              <span
                className="flex-shrink-0 w-4 h-4 rounded-full flex items-center justify-center"
                style={{
                  background: active ? 'rgba(20,184,166,0.2)' : 'transparent',
                  border: active ? '1px solid rgba(20,184,166,0.6)' : '1px solid rgba(255,255,255,0.12)',
                }}
              >
                {active && <Check size={9} style={{ color: '#2dd4bf' }} />}
              </span>
              <div className="min-w-0">
                <div
                  className="text-[13px] font-medium"
                  style={{ color: active ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.6)' }}
                >
                  {preset.label}
                </div>
                <div className="text-[10px]" style={{ color: 'rgba(255,255,255,0.28)' }}>
                  {preset.desc}
                </div>
              </div>
            </button>
          )
        })}
      </div>
      {!ELEVEN_CONFIG.key && (
        <p className="px-3.5 pb-2 text-[10px]" style={{ color: 'rgba(255,255,255,0.22)' }}>
          Voice selection requires an ElevenLabs key — using your system voice.
        </p>
      )}

      {/* Speed */}
      <div style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
        <div
          className="px-3.5 pt-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: 'rgba(255,255,255,0.35)' }}
        >
          Speed
        </div>
        <div className="flex gap-1.5 px-3.5 pb-3">
          {SPEED_PRESETS.map(({ value, label }) => {
            const active = selectedSpeed === value
            return (
              <button
                key={value}
                onClick={() => pickSpeed(value)}
                className="flex-1 py-1.5 rounded-lg text-[12px] font-medium transition-colors"
                style={{
                  background: active ? 'rgba(20,184,166,0.15)' : 'rgba(255,255,255,0.04)',
                  border: active ? '1px solid rgba(20,184,166,0.4)' : '1px solid rgba(255,255,255,0.07)',
                  color: active ? '#2dd4bf' : 'rgba(255,255,255,0.45)',
                }}
              >
                {label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Wake Word */}
      <div style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
        <div
          className="px-3.5 pt-2.5 pb-1 flex items-center justify-between"
        >
          <span
            className="text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'rgba(255,255,255,0.35)' }}
          >
            Wake Word
          </span>
          <span
            className="text-[10px] font-medium px-2 py-0.5 rounded-full"
            style={{
              background: 'rgba(255,255,255,0.04)',
              border: '1px solid rgba(255,255,255,0.10)',
              color: 'rgba(255,255,255,0.30)',
            }}
          >
            {isWakeWordSupported() ? 'Enabled' : 'Desktop only'}
          </span>
        </div>
        <p className="px-3.5 pb-3 text-[11px] leading-relaxed" style={{ color: 'rgba(255,255,255,0.28)' }}>
          {isWakeWordSupported()
            ? 'Say "FlowAgent" to open the panel and start recording.'
            : 'Wake word requires the FlowAgent desktop app. Use the mic button or keyboard shortcut in browser.'}
        </p>
      </div>
    </div>
  )
}
