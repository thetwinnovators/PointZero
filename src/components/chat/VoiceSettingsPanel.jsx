// src/components/chat/VoiceSettingsPanel.jsx
// Floating panel for voice preferences — voice selection and playback speed.
// Rendered by Composer; positioned above the voice-settings trigger button.
import { useEffect, useRef, useState } from 'react'
import { Check, Loader2, Play } from 'lucide-react'
import {
  VOICE_CONFIG,
  VOICE_PRESETS,
  SPEED_PRESETS,
  setVoiceId,
  setVoiceSpeed,
  setSttMode,
} from '../../lib/voice/voiceConfig.js'
import { ELEVEN_CONFIG, onElevenKeyChange } from '../../lib/voice/elevenLabsConfig.js'
import { isWebSpeechSupported } from '../../lib/voice/webSpeechPlayer.js'
import { isWakeWordSupported } from '../../lib/voice/voiceCapability.js'
import { playTtsForReply } from '../../lib/voice/player.js'

function VoiceRow({ preset, active, onPick, disabled }) {
  const [previewing, setPreviewing] = useState(false)
  const abortRef = useRef(null)

  async function handlePreview(e) {
    e.stopPropagation()
    // Abort any in-flight preview
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setPreviewing(true)
    try {
      // Pass voiceId directly — never mutate VOICE_CONFIG so the user's
      // permanent selection is not overwritten by the preview
      await playTtsForReply("Hi, I'm your FlowAgent assistant.", {
        signal: ctrl.signal,
        voiceId: preset.id,
        noReplay: true,   // previews must not pollute the "Replay last response" buffer
      })
    } catch {
      // aborted or failed — silent
    } finally {
      if (!ctrl.signal.aborted) setPreviewing(false)
    }
  }

  return (
    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-white/[0.04]">
      {/* Select area — clicking here picks the voice */}
      <button aria-label="Pick"
        onClick={onPick}
        className="flex items-center gap-3 flex-1 text-left min-w-0"
        disabled={disabled}
      >
        {/* Active indicator */}
        <span
          className="flex-shrink-0 w-4 h-4 rounded-full flex items-center justify-center"
          style={{
            background: active ? 'rgba(20,184,166,0.2)' : 'transparent',
            border: active ? '1px solid rgba(20,184,166,0.6)' : '1px solid rgba(255,255,255,0.12)',
          }}
        >
          {active && <Check size={9} style={{ color: 'var(--color-success)' }} />}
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
      {/* Preview button — only shown when ElevenLabs key is present */}
      {!disabled && (
        <button
          onClick={handlePreview}
          aria-label={`Preview ${preset.label} voice`}
          className="flex-shrink-0 p-1.5 rounded-md transition-colors hover:bg-white/[0.08]"
          style={{ color: previewing ? 'rgba(20,184,166,0.85)' : 'rgba(255,255,255,0.30)' }}
        >
          {previewing
            ? <Loader2 size={12} className="animate-spin" />
            : <Play size={12} />}
        </button>
      )}
    </div>
  )
}

export default function VoiceSettingsPanel({ anchorRef, onClose }) {
  const panelRef = useRef(null)
  const [selectedVoiceId, setSelectedVoiceId] = useState(VOICE_CONFIG.voiceId)
  const [selectedSpeed,   setSelectedSpeed]   = useState(VOICE_CONFIG.speed ?? 1.0)
  const [sttMode,         setSttModeState]    = useState(VOICE_CONFIG.sttMode ?? 'interactive')
  // Reactive ElevenLabs key state — re-reads whenever the user saves a key in
  // Connections so the voice-row disabled gate flips without a page reload.
  const [hasKey, setHasKey] = useState(!!ELEVEN_CONFIG.key)
  useEffect(() => onElevenKeyChange((k) => setHasKey(!!k)), [])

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

  function toggleSttMode() {
    const next = sttMode === 'accurate' ? 'interactive' : 'accurate'
    setSttModeState(next)
    setSttMode(next)
  }

  return (
    <div
      ref={panelRef}
      className="absolute bottom-full right-0 mb-2 z-50"
      style={{
        width: 260,
        background: '#0f1220',
        border: '1px solid var(--color-border-subtle)',
        borderRadius: 'var(--radius-lg)',
        boxShadow: '0 16px 48px rgba(0,0,0,0.65)',
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <div
        className="px-3.5 py-2.5 flex items-center justify-between"
        style={{ borderBottom: '1px solid var(--color-bg-glass-strong)' }}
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
      <div className="py-1">
        {VOICE_PRESETS.map((preset) => (
          <VoiceRow
            key={preset.id}
            preset={preset}
            active={selectedVoiceId === preset.id}
            onPick={() => pickVoice(preset.id)}
            disabled={!hasKey}
          />
        ))}
      </div>
      {!hasKey && (
        <p className="px-3.5 pb-2 text-[10px]" style={{ color: 'rgba(255,255,255,0.22)' }}>
          Voice selection requires an ElevenLabs key — add one in Connections.
        </p>
      )}

      {/* Speed */}
      <div style={{ borderTop: '1px solid var(--color-bg-glass-strong)' }}>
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
                  background: active ? 'rgba(20,184,166,0.15)' : 'var(--color-bg-glass)',
                  border: active ? '1px solid rgba(20,184,166,0.4)' : '1px solid var(--color-bg-glass-strong)',
                  color: active ? 'var(--color-success)' : 'rgba(255,255,255,0.45)',
                }}
              >
                {label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Transcription quality */}
      <div style={{ borderTop: '1px solid var(--color-bg-glass-strong)' }}>
        <div className="px-3.5 pt-2.5 pb-1 flex items-center justify-between">
          <span
            className="text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'rgba(255,255,255,0.35)' }}
          >
            Transcription
          </span>
          <button
            onClick={toggleSttMode}
            className="text-[10px] font-medium px-2 py-0.5 rounded-full transition-colors"
            style={{
              background: sttMode === 'accurate' ? 'rgba(139,92,246,0.12)' : 'rgba(20,184,166,0.10)',
              border: sttMode === 'accurate' ? '1px solid rgba(139,92,246,0.30)' : '1px solid rgba(20,184,166,0.25)',
              color: sttMode === 'accurate' ? 'rgba(196,181,253,0.85)' : 'rgba(94,234,212,0.85)',
            }}
          >
            {sttMode === 'accurate' ? 'Accurate' : 'Fast'}
          </button>
        </div>
        <p className="px-3.5 pb-3 text-[11px] leading-relaxed" style={{ color: 'rgba(255,255,255,0.28)' }}>
          {sttMode === 'accurate'
            ? 'Accurate — better quality, slight extra delay (base.en Whisper)'
            : 'Fast — lower latency, slightly lower accuracy on accents and technical terms (tiny.en Whisper)'}
        </p>
      </div>

      {/* Wake Word */}
      <div style={{ borderTop: '1px solid var(--color-bg-glass-strong)' }}>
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
              background: 'var(--color-bg-glass)',
              border: '1px solid var(--color-border-subtle)',
              color: 'rgba(255,255,255,0.30)',
            }}
          >
            {isWakeWordSupported() ? 'Enabled' : 'Desktop only'}
          </span>
        </div>
        {isWakeWordSupported() ? (
          <p className="px-3.5 pb-3 text-[11px] leading-relaxed" style={{ color: 'rgba(255,255,255,0.28)' }}>
            Say "FlowAgent" to open the panel and start recording.
          </p>
        ) : (
          <div className="px-3.5 pb-3">
            <p className="text-[11px] leading-relaxed" style={{ color: 'rgba(255,255,255,0.28)' }}>
              Wake word requires the FlowAgent desktop app. Use the mic button or keyboard shortcut in browser.
            </p>
            <a
              href="https://flowagent.app/download"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] underline mt-1 inline-block"
              style={{ color: 'rgba(94,234,212,0.75)' }}
            >
              Download the desktop app →
            </a>
          </div>
        )}
      </div>
    </div>
  )
}
