// src/lib/flowAI/tools/moneyFlow.js
//
// Money Flow read-only tools (§3). Real data from the store where present;
// honest 'no_data' source markers when a slice is empty (acceptance §3.4).
// computeSafeToSpend() is the shared engine §7.1 surfaces on the dashboard.

import { money, annualNetIncome, monthlyNetIncome, monthlyBillsTotal } from './_store.js'
import { getProfile } from '../../money/profileStore.js'
import { estimateTax } from '../../tax/estimate.js'

const DAY = 86_400_000

function ymOf(value) {
  const d = new Date(value || 0)
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 7)
}
function currentMonth() {
  return new Date().toISOString().slice(0, 7)
}

export function getSpendByCategory({ month } = {}) {
  const log = money().spendLog
  const target = month || currentMonth()
  const byCat = {}
  let total = 0
  for (const e of log) {
    if (ymOf(e.date || e.createdAt) !== target) continue
    const cat = e.category || 'uncategorized'
    const amt = Number(e.amount) || 0
    byCat[cat] = (byCat[cat] || 0) + amt
    total += amt
  }
  const categories = Object.entries(byCat)
    .map(([category, amount]) => ({
      category,
      amount: Math.round(amount),
      pct: total ? Math.round((amount / total) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount)
  return { month: target, total: Math.round(total), categories, source: log.length ? 'spend_log' : 'no_data' }
}

export function getWeeklySpend({ weeks = 5 } = {}) {
  const log = money().spendLog
  const now = Date.now()
  const buckets = Array.from({ length: weeks }, () => 0)
  for (const e of log) {
    const ts = new Date(e.date || e.createdAt || 0).getTime()
    if (Number.isNaN(ts)) continue
    const wAgo = Math.floor((now - ts) / (7 * DAY))
    if (wAgo >= 0 && wAgo < weeks) buckets[weeks - 1 - wAgo] += Number(e.amount) || 0
  }
  const series = buckets.map((v, i) => ({
    label: i === weeks - 1 ? 'This week' : `W-${weeks - 1 - i}`,
    value: Math.round(v),
  }))
  return { weeks: series, total: Math.round(buckets.reduce((a, b) => a + b, 0)), source: log.length ? 'spend_log' : 'no_data' }
}

export function getTransactions({ days = 30, category } = {}) {
  const log = money().spendLog
  const cutoff = Date.now() - days * DAY
  let items = log
    .map((e) => {
      const ts = new Date(e.date || e.createdAt || 0).getTime()
      return {
        id: e.id,
        date: Number.isNaN(ts) ? null : new Date(ts).toISOString().slice(0, 10),
        ts: Number.isNaN(ts) ? 0 : ts,
        amount: Math.round(Number(e.amount) || 0),
        category: e.category || 'uncategorized',
        merchant: e.merchant || e.label || e.note || '',
      }
    })
    .filter((t) => t.ts >= cutoff)
  if (category) items = items.filter((t) => t.category === category)
  items.sort((a, b) => b.ts - a.ts)
  const total = items.reduce((sum, t) => sum + t.amount, 0)
  return {
    days,
    category: category || null,
    count: items.length,
    total,
    transactions: items.slice(0, 50),
    source: log.length ? 'spend_log' : 'no_data',
  }
}

export function getRecurringBills({ days = 30 } = {}) {
  const bills = money().bills
  const dom = new Date().getDate()
  const within = bills
    .map((b) => {
      const dueDay = Number(b.dueDay) || 1
      let daysUntil = dueDay - dom
      if (daysUntil < 0) daysUntil += 30 // approx next month's occurrence
      return {
        id: b.id,
        label: b.label || b.name || 'Bill',
        amount: Math.round(Number(b.amount) || 0),
        dueDay,
        category: b.category || 'bills',
        daysUntil,
      }
    })
    .filter((b) => b.daysUntil <= days)
    .sort((a, b) => a.daysUntil - b.daysUntil)
  const total = within.reduce((sum, b) => sum + b.amount, 0)
  return { days, count: within.length, total, bills: within, source: bills.length ? 'onboarding' : 'no_data' }
}

export function getGoalProgress({ goalId } = {}) {
  const goals = money().goals
  const map = (g) => {
    const target = Number(g.target) || 0
    const saved = Number(g.saved ?? g.current ?? g.progress ?? 0)
    return {
      id: g.id,
      label: g.label || g.name || 'Goal',
      target: Math.round(target),
      saved: Math.round(saved),
      pct: target ? Math.round((saved / target) * 100) : null,
      dueDate: g.dueDate || null,
      monthlyNeeded: g.monthlyNeeded ?? null,
    }
  }
  if (goalId) {
    const g = goals.find((x) => x.id === goalId)
    return g ? map(g) : { ok: false, reason: 'not_found', goalId }
  }
  return { count: goals.length, goals: goals.map(map), source: goals.length ? 'store' : 'no_data' }
}

export function getNetWorth() {
  const m = money()
  const r = m.retirement
  const retirement = ['fourOhOneK', 'rothIra', 'tradIra', 'taxableBrokerage', 'hsa'].reduce(
    (sum, k) => sum + (Number(r[k]?.balance) || 0),
    0,
  )
  const liabilities = m.debts.reduce((sum, d) => sum + (Number(d.balance) || 0), 0)
  const assets = retirement // no linked bank balances in this build (§0)
  return {
    assets: Math.round(assets),
    liabilities: Math.round(liabilities),
    net: Math.round(assets - liabilities),
    breakdown: { retirement: Math.round(retirement) },
    source: assets || liabilities ? 'onboarding' : 'no_data',
  }
}

export function getCashFlowForecast({ days = 30 } = {}) {
  const monthlyIn = monthlyNetIncome()
  const monthlyOut = monthlyBillsTotal() + money().monthlyVariableSpend
  const factor = days / 30
  const inflow = Math.round(monthlyIn * factor)
  const outflow = Math.round(monthlyOut * factor)
  return { days, inflow, outflow, net: inflow - outflow, source: monthlyIn ? 'derived' : 'no_data' }
}

export function getSurplus({ days = 30 } = {}) {
  const f = getCashFlowForecast({ days })
  return { days, surplus: f.net, inflow: f.inflow, outflow: f.outflow, source: f.source }
}

/**
 * Safe-to-spend engine (§7.1). Monthly take-home minus the bills still due this
 * month, minus what goals need this month, minus the profile's cash buffer.
 * Shared so the dashboard hero and the getSafeToSpend tool agree exactly.
 */
export function computeSafeToSpend() {
  const m = money()
  const monthlyIn = monthlyNetIncome()
  const upcomingBills = getRecurringBills({ days: 31 }).total
  const goalReserves = m.goals.reduce((sum, g) => sum + (Number(g.monthlyNeeded) || 0), 0)
  // §7.1: protected_buffer = max(profile floor || $300, 10% of monthly expenses).
  const monthlyExpenses = monthlyBillsTotal() + m.monthlyVariableSpend
  const buffer = Math.max(Number(getProfile().minimum_buffer) || 300, Math.round(0.1 * monthlyExpenses))
  const amount = Math.round(monthlyIn - upcomingBills - goalReserves - buffer)
  return {
    amount,
    components: {
      monthly_income: monthlyIn,
      upcoming_bills: Math.round(upcomingBills),
      goal_reserves: Math.round(goalReserves),
      protected_buffer: buffer,
    },
    source: monthlyIn ? 'derived' : 'no_data',
  }
}

export function getSafeToSpend() {
  return computeSafeToSpend()
}

export function getTaxEstimate() {
  const annual = annualNetIncome()
  const est = estimateTax({ profile: getProfile(), annualIncome: annual })
  return {
    ...est,
    income_basis: 'take_home_net_proxy',
    note: annual
      ? 'Estimate annualizes take-home (net) income as a gross proxy. Enter gross income in Settings for accuracy.'
      : 'No income on file. Complete onboarding or Settings.',
  }
}
