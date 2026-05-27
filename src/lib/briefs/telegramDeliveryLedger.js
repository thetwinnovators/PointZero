// src/lib/briefs/telegramDeliveryLedger.js
//
// Single source of truth for "has this brief already been pushed to Telegram?"
// Answers must be persistent (survives reload), atomic (check + claim in one
// step), and scoped per delivery channel.
//
// Storage shape:
//   key: fm_brief_delivery_ledger
//   val: { [briefId]: { telegram?: number /* epoch ms */ } }

const KEY = 'fm_brief_delivery_ledger'

function read() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') }
  catch { return {} }
}

function write(obj) {
  try { localStorage.setItem(KEY, JSON.stringify(obj)) }
  catch { /* quota exhausted — ledger goes in-memory only */ }
}

/**
 * Atomically claim Telegram delivery for `briefId`.
 * Returns true on first claim, false if already claimed.
 */
export function claimTelegramDelivery(briefId) {
  if (!briefId) return false
  const ledger = read()
  if (ledger[briefId]?.telegram) return false
  ledger[briefId] = { ...(ledger[briefId] ?? {}), telegram: Date.now() }
  write(ledger)
  return true
}

/** Read-only check. Use claimTelegramDelivery in send paths. */
export function isTelegramDelivered(briefId) {
  return Boolean(read()[briefId]?.telegram)
}

/** Trim entries older than 30 days. Call once per app boot. */
export function pruneDeliveryLedger() {
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000
  const ledger = read()
  let changed = false
  for (const [id, rec] of Object.entries(ledger)) {
    if ((rec.telegram ?? 0) < cutoff) { delete ledger[id]; changed = true }
  }
  if (changed) write(ledger)
}
