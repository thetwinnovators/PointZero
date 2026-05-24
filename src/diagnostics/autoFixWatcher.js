// src/diagnostics/autoFixWatcher.js
import { onErrorsChange, getFixGuidance } from './errorStore.js'
import { triageError } from './errorFixer.js'

let lastSeenId = null
let notifyCount = 0
let lastNotifyTime = 0
const RATE_LIMIT_MS = 30_000   // max 1 notification per 30s

export function initAutoFixWatcher() {
  onErrorsChange((errors) => {
    // Respect the user's autofix policy setting
    const policy = (() => {
      try { return localStorage.getItem('fm_autofix_policy') || 'notify' } catch { return 'notify' }
    })()
    if (policy === 'off') return
    if (!errors.length) return
    const newest = errors[errors.length - 1]
    if (!newest || newest.id === lastSeenId) return
    if (newest.fixStatus && newest.fixStatus !== 'none') return
    lastSeenId = newest.id

    // Rate-limit: skip if we notified very recently
    const now = Date.now()
    if (now - lastNotifyTime < RATE_LIMIT_MS) return
    lastNotifyTime = now

    const plan = triageError(newest)
    if (plan.kind === 'none') return

    const guidance = getFixGuidance(newest)

    window.dispatchEvent(new CustomEvent('fm-autofix-proposal', {
      detail: {
        errorId:   newest.id,
        errorType: newest.type ?? 'error',
        category:  guidance.category ?? 'Unknown',
        severity:  guidance.severity ?? 'medium',
        message:   (newest.message ?? '').slice(0, 200),
        plan,
        route:     newest.routePath ?? '',
      },
    }))
  })
}
