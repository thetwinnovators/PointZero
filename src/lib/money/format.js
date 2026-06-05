// src/lib/money/format.js
//
// Canonical money-formatting helpers for the Money Flow modules. Consolidates
// the fmtDollar implementations that were copy-pasted across the moneyFlow
// views/components (App-Wide Audit I2.3).

/**
 * Compact dollar amount: "$1.2k" for magnitudes >= 1000, "$950" otherwise,
 * and "$—" when the value is null/undefined.
 * @param {number|null|undefined} n
 * @returns {string}
 */
export function fmtDollar(n) {
  if (n == null) return '$—'
  const abs = Math.abs(n)
  if (abs >= 1000) return `$${(n / 1000).toFixed(1)}k`
  return `$${Math.round(n)}`
}

/**
 * Full currency with thousands separators and no decimals: "$1,234".
 * Returns "$0" for null/0. Use where exact amounts matter (e.g. Master Plan).
 * @param {number|null|undefined} n
 * @returns {string}
 */
export function fmtDollarFull(n) {
  if (!n) return '$0'
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(Math.round(n))
}

/**
 * Signed full-currency delta for month-over-month change lines: "+$2,140",
 * "-$340", or "$0" when flat/missing.
 * @param {number|null|undefined} n
 * @returns {string}
 */
export function fmtSignedDollar(n) {
  if (!n || Number.isNaN(n)) return '$0'
  return `${n > 0 ? '+' : '-'}${fmtDollarFull(Math.abs(n))}`
}

/**
 * Whole-number-ish percent: fmtPercent(78) -> "78%", fmtPercent(4.25, 2) -> "4.25%".
 * @param {number|null|undefined} n  percent value (78 means 78%)
 * @param {number} [digits=0]
 * @returns {string}
 */
export function fmtPercent(n, digits = 0) {
  if (n == null || Number.isNaN(n)) return '0%'
  return `${Number(n).toFixed(digits)}%`
}
