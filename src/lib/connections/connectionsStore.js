// src/lib/connections/connectionsStore.js
//
// Connections registry status cache (Closing-the-Gap §1.5). The health loop
// polls each provider's async checkHealth() and writes the result here; the UI
// and the §3 Flow.AI tools read the cached status synchronously. One store
// covers Share-with-Brother, Telegram, Email, Ollama, and Plaid.

import { useSyncExternalStore } from 'react'

const listeners = new Set()
let state = {} // { [providerId]: { status, detail, last_success, last_checked, metadata } }

export function getConnections() {
  return state
}

export function getConnection(id) {
  return state[id] || null
}

/** Merge a provider's latest health into the store. Preserves last_success. */
export function update(id, health = {}) {
  const prev = state[id] || {}
  const now = new Date().toISOString()
  state = {
    ...state,
    [id]: {
      status: health.status || 'unknown',
      detail: health.detail || '',
      last_success: health.status === 'connected' ? health.last_success || now : prev.last_success || health.last_success || null,
      last_checked: now,
      metadata: health.metadata || {},
    },
  }
  listeners.forEach((fn) => fn())
}

export function subscribe(fn) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function useConnections() {
  return useSyncExternalStore(subscribe, getConnections, getConnections)
}
