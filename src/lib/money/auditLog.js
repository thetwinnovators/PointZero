// Money Flow — Audit Log (v1: localStorage)
// Upgradeable to SQLite/IndexedDB in a later phase without changing the API surface.
//
// Storage key : 'fm_money_audit_log'
// Max entries : 1000  (oldest entries trimmed when exceeded)

const STORAGE_KEY = 'fm_money_audit_log'
const MAX_ENTRIES = 1000

// ── Private helpers ───────────────────────────────────────────────────────────

function generateId() {
  try {
    return crypto.randomUUID()
  } catch {
    return Date.now().toString(36) + Math.random().toString(36).slice(2)
  }
}

function readLog() {
  try {
    if (typeof localStorage === 'undefined') return []
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeLog(entries) {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries))
  } catch {
    // Quota exceeded or private-browsing restriction — silently swallow.
  }
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Append a compliance-routed money response to the audit log.
 *
 * @param {{
 *   module: 'cash'|'invest'|'plan'|'tax'|'property'|'umbrella',
 *   userQuestion: string,
 *   draftResponse: string,
 *   classification: string,
 *   finalResponse: string,
 *   wasRewritten: boolean,
 *   wasBlocked: boolean,
 * }} params
 * @returns {string} The generated entry id.
 */
export function logMoneyResponse({
  module,
  userQuestion,
  draftResponse,
  classification,
  finalResponse,
  wasRewritten,
  wasBlocked,
}) {
  const id = generateId()
  const entry = {
    id,
    timestamp: Date.now(),
    module,
    userQuestion,
    draftResponse,
    classification,
    finalResponse,
    wasRewritten: !!wasRewritten,
    wasBlocked: !!wasBlocked,
    userAction: null,
  }

  const entries = readLog()
  entries.unshift(entry) // newest first in storage

  // Trim to MAX_ENTRIES (keep the most recent)
  if (entries.length > MAX_ENTRIES) {
    entries.splice(MAX_ENTRIES)
  }

  writeLog(entries)
  return id
}

/**
 * Return all audit log entries, newest first.
 * @returns {object[]}
 */
export function getAuditLog() {
  return readLog()
}

/**
 * Return aggregate statistics over the audit log.
 * @returns {{ total: number, byClassification: Record<string,number>, rewrittenCount: number, blockedCount: number }}
 */
export function getAuditStats() {
  const entries = readLog()
  const byClassification = {}
  let rewrittenCount = 0
  let blockedCount = 0

  for (const entry of entries) {
    const cls = entry.classification || 'unknown'
    byClassification[cls] = (byClassification[cls] ?? 0) + 1
    if (entry.wasRewritten) rewrittenCount++
    if (entry.wasBlocked) blockedCount++
  }

  return {
    total: entries.length,
    byClassification,
    rewrittenCount,
    blockedCount,
  }
}

/**
 * Wipe the entire audit log. For testing only.
 */
export function clearAuditLog() {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_KEY)
    }
  } catch {
    // ignore
  }
}
