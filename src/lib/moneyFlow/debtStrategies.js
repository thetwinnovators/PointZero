// src/lib/moneyFlow/debtStrategies.js
// Pure computation — no React, no UI imports.
// Debt payoff simulation for Avalanche, Snowball, and Hybrid strategies.
//
// Input debt shape: { id, label, balance, apr, minPayment }
// extraMonthly: additional $ beyond minimums applied to the front debt each month

const MAX_MONTHS = 600 // 50 years sentinel

// ── Guard helper ──────────────────────────────────────────────────────────────

function emptyResult() {
  return { monthsToPayoff: 0, totalInterestPaid: 0, payoffDate: new Date() }
}

function addMonths(date, n) {
  const d = new Date(date)
  d.setMonth(d.getMonth() + n)
  return d
}

// ── Core simulation ───────────────────────────────────────────────────────────

/**
 * Run a monthly payoff simulation.
 * debts: array of debt objects (balance/apr/minPayment required)
 * extraMonthly: additional $ beyond minimums applied to the front debt
 * sortFn: comparator to sort debts by priority (applied once at start)
 * Returns { monthsToPayoff, totalInterestPaid, payoffDate: Date }
 */
export function simulatePayoff(debts, extraMonthly = 0, sortFn) {
  if (!debts || debts.length === 0) return emptyResult()

  // Deep-clone balances so we don't mutate the source array
  let working = debts
    .filter(d => Number(d.balance || 0) > 0)
    .map(d => ({
      id: d.id,
      balance: Number(d.balance || 0),
      apr: Number(d.apr || 0),
      minPayment: Number(d.minPayment || 0),
    }))

  if (working.length === 0) return emptyResult()

  // Sort by strategy priority
  if (sortFn) working.sort(sortFn)

  let totalInterest = 0
  let month = 0

  while (working.length > 0 && month < MAX_MONTHS) {
    month++

    // Accrue interest on every debt
    for (const d of working) {
      const monthlyRate = d.apr / 12 / 100
      const interest = d.balance * monthlyRate
      d.balance += interest
      totalInterest += interest
    }

    // Pay minimums on all debts, extra goes to front (index 0 = priority target)
    let availableExtra = extraMonthly

    for (let i = 0; i < working.length; i++) {
      const d = working[i]
      // First debt gets min + all available extra; subsequent debts get min + any leftover
      const alloc = d.minPayment + availableExtra
      const actualPayment = Math.min(d.balance, alloc)
      availableExtra = Math.max(0, alloc - actualPayment) // unused portion carries forward
      d.balance -= actualPayment
      d.balance = Math.max(0, d.balance) // floating-point guard
    }

    // Remove paid-off debts; cascade their min-payment to the next one
    const paidOffMinPayments = working
      .filter(d => d.balance <= 0.01)
      .reduce((sum, d) => sum + d.minPayment, 0)

    working = working.filter(d => d.balance > 0.01)

    // Cascade: add freed minimum to the new front debt's effective minimum
    if (working.length > 0 && paidOffMinPayments > 0) {
      working[0].minPayment += paidOffMinPayments
    }
  }

  if (month >= MAX_MONTHS && working.length > 0) {
    return { monthsToPayoff: MAX_MONTHS, totalInterestPaid: null, payoffDate: addMonths(new Date(), MAX_MONTHS) }
  }

  return {
    monthsToPayoff: month,
    totalInterestPaid: Math.round(totalInterest),
    payoffDate: addMonths(new Date(), month),
  }
}

// ── Strategy exports ──────────────────────────────────────────────────────────

/**
 * Avalanche: highest APR first — minimises total interest paid.
 */
export function avalanche(debts, extraMonthly = 0) {
  return simulatePayoff(debts, extraMonthly, (a, b) => (b.apr || 0) - (a.apr || 0))
}

/**
 * Snowball: smallest balance first — fastest psychological win.
 */
export function snowball(debts, extraMonthly = 0) {
  return simulatePayoff(debts, extraMonthly, (a, b) => (a.balance || 0) - (b.balance || 0))
}

/**
 * Hybrid: pay off the single smallest debt first (one win), then Avalanche for the rest.
 * Achieved by sorting: smallest balance first, then highest APR for the remainder.
 */
export function hybrid(debts, extraMonthly = 0) {
  if (!debts || debts.length === 0) return emptyResult()

  const active = debts.filter(d => Number(d.balance || 0) > 0)
  if (active.length === 0) return emptyResult()

  // Find the debt with the smallest balance
  const smallestIdx = active.reduce(
    (minIdx, d, i) => (d.balance || 0) < (active[minIdx].balance || 0) ? i : minIdx,
    0
  )

  // Build sorted array: smallest balance first, rest by APR desc
  const sorted = [
    active[smallestIdx],
    ...active
      .filter((_, i) => i !== smallestIdx)
      .sort((a, b) => (b.apr || 0) - (a.apr || 0)),
  ]

  return simulatePayoff(sorted, extraMonthly, null)
}

// ── Interest saved helper ─────────────────────────────────────────────────────

/**
 * Compute interest saved vs the no-extra-payment baseline using the given strategy.
 * strategyFn: avalanche | snowball | hybrid
 * Returns a non-negative integer (dollars saved), or null if baseline is indeterminate.
 */
export function interestSaved(debts, extraMonthly, strategyFn) {
  const baseline = avalanche(debts, 0)
  const withExtra = strategyFn(debts, extraMonthly)
  if (baseline.totalInterestPaid == null || withExtra.totalInterestPaid == null) return null
  return Math.max(0, baseline.totalInterestPaid - withExtra.totalInterestPaid)
}
