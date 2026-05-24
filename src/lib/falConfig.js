// src/lib/falConfig.js
// Minimal in-memory credential stub.
// Credentials are now stored in ~/.flowagent/connections.json (read by daemon).
// This module holds a local copy hydrated by connectionsSync at startup.

let _key = ''
const _listeners = new Set()

export const FAL_CONFIG = {
  get key() { return _key },
}

export function setFalKey(key) {
  _key = String(key ?? '')
  for (const fn of _listeners) fn(_key)
}

/** Returns an unsubscribe function. */
export function onFalKeyChange(fn) {
  _listeners.add(fn)
  return () => _listeners.delete(fn)
}
