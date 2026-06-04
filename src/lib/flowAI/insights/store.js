// src/lib/flowAI/insights/store.js
//
// Insights store (Closing-the-Gap §5/§6). Reactive + persisted. Holds active /
// dismissed / acted / stale insights plus a small memory map the triggers use to
// avoid re-firing (last-seen goal %, seen transaction ids, etc.).

import { useSyncExternalStore } from 'react'

const KEY = 'mf2.insights'
const MAX = 200
const listeners = new Set()

function read() {
  if (typeof localStorage === 'undefined') return { insights: [], memory: {} }
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null')
    if (v && typeof v === 'object') {
      return { insights: Array.isArray(v.insights) ? v.insights : [], memory: v.memory || {} }
    }
  } catch {
    /* ignore */
  }
  return { insights: [], memory: {} }
}

let state = read()

function persist() {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(KEY, JSON.stringify(state))
    } catch {
      /* ignore quota */
    }
  }
  listeners.forEach((fn) => fn())
}

export function getInsights() {
  return state.insights
}
export function getActiveInsights() {
  return state.insights.filter((i) => i.status === 'active')
}
export function subscribe(fn) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/** Add an insight unless an active one with the same dedupe_key — or identical
 *  message text — already exists. The text guard stops near-duplicate observations
 *  (e.g. the same recurring charge across months) from stacking up. */
export function add(insight) {
  if (insight.dedupe_key && state.insights.some((i) => i.dedupe_key === insight.dedupe_key && i.status === 'active')) {
    return false
  }
  if (insight.insight && state.insights.some((i) => i.insight === insight.insight && i.status === 'active')) {
    return false
  }
  state = { ...state, insights: [insight, ...state.insights].slice(0, MAX) }
  persist()
  return true
}

function setStatus(id, patch) {
  state = { ...state, insights: state.insights.map((i) => (i.id === id ? { ...i, ...patch } : i)) }
  persist()
}
export function dismiss(id) {
  setStatus(id, { status: 'dismissed', dismissed_at: new Date().toISOString() })
}
export function markActedOn(id) {
  setStatus(id, { status: 'acted', acted_at: new Date().toISOString() })
}
export function markStale(id, reason) {
  setStatus(id, { status: 'stale', stale_reason: reason, stale_at: new Date().toISOString() })
}

/** Drop dismissed/stale/acted insights older than 30 days. */
export function prune() {
  const cutoff = Date.now() - 30 * 86400000
  const next = state.insights.filter((i) => {
    if (i.status === 'active') return true
    const t = new Date(i.stale_at || i.dismissed_at || i.acted_at || i.created_at || 0).getTime()
    return t > cutoff
  })
  if (next.length !== state.insights.length) {
    state = { ...state, insights: next }
    persist()
  }
}

export function getMemory() {
  return state.memory
}
export function setMemory(patch) {
  state = { ...state, memory: { ...state.memory, ...patch } }
  persist()
}

/** Settings → Privacy → Clear insight history (§6). */
export function clearHistory() {
  state = { insights: [], memory: {} }
  persist()
}

export function useInsights() {
  return useSyncExternalStore(subscribe, getInsights, getInsights)
}
