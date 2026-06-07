// src/lib/sync/shareIdentity.js
// User-chosen sharing identity. The username replaces the static
// VITE_INSTANCE_ID as the x-instance header in sharedSync.js.

const USERNAME_KEY = 'flowagent.share.username'
const DEVICE_KEY   = 'flowagent.share.deviceKey'

/** The current sharing username — user-set, else the env default, else 'local'. */
export function getUsername() {
  try {
    const v = localStorage.getItem(USERNAME_KEY)
    if (v && v.trim()) return v.trim()
  } catch { /* ignore */ }
  return import.meta.env.VITE_INSTANCE_ID || 'local'
}

/** Persist a chosen username (trimmed). */
export function setUsername(name) {
  const clean = String(name || '').trim()
  if (!clean) return
  try { localStorage.setItem(USERNAME_KEY, clean) } catch { /* ignore */ }
}

/** A stable per-install random key (lets us tell "me re-registering" from "someone else"). */
export function getDeviceKey() {
  try {
    let v = localStorage.getItem(DEVICE_KEY)
    if (!v) {
      v = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
      localStorage.setItem(DEVICE_KEY, v)
    }
    return v
  } catch {
    return 'nodevice'
  }
}

/** Soft check: is this name already used by another member in the presence list? */
export function isUsernameTaken(name, peers = []) {
  const want = String(name || '').trim().toLowerCase()
  return peers.some((p) => String(p.instance || '').toLowerCase() === want)
}
