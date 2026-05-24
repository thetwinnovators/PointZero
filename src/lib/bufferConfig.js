// Buffer API key — stored in localStorage so the user can set it
// from the Connections page without needing .env.local or a server restart.
// API docs: https://developers.buffer.com/guides/getting-started.html

const KEY_STORAGE = 'flowagent.buffer.key'

function readKey() {
  try {
    return localStorage.getItem(KEY_STORAGE) || import.meta.env?.VITE_BUFFER_API_KEY || ''
  } catch {
    return import.meta.env?.VITE_BUFFER_API_KEY || ''
  }
}

export const BUFFER_CONFIG = { key: readKey() }

const _listeners = new Set()

export function onBufferKeyChange(fn) {
  _listeners.add(fn)
  return () => _listeners.delete(fn)
}

export function setBufferKey(key) {
  BUFFER_CONFIG.key = key || ''
  try {
    if (typeof localStorage !== 'undefined') {
      if (BUFFER_CONFIG.key) localStorage.setItem(KEY_STORAGE, BUFFER_CONFIG.key)
      else localStorage.removeItem(KEY_STORAGE)
    }
  } catch {}
  _listeners.forEach(fn => fn(BUFFER_CONFIG.key))
}
