// Voice / TTS configuration. Same shape and persistence pattern as
// ollamaConfig.js — a runtime-mutable config object with localStorage-backed
// overrides so the gear-menu toggle survives reloads.
//
// To enable in the app:
//   1. Set ELEVENLABS_API_KEY in your environment (see vite-plugin-elevenlabs.js).
//   2. Restart `vite dev` so the plugin can read the env var.
//   3. Flip "Voice responses" on in the gear-menu.
//
// To change the voice (browse voices at https://elevenlabs.io/app/voice-library):
//   - Either edit the default `voiceId` below, or
//   - Call `setVoiceId('<voice-id>')` from the console / settings UI.
//
// Voice IDs are public ElevenLabs identifiers. The default below is "Rachel"
// (one of ElevenLabs' built-in legacy voices) — pick whatever fits your tone.

const ENABLED_KEY       = 'flowagent.voice.enabled'
const VOICE_ID_KEY      = 'flowagent.voice.voiceId'
const MODEL_ID_KEY      = 'flowagent.voice.modelId'
const SPEED_KEY         = 'flowagent.voice.speed'
const CONV_MODE_KEY     = 'flowagent.voice.conversationalMode'
const STT_MODE_KEY      = 'flowagent.voice.sttMode'
const SILENCE_MS_KEY    = 'flowagent.voice.silenceMs'

// Curated ElevenLabs premade voices — label → voiceId.
// These are ElevenLabs legacy/built-in voices available on any account.
export const VOICE_PRESETS = [
  { id: 'JBFqnCBsd6RMkjVDRZzb', label: 'Rachel',   desc: 'Neutral · female'      },
  { id: 'pNInz6obpgDQGcFmaJgB', label: 'Adam',     desc: 'Professional · male'   },
  { id: 'EXAVITQu4vr4xnSDxMaL', label: 'Bella',    desc: 'Warm · female'         },
  { id: 'ErXwobaYiN019PkySvjV', label: 'Antoni',   desc: 'Energetic · male'      },
  { id: 'MF3mGyEYCl7XYWbV9V6O', label: 'Elli',     desc: 'Calm · female'         },
]

export const SPEED_PRESETS = [
  { value: 0.75, label: 'Slow'   },
  { value: 1.0,  label: 'Normal' },
  { value: 1.25, label: 'Fast'   },
]

function readBoolOverride(key) {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(key)
    if (raw === null) return null
    return raw === 'true'
  } catch { return null }
}

function readStringOverride(key) {
  try {
    if (typeof localStorage === 'undefined') return null
    return localStorage.getItem(key)
  } catch { return null }
}

const _enabledOverride    = readBoolOverride(ENABLED_KEY)
const _voiceIdOverride    = readStringOverride(VOICE_ID_KEY)
const _modelIdOverride    = readStringOverride(MODEL_ID_KEY)
const _speedOverride      = readStringOverride(SPEED_KEY)
const _convModeOverride   = readBoolOverride(CONV_MODE_KEY)
const _sttModeOverride    = readStringOverride(STT_MODE_KEY)
const _silenceMsOverride  = readStringOverride(SILENCE_MS_KEY)

export const VOICE_CONFIG = {
  // Default OFF — speaking aloud is opt-in. User flips on in the gear menu
  // once ELEVENLABS_API_KEY is set on the dev server.
  enabled: _enabledOverride !== null ? _enabledOverride : false,

  // Default voice — "Rachel" (calm, neutral). Replace with any ElevenLabs voice id.
  voiceId: _voiceIdOverride || 'JBFqnCBsd6RMkjVDRZzb',

  // Low-latency multilingual model. Cheaper + faster than v3; quality is fine
  // for chat-length replies. Override via setVoiceModel('eleven_turbo_v2_5')
  // or 'eleven_multilingual_v2' for higher fidelity.
  modelId: _modelIdOverride || 'eleven_flash_v2_5',

  // Playback speed — passed as voice_settings.speed to ElevenLabs.
  // 1.0 is normal; supported range is roughly 0.5–2.0.
  speed: _speedOverride ? parseFloat(_speedOverride) : 1.0,

  // Real-time conversational mode — streaming STT + incremental TTS.
  // Persisted so the toggle survives reloads.
  conversationalMode: _convModeOverride !== null ? _convModeOverride : false,

  // STT model quality mode.
  // 'interactive' — fast, uses tiny.en Whisper via /api/stt-fast (lower latency)
  // 'accurate'    — better quality, uses base.en Whisper via /api/stt
  sttMode: (_sttModeOverride === 'accurate' || _sttModeOverride === 'interactive')
    ? _sttModeOverride
    : 'interactive',

  // Silence duration (ms) after the last isFinal speech result before the
  // conversational-voice mode auto-sends the accumulated transcript.
  // Range 300–2000 ms; default 900 ms.
  silenceMs: _silenceMsOverride ? Math.max(300, Math.min(2000, parseInt(_silenceMsOverride, 10))) : 900,
}

export function setVoiceEnabled(enabled) {
  VOICE_CONFIG.enabled = !!enabled
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ENABLED_KEY, String(!!enabled))
    }
  } catch { /* runtime override still applies for this session */ }
  // Broadcast so all mounted voice controls (SettingsMenu, QuickChatLauncher)
  // stay in sync without needing a shared context or store.
  try {
    window.dispatchEvent(new CustomEvent('fm-voice-enabled-change', { detail: !!enabled }))
  } catch {}
}

export function setVoiceId(voiceId) {
  VOICE_CONFIG.voiceId = String(voiceId || 'JBFqnCBsd6RMkjVDRZzb')
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(VOICE_ID_KEY, VOICE_CONFIG.voiceId)
    }
  } catch {}
}

export function setVoiceModel(modelId) {
  VOICE_CONFIG.modelId = String(modelId || 'eleven_flash_v2_5')
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MODEL_ID_KEY, VOICE_CONFIG.modelId)
    }
  } catch {}
}

export function setVoiceSpeed(speed) {
  const clamped = Math.max(0.5, Math.min(2.0, Number(speed) || 1.0))
  VOICE_CONFIG.speed = clamped
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SPEED_KEY, String(clamped))
    }
  } catch {}
}

export function setConversationalMode(enabled) {
  VOICE_CONFIG.conversationalMode = !!enabled
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CONV_MODE_KEY, String(!!enabled))
    }
  } catch {}
}

export function setSttMode(mode) {
  VOICE_CONFIG.sttMode = mode === 'interactive' ? 'interactive' : 'accurate'
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STT_MODE_KEY, VOICE_CONFIG.sttMode)
    }
  } catch {}
}

export function setSilenceMs(ms) {
  const clamped = Math.max(300, Math.min(2000, Math.round(Number(ms) || 900)))
  VOICE_CONFIG.silenceMs = clamped
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SILENCE_MS_KEY, String(clamped))
    }
  } catch {}
}
