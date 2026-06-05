// src/lib/flowAI/insights/lifecycle.js
//
// Insight lifecycle (Closing-the-Gap §6). Relative age labels, an in-app
// expiration cron (mark expired insights stale, prune old ones), and snapshot
// drift re-validation so an insight goes stale when the facts it cited change.

import { getActiveInsights, markStale, prune } from './store.js'
import { TRIGGERS } from './triggers.js'
import { HIGH_STAKES_TRIGGERS } from './constants.js'
import { runTrigger } from './engine.js'

const EXPIRE_INTERVAL = 5 * 60 * 1000

/** Relative age string per §6 table. Absolute timestamps shown on hover by UI. */
export function ageLabel(iso) {
  const ms = Date.now() - new Date(iso).getTime()
  if (Number.isNaN(ms) || ms < 0) return 'Just now'
  const min = Math.floor(ms / 60000)
  if (min < 1) return 'Just now'
  if (min < 60) return `${min}m ago`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}h ago`
  const days = Math.floor(hr / 24)
  if (days === 1) return 'Yesterday'
  if (days < 7) return `${days}d ago`
  return '1w+ ago'
}

function numericDrift(a, b) {
  const an = Number(a)
  const bn = Number(b)
  if (!Number.isFinite(an) || !Number.isFinite(bn)) return 0
  if (an === 0) return bn === 0 ? 0 : 1
  return Math.abs(bn - an) / Math.abs(an)
}

/** Re-run an active insight's trigger and, if its key fact drifted >20%, stale it. */
export function revalidate(insight) {
  const trigger = TRIGGERS.find((t) => t.id === insight.trigger)
  if (!trigger) return
  let fresh
  try {
    fresh = trigger.evaluate()
  } catch {
    return
  }
  // Trigger no longer fires (condition cleared) → the insight's premise is gone.
  if (!fresh) {
    markStale(insight.id, 'data_changed')
    return
  }
  const before = insight.trigger_payload?.amount ?? insight.trigger_payload?.total ?? insight.trigger_payload?.safe
  const after = fresh.payload?.amount ?? fresh.payload?.total ?? fresh.payload?.safe
  if (before != null && after != null && numericDrift(before, after) > 0.2) {
    if (HIGH_STAKES_TRIGGERS.includes(insight.trigger)) {
      runTrigger(trigger, fresh) // regenerate with current numbers
      markStale(insight.id, 'replaced')
    } else {
      markStale(insight.id, 'data_changed')
    }
  }
}

export function revalidateAll() {
  for (const i of getActiveInsights()) revalidate(i)
}

/** Mark expired insights stale and prune old ones. */
export function expireTick() {
  const now = Date.now()
  for (const i of getActiveInsights()) {
    if (i.expires_at && new Date(i.expires_at).getTime() < now) {
      markStale(i.id, 'expired')
    }
  }
  prune()
}

let timer = null
export function startExpirationCron() {
  if (timer) return () => {}
  expireTick()
  timer = setInterval(expireTick, EXPIRE_INTERVAL)
  return () => {
    clearInterval(timer)
    timer = null
  }
}
