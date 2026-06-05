// Higgsfield / HF token kept in memory only. Never persisted to localStorage;
// any legacy copy is purged on load. Set at runtime via setHfToken.

const KEY_STORAGE = 'flowagent.hf.token'
try {
  if (typeof localStorage !== 'undefined') localStorage.removeItem(KEY_STORAGE)
} catch {
  /* ignore */
}

export const HF_CONFIG = { token: '' }

const _tokenListeners = new Set()

export function onHfTokenChange(fn) {
  _tokenListeners.add(fn)
  return () => _tokenListeners.delete(fn)
}

export function setHfToken(token) {
  HF_CONFIG.token = token || ''
  _tokenListeners.forEach((fn) => fn(HF_CONFIG.token))
}
