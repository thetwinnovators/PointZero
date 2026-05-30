// src/lib/sync/syncStatus.bus.js
// Lightweight pub/sub bus for shared KB sync status events.
// sharedSync.js calls emitSyncEvent(); SyncStatus.jsx subscribes with onSyncEvent().

const _listeners = new Set()

export const SyncEvent = Object.freeze({
  PUSH_START:       'push:start',
  PUSH_OK:          'push:ok',
  PUSH_ERROR:       'push:error',
  PULL_START:       'pull:start',
  PULL_OK:          'pull:ok',
  PULL_ERROR:       'pull:error',
  SKIPPED:          'skipped',          // VITE_SHARE_WORKER_URL not configured — no-op sync
  RETRY:            'retry',            // user clicked "retry" in SyncStatus pill
  PRESENCE_UPDATE:  'presence:update',  // detail = Array<{ instance, last_seen, label }>
})

/**
 * Emit a sync lifecycle event.
 * @param {string} event  — one of SyncEvent.*
 * @param {any}   [detail]
 */
export function emitSyncEvent(event, detail) {
  _listeners.forEach(fn => {
    try { fn(event, detail) } catch { /* isolated — one bad listener won't block others */ }
  })
}

/**
 * Subscribe to sync events.
 * @param {(event: string, detail?: any) => void} fn
 * @returns {() => void} unsubscribe function
 */
export function onSyncEvent(fn) {
  _listeners.add(fn)
  return () => _listeners.delete(fn)
}
