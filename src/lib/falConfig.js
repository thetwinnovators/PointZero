const KEY_STORAGE = 'flowmap.fal.key'

function readKey() {
  try { return localStorage.getItem(KEY_STORAGE) || '' } catch { return '' }
}

export const FAL_CONFIG = { key: readKey() }

export function setFalKey(key) {
  FAL_CONFIG.key = key || ''
  try {
    if (key) localStorage.setItem(KEY_STORAGE, key)
    else localStorage.removeItem(KEY_STORAGE)
  } catch { /* in-memory only */ }
  _keyListeners.forEach(fn => fn(FAL_CONFIG.key))
}

const _keyListeners = new Set()

export function onFalKeyChange(fn) {
  _keyListeners.add(fn)
  return () => _keyListeners.delete(fn)
}
