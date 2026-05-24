const KEY_STORAGE = 'flowagent.hf.token'

function readToken() {
  try { return localStorage.getItem(KEY_STORAGE) || '' } catch { return '' }
}

export const HF_CONFIG = { token: readToken() }

export function setHfToken(token) {
  HF_CONFIG.token = token || ''
  try {
    if (token) localStorage.setItem(KEY_STORAGE, token)
    else localStorage.removeItem(KEY_STORAGE)
  } catch { /* in-memory only */ }
  _tokenListeners.forEach(fn => fn(HF_CONFIG.token))
}

const _tokenListeners = new Set()

export function onHfTokenChange(fn) {
  _tokenListeners.add(fn)
  return () => _tokenListeners.delete(fn)
}
