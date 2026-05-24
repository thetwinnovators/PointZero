// YouTube Data API v3 key — stored in localStorage so the user can set it
// from the Connections page without needing .env.local or a server restart.
// Falls back to VITE_YOUTUBE_API_KEY if set in the environment.

const KEY_STORAGE = 'flowagent.youtube.key'

function readKey() {
  try {
    return localStorage.getItem(KEY_STORAGE) || import.meta.env?.VITE_YOUTUBE_API_KEY || ''
  } catch {
    return import.meta.env?.VITE_YOUTUBE_API_KEY || ''
  }
}

export const YOUTUBE_CONFIG = { key: readKey() }

const _listeners = new Set()

export function onYoutubeKeyChange(fn) {
  _listeners.add(fn)
  return () => _listeners.delete(fn)
}

export function setYoutubeKey(key) {
  YOUTUBE_CONFIG.key = key || ''
  try {
    if (typeof localStorage !== 'undefined') {
      if (YOUTUBE_CONFIG.key) localStorage.setItem(KEY_STORAGE, YOUTUBE_CONFIG.key)
      else localStorage.removeItem(KEY_STORAGE)
    }
  } catch {}
  _listeners.forEach(fn => fn(YOUTUBE_CONFIG.key))
}
