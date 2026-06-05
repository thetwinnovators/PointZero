// ElevenLabs API key. Loaded at startup from the server
// (~/.flowagent/connections.json) via loadConnectionsFromServer; the /api/tts
// Vite middleware also falls back to the ELEVENLABS_API_KEY env var server-side.
// Kept in memory only — never persisted to localStorage (any legacy copy is purged).

const KEY_STORAGE = 'flowagent.elevenlabs.key'
try {
  if (typeof localStorage !== 'undefined') localStorage.removeItem(KEY_STORAGE)
} catch {
  /* ignore */
}

export const ELEVEN_CONFIG = { key: '' }

const _listeners = new Set()

export function onElevenKeyChange(fn) {
  _listeners.add(fn)
  return () => _listeners.delete(fn)
}

export function setElevenKey(key) {
  ELEVEN_CONFIG.key = key || ''
  _listeners.forEach((fn) => fn(ELEVEN_CONFIG.key))
}
