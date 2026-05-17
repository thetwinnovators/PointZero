const KEY_ID_STORAGE     = 'flowmap.higgsfield.keyId'
const KEY_SECRET_STORAGE = 'flowmap.higgsfield.keySecret'

function read(k) { try { return localStorage.getItem(k) || '' } catch { return '' } }

export const HIGGSFIELD_CONFIG = {
  keyId:     read(KEY_ID_STORAGE),
  keySecret: read(KEY_SECRET_STORAGE),
}

export function setHiggsfieldCreds(keyId, keySecret) {
  HIGGSFIELD_CONFIG.keyId     = keyId     || ''
  HIGGSFIELD_CONFIG.keySecret = keySecret || ''
  try {
    if (keyId)     localStorage.setItem(KEY_ID_STORAGE,     keyId)
    else           localStorage.removeItem(KEY_ID_STORAGE)
    if (keySecret) localStorage.setItem(KEY_SECRET_STORAGE, keySecret)
    else           localStorage.removeItem(KEY_SECRET_STORAGE)
  } catch { /* in-memory only */ }
  _listeners.forEach(fn => fn(HIGGSFIELD_CONFIG))
}

// Compat shim — called by FlowCreatePanel to check if creds are present
export function isConnected() {
  return Boolean(HIGGSFIELD_CONFIG.keyId && HIGGSFIELD_CONFIG.keySecret)
}

const _listeners = new Set()

export function onHiggsfieldKeyChange(fn) {
  _listeners.add(fn)
  return () => _listeners.delete(fn)
}
