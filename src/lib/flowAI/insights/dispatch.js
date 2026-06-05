// src/lib/flowAI/insights/dispatch.js
//
// Notification dispatch matrix (Closing-the-Gap §8). Given a stored insight,
// decide where it goes based on the user's preferences, frequency, and quiet
// hours. In-app fires immediately (a window event the UI listens for). Telegram
// and email need the §1 worker/bot to actually send, so they report "pending"
// here rather than pretending to deliver.

import { getPrefs } from '../../money/notificationPrefs.js'

const TRIGGER_CATEGORY = {
  safe_to_spend: 'safe_to_spend',
  surplus_detected: 'surplus',
  bill_shortfall: 'bill',
  goal_milestone: 'goal',
  large_transaction: 'large_txn',
  monthly_close: 'monthly_wrap',
  saved_route_added: 'cross_module',
  price_alert_hit: 'cross_module',
  news_digest: 'news',
  plaid_needs_reauth: 'plaid_reauth',
}

// Categories that bypass quiet hours and batching (§8).
export const CRITICAL_CATEGORIES = ['bill', 'large_txn', 'plaid_reauth']

export function mapTriggerToCategory(trigger) {
  return TRIGGER_CATEGORY[trigger] || 'cross_module'
}

export function inQuietHours(now = new Date()) {
  const q = getPrefs().quietHours
  if (!q || !q.enabled) return false
  const cur = now.getHours() * 60 + now.getMinutes()
  const [sh, sm] = String(q.start || '22:00').split(':').map(Number)
  const [eh, em] = String(q.end || '08:00').split(':').map(Number)
  const start = sh * 60 + sm
  const end = eh * 60 + em
  if (start === end) return false
  return start < end ? cur >= start && cur < end : cur >= start || cur < end // overnight window
}

function fireInApp(insight) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('mf2:notify', { detail: { insight } }))
  }
}

/**
 * Route an insight to channels per preferences. Pure-ish: only side effect is
 * the in-app window event. Returns a record of what happened (for tests/logs).
 */
export function dispatchInsight(insight) {
  const prefs = getPrefs()
  const category = mapTriggerToCategory(insight.trigger)
  const pref = prefs.categories[category] || { channels: ['in_app'], frequency: 'real-time' }
  const channels = pref.channels || []
  const frequency = pref.frequency || 'real-time'
  const critical = CRITICAL_CATEGORIES.includes(category)

  if (frequency === 'off') return { dispatched: false, category, reason: 'off' }
  if (frequency !== 'real-time' && !critical) {
    return { dispatched: false, category, reason: 'batched', frequency } // picked up by the digest
  }
  if (inQuietHours() && !critical) {
    return { dispatched: false, category, reason: 'quiet_hours', queuedUntil: prefs.quietHours.end }
  }

  const fired = []
  for (const ch of channels) {
    if (ch === 'in_app') {
      fireInApp(insight)
      fired.push('in_app')
    } else if (ch === 'email') {
      // Email digest routes through the connected Gmail integration. Real send
      // is wired with the §1 mailer; mark pending until then.
      fired.push('gmail_pending')
    } else {
      // telegram: routes through the MCP Telegram integration. Real send needs §1.
      fired.push(`${ch}_pending`)
    }
  }
  return { dispatched: fired.length > 0, category, channels: fired }
}
