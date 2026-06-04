// Buffer API key. Loaded at startup from the server
// (~/.flowagent/connections.json) via loadConnectionsFromServer, or from
// VITE_BUFFER_API_KEY as a fallback. Kept in memory only — never persisted to
// localStorage (any legacy copy is purged on load).

const KEY_STORAGE = 'flowagent.buffer.key'
try {
  if (typeof localStorage !== 'undefined') localStorage.removeItem(KEY_STORAGE)
} catch {
  /* ignore */
}

export const BUFFER_CONFIG = { key: import.meta.env?.VITE_BUFFER_API_KEY || '' }

const _listeners = new Set()

export function onBufferKeyChange(fn) {
  _listeners.add(fn)
  return () => _listeners.delete(fn)
}

export function setBufferKey(key) {
  BUFFER_CONFIG.key = key || ''
  _listeners.forEach((fn) => fn(BUFFER_CONFIG.key))
}
