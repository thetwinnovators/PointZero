// src/lib/flowAI/insights/validator.js
//
// The trust gate (Closing-the-Gap §5). Every currency amount in an insight must
// trace to a number present in its snapshot, and confidence must clear the
// threshold. This is what stops Flow.AI from inventing numbers — the single most
// important function in the spec.

import { CONFIDENCE_THRESHOLD } from './constants.js'

/** Pull $-prefixed currency amounts (handles $1,234.56 / $1234 / $1.2). */
export function extractCurrencyAmounts(text) {
  const out = []
  if (text == null) return out
  const re = /\$\s?([0-9][0-9,]*(?:\.[0-9]+)?)/g
  let m
  while ((m = re.exec(String(text))) !== null) {
    const n = parseFloat(m[1].replace(/,/g, ''))
    if (Number.isFinite(n)) out.push(n)
  }
  return out
}

/** Recursively collect every numeric value anywhere in the snapshot. */
function collectNumbers(value, acc = []) {
  if (value == null) return acc
  if (typeof value === 'number') {
    if (Number.isFinite(value)) acc.push(value)
    return acc
  }
  if (typeof value === 'string') {
    const re = /([0-9][0-9,]*(?:\.[0-9]+)?)/g
    let m
    while ((m = re.exec(value)) !== null) {
      const n = parseFloat(m[1].replace(/,/g, ''))
      if (Number.isFinite(n)) acc.push(n)
    }
    return acc
  }
  if (Array.isArray(value)) {
    for (const v of value) collectNumbers(v, acc)
    return acc
  }
  if (typeof value === 'object') {
    for (const v of Object.values(value)) collectNumbers(v, acc)
    return acc
  }
  return acc
}

/**
 * Validate a proposed insight against its snapshot.
 * @returns {{ valid: true } | { valid: false, reason: string }}
 */
export function validate(proposed, snapshot) {
  if (!proposed || !proposed.insight) return { valid: false, reason: 'empty' }
  if (typeof proposed.confidence !== 'number' || proposed.confidence < CONFIDENCE_THRESHOLD) {
    return { valid: false, reason: 'low_confidence' }
  }
  const claimed = extractCurrencyAmounts(proposed.insight)
  if (claimed.length) {
    const known = collectNumbers(snapshot)
    for (const n of claimed) {
      // Sign-insensitive match: insights show magnitudes, snapshots may be signed.
      const found = known.some((s) => Math.abs(Math.abs(s) - n) < 0.01)
      if (!found) return { valid: false, reason: `hallucinated_number_${Math.round(n)}` }
    }
  }
  return { valid: true }
}
