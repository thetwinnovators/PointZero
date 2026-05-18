// src/notifications/toastStore.js
// Module-level pub-sub for ephemeral toast notifications.
// Used by useNotifications to fire toasts when new alerts arrive,
// and by ToastContainer to render them.

const _listeners = new Set()
const _toasts = []  // mutable shared array

function _notify() {
  const snap = [..._toasts]
  for (const fn of _listeners) fn(snap)
}

/**
 * Show a toast. Returns the toast ID. Auto-dismisses after durationMs.
 * @param {{ severity: string, title: string, body?: string, durationMs?: number }} toast
 */
export function showToast({ severity, title, body, durationMs = 5_000 }) {
  const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  _toasts.push({ id, severity, title, body: body ?? null, durationMs })
  _notify()
  setTimeout(() => dismissToast(id), durationMs)
  return id
}

/** Remove a toast by ID. */
export function dismissToast(id) {
  const idx = _toasts.findIndex((t) => t.id === id)
  if (idx !== -1) { _toasts.splice(idx, 1); _notify() }
}

/**
 * Subscribe to toast list changes. Fires immediately with current list.
 * Returns an unsubscribe function.
 */
export function subscribeToasts(fn) {
  _listeners.add(fn)
  fn([..._toasts])
  return () => _listeners.delete(fn)
}

/** For tests only — clears all toasts and notifies. */
export function _reset() {
  _toasts.length = 0
  _notify()
}
