// src/lib/money/userName.js
//
// Best-effort current user's first name for greetings. Reads the FlowAgent
// profile `firstName` from the global store; returns '' when it isn't set so
// callers can fall back to a nameless greeting. Guarded + tiny so Money Flow
// stays decoupled (no hard dependency on the store's shape).

import { useStore } from '../../store/useStore.js'

export function getUserName() {
  try {
    const s = typeof useStore.getState === 'function' ? useStore.getState() : null
    const n = s?.firstName ?? s?.profile?.firstName ?? ''
    return String(n || '').trim()
  } catch {
    return ''
  }
}
