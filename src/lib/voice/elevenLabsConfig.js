// ElevenLabs API key — stored in localStorage so the user can set it once
// from the Connections page without needing a .env.local file or a server
// restart.  The key is included in every /api/tts request body; the Vite
// middleware uses it as a fallback when ELEVENLABS_API_KEY is not set in env.
//
// Security note: this is a local dev tool.  The key travels only between the
// browser and localhost; it is never exposed to any external party.

const KEY_STORAGE = 'flowagent.elevenlabs.key'

function readKey() {
  try { return localStorage.getItem(KEY_STORAGE) || '' } catch { return '' }
}

export const ELEVEN_CONFIG = { key: readKey() }

const _listeners = new Set()

export function onElevenKeyChange(fn) {
  _listeners.add(fn)
  return () => _listeners.delete(fn)
}

export function setElevenKey(key) {
  ELEVEN_CONFIG.key = key || ''
  try {
    if (typeof localStorage !== 'undefined') {
      if (ELEVEN_CONFIG.key) {
        localStorage.setItem(KEY_STORAGE, ELEVEN_CONFIG.key)
      } else {
        localStorage.removeItem(KEY_STORAGE)
      }
    }
  } catch { /* runtime value still applies for this session */ }
  _listeners.forEach(fn => fn(ELEVEN_CONFIG.key))
}
