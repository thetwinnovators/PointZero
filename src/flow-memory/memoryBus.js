// src/flow-memory/memoryBus.js
//
// A one-line pub-sub so every open chat surface learns about a permission
// request the moment it is created, instead of waiting for the next poll.
// Without it a suggestion raised in the side panel would sit invisible in the
// full-page chat until a timer fired — and a permission request the user has
// not been shown yet is the one thing this feature cannot afford.

import { flowMemoryApi } from './api.js'

const listeners = new Set()

/** Subscribe to "the pending queue may have changed". Returns an unsubscribe. */
export function subscribeMemory(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Tell every surface to re-read the pending queue. */
export function notifyMemoryChanged() {
  for (const fn of [...listeners]) {
    try { fn() } catch { /* a bad listener must not stop the others */ }
  }
}

/**
 * The call FlowAI makes when it wants to remember something.
 *
 * Returns the outcome so the caller can react, and wakes every chat surface so
 * a pending request is rendered immediately. This wrapper exists so no caller
 * writes to the memory API directly and forgets to announce it.
 *
 * @returns {Promise<{outcome:'pending'|'autosaved'|'muted', suggestion?, memory?, undoToken?}>}
 */
export async function requestMemorySave(input) {
  const res = await flowMemoryApi.suggest(input)
  notifyMemoryChanged()
  return res
}

/** Record a behavioural signal for trend detection. Never blocks the caller. */
export function recordTrendSignal(subject, kind = 'search', weight = 1) {
  if (!subject?.trim()) return Promise.resolve(null)
  return flowMemoryApi
    .recordSignal({ subject, kind, weight, occurredAt: new Date().toISOString() })
    .catch(() => null)
}
