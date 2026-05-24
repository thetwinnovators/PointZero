// src/lib/higgsfieldConfig.js
// Minimal in-memory credential stub.
// Credentials are now stored in ~/.flowagent/connections.json (read by daemon).
// This module holds a local copy hydrated by connectionsSync at startup so that
// UI components can read/subscribe without calling the daemon on every render.

let _keyId     = ''
let _keySecret = ''
const _listeners = new Set()

export const HIGGSFIELD_CONFIG = {
  get keyId()     { return _keyId     },
  get keySecret() { return _keySecret },
}

export function setHiggsfieldCreds(keyId, keySecret) {
  _keyId     = String(keyId     ?? '')
  _keySecret = String(keySecret ?? '')
  for (const fn of _listeners) fn({ keyId: _keyId, keySecret: _keySecret })
}

/** Returns an unsubscribe function. */
export function onHiggsfieldKeyChange(fn) {
  _listeners.add(fn)
  return () => _listeners.delete(fn)
}

export function isConnected() {
  return Boolean(_keyId && _keySecret)
}
