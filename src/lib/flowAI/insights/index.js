// src/lib/flowAI/insights/index.js
//
// Insights engine entry (Closing-the-Gap §5/§6). Starts the proactive loop:
// evaluate triggers on boot + on an interval, run the expiration cron, and
// re-validate active insights so they go stale when facts drift. In DEV, exposes
// window.__flowAIInsights for the spec's acceptance checks.

import { evaluateAll, runTrigger } from './engine.js'
import { startExpirationCron, revalidateAll, ageLabel } from './lifecycle.js'
import { validate } from './validator.js'
import * as store from './store.js'

const EVAL_INTERVAL = 2 * 60 * 1000

let started = false

export function startInsightsEngine() {
  if (started) return () => {}
  started = true
  const stopCron = startExpirationCron()
  evaluateAll()
  const t = setInterval(() => {
    evaluateAll()
    revalidateAll()
  }, EVAL_INTERVAL)
  return () => {
    clearInterval(t)
    stopCron()
    started = false
  }
}

export { evaluateAll, runTrigger, validate, ageLabel }
export const insightsStore = store

if (import.meta.env?.DEV && typeof window !== 'undefined') {
  window.__flowAIInsights = {
    evaluate: evaluateAll,
    revalidate: revalidateAll,
    list: store.getInsights,
    active: store.getActiveInsights,
    dismiss: store.dismiss,
    markActedOn: store.markActedOn,
    clearHistory: store.clearHistory,
    validate,
    ageLabel,
  }
}
