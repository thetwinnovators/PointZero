// src/lib/moneyFlow/moneyFlowAudit.js
// Local audit log for Money Flow recommendations.
// Stores up to MAX_ENTRIES in localStorage. Never synced externally.

const AUDIT_KEY = 'flowmap-mf-audit'
const MAX_ENTRIES = 20

/**
 * Record a recommendation interaction.
 * @param {{ feature: string, recommendation: string, action: string }} entry
 */
export function recordMoneyFlowAudit(entry) {
  try {
    const stored = JSON.parse(localStorage.getItem(AUDIT_KEY) ?? '[]')
    const entries = Array.isArray(stored) ? stored : []
    const newEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      feature: entry.feature ?? 'unknown',
      recommendation: entry.recommendation ?? '',
      action: entry.action ?? '',
    }
    const updated = [newEntry, ...entries].slice(0, MAX_ENTRIES)
    localStorage.setItem(AUDIT_KEY, JSON.stringify(updated))
  } catch { /* quota exceeded — skip */ }
}

/**
 * Get the audit log (most recent first).
 * @returns {Array<{id, timestamp, feature, recommendation, action}>}
 */
export function getMoneyFlowAuditLog() {
  try {
    const stored = JSON.parse(localStorage.getItem(AUDIT_KEY) ?? '[]')
    return Array.isArray(stored) ? stored : []
  } catch {
    return []
  }
}

/**
 * Clear the entire audit log.
 */
export function clearMoneyFlowAuditLog() {
  try {
    localStorage.removeItem(AUDIT_KEY)
  } catch { /* ignore */ }
}
