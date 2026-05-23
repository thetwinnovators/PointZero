// src/lib/voice/webSpeechPlayer.js
// Free TTS fallback using the browser's built-in SpeechSynthesis API.
// No API key, no network — uses system voices. Called by player.js when
// no ElevenLabs key is configured in localStorage.

// Whether the current runtime supports the Web Speech API.
export function isWebSpeechSupported() {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  )
}

let _currentUtterance = null

export function cancelWebSpeech() {
  if (!isWebSpeechSupported()) return
  try { window.speechSynthesis.cancel() } catch {}
  _currentUtterance = null
}

// Pick the best English voice available on this system.
// Prefers local (offline) en-US voices first; falls back to any English voice.
// Returns null if no voices are loaded yet — the utterance will use the
// browser default in that case (still works, just won't be the nicest voice).
function pickEnglishVoice() {
  try {
    const voices = window.speechSynthesis.getVoices()
    if (!voices.length) return null
    return (
      voices.find(v => v.lang === 'en-US' && v.localService) ||
      voices.find(v => v.lang === 'en-US') ||
      voices.find(v => v.lang.startsWith('en-GB')) ||
      voices.find(v => v.lang.startsWith('en')) ||
      null
    )
  } catch { return null }
}

// Speak `text` and return a Promise that resolves when playback ends.
// `onPlayingChange(bool)` fires on start and end/error so player.js can
// propagate playing state to subscribers (e.g. FlowGraph edge pulse).
//
// `rate` maps directly to SpeechSynthesisUtterance.rate (0.1–10, normal=1.0),
// so VOICE_CONFIG.speed (0.75 / 1.0 / 1.25) works without conversion.
export function playTtsViaWebSpeech(text, { rate = 1.0, onPlayingChange } = {}) {
  return new Promise((resolve) => {
    if (!isWebSpeechSupported()) {
      resolve()
      return
    }

    cancelWebSpeech()

    const trimmed = String(text || '').trim().slice(0, 4500)
    if (!trimmed) { resolve(); return }

    const utterance = new SpeechSynthesisUtterance(trimmed)
    utterance.rate = typeof rate === 'number' && isFinite(rate) ? rate : 1.0
    utterance.lang = 'en-US'

    const voice = pickEnglishVoice()
    if (voice) utterance.voice = voice

    utterance.onstart = () => {
      if (_currentUtterance === utterance) onPlayingChange?.(true)
    }
    utterance.onend = () => {
      if (_currentUtterance === utterance) _currentUtterance = null
      onPlayingChange?.(false)
      resolve()
    }
    utterance.onerror = (e) => {
      if (_currentUtterance === utterance) _currentUtterance = null
      // 'canceled' / 'interrupted' are expected when cancelWebSpeech() is called
      if (e.error !== 'canceled' && e.error !== 'interrupted') {
        try { console.warn('[voice:webspeech]', e.error) } catch {}
      }
      onPlayingChange?.(false)
      resolve()
    }

    _currentUtterance = utterance
    window.speechSynthesis.speak(utterance)
  })
}
