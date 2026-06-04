// src/lib/connections/healthLoop.js
//
// Interval health polling (§1.5). Polls every provider's checkHealth() and
// writes results to connectionsStore. Foreground 5 min, background 60 min,
// switched by tab visibility. Singleton — safe to call startHealthLoop() more
// than once (e.g. React StrictMode double-mount).

import { all } from './registry.js'
import { update } from './connectionsStore.js'

const FOREGROUND_INTERVAL = 5 * 60 * 1000
const BACKGROUND_INTERVAL = 60 * 60 * 1000

let timer = null
let interval = FOREGROUND_INTERVAL
let starts = 0

export async function refreshNow() {
  await Promise.all(
    all().map(async (p) => {
      try {
        update(p.id, await p.checkHealth())
      } catch (e) {
        update(p.id, { status: 'error', detail: String(e?.message || e) })
      }
    }),
  )
}

function schedule() {
  clearTimeout(timer)
  timer = setTimeout(async () => {
    await refreshNow()
    schedule()
  }, interval)
}

function onVisibility() {
  interval = document.hidden ? BACKGROUND_INTERVAL : FOREGROUND_INTERVAL
  schedule()
}

export function startHealthLoop() {
  starts += 1
  if (starts === 1) {
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
    refreshNow()
    schedule()
  }
  return () => {
    starts -= 1
    if (starts <= 0) {
      starts = 0
      clearTimeout(timer)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
    }
  }
}
