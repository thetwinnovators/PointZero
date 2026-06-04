// YouTube Data API v3 key. Loaded at startup from the server
// (~/.flowagent/connections.json via loadConnectionsFromServer), or from
// VITE_YOUTUBE_API_KEY as a fallback. The key is NOT persisted to localStorage —
// secrets stay out of the browser store. Any legacy localStorage copy is purged.

const LEGACY_KEY = 'flowagent.youtube.key'

// One-time cleanup of the old localStorage-persisted key.
try {
  if (typeof localStorage !== 'undefined') localStorage.removeItem(LEGACY_KEY)
} catch {
  /* ignore */
}

export const YOUTUBE_CONFIG = { key: import.meta.env?.VITE_YOUTUBE_API_KEY || '' }

const _listeners = new Set()

export function onYoutubeKeyChange(fn) {
  _listeners.add(fn)
  return () => _listeners.delete(fn)
}

// In-memory only. Server hydration (connections.json) calls this; no persistence.
export function setYoutubeKey(key) {
  YOUTUBE_CONFIG.key = key || ''
  _listeners.forEach((fn) => fn(YOUTUBE_CONFIG.key))
}
