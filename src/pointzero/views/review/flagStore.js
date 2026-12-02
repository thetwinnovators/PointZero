// src/pointzero/views/review/flagStore.js — which passage is being marked as
// incorrect (RV-4). The right-click menu opens it; FlagDialog shows it.

let state = null
const listeners = new Set()
export function subscribeFlag(fn) { listeners.add(fn); return () => listeners.delete(fn) }
export function getFlag() { return state }
/** Open the dialog for a passage of one target (problemStatement, problemDiscovery, stage3, …). */
export function openFlag(f) { state = f; for (const fn of listeners) fn(state) }
export function closeFlag() { state = null; for (const fn of listeners) fn(state) }
