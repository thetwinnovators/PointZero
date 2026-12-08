// src/pointzero/ui/toastStore.js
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
 *
 * `actions` renders inline buttons — the autosave confirmation needs Undo and
 * View Memory, and a save the user cannot reverse from where they were told
 * about it is not really a confirmation. Each action receives the toast id so
 * it can dismiss itself after running.
 *
 * @param {{ severity: string, title: string, body?: string, durationMs?: number,
 *           actions?: Array<{ label: string, onClick: (id: string) => void }> }} toast
 */
export function showToast({ severity, title, body, durationMs = 5_000, actions }) {
  const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  // A toast with a way forward stays long enough to use it (user, 2026-12-08:
  // never a dead end, so a button that vanishes in 5 s does not count).
  if (actions?.length) durationMs = Math.max(durationMs, 12_000)
  _toasts.push({ id, severity, title, body: body ?? null, durationMs, actions: actions ?? null })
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
