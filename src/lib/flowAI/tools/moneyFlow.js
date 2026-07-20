// src/lib/flowAI/tools/moneyFlow.js
//
// Money Flow read-only tools (§3). Real data from the store where present;
// honest 'no_data' source markers when a slice is empty (acceptance §3.4).
// computeSafeToSpend() is the shared engine §7.1 surfaces on the dashboard.

import { money, annualNetIncome, monthlyNetIncome, monthlyBillsTotal, billRows } from './_store.js'
import { getProfile } from '../../money/profileStore.js'
import { estimateTax } from '../../tax/estimate.js'
import { getPlaidNetWorth, getPlaidTransactions } from '../../money/plaidClient.js'
import { auditSubscriptions } from '../../money/subscriptionAudit.js'

// Quick-logged income entries live in the spend log with type:'income' (and a
// negative amount = money in). They must never count as spending.
const isSpend = (e) => e?.type !== 'income' && (Number(e?.amount) || 0) > 0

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
    if (!isSpend(e)) continue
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
    if (!isSpend(e)) continue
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
        type: e.type === 'income' ? 'income' : 'expense',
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

/**
 * ONE net worth (redesign fix #4): computed from the SAME sources the dashboard
 * and Accounts screen use — linked Plaid accounts (credit/loan count as debts)
 * plus the persisted manual-accounts slice. Chat and screen can no longer
 * disagree. Includes a per-source breakdown so answers can cite where each
 * number came from.
 */
export function getNetWorth() {
  const plaid = getPlaidNetWorth()
  const manual = money().manualAccounts
  const manualAssets = manual.reduce((sum, a) => sum + Math.max(0, (Number(a.balance_cents) || 0) / 100), 0)
  const manualDebts = manual.reduce((sum, a) => sum + Math.max(0, -(Number(a.balance_cents) || 0) / 100), 0)
  const assets = plaid.assets + manualAssets
  const liabilities = plaid.debts + manualDebts
  return {
    assets: Math.round(assets),
    liabilities: Math.round(liabilities),
    net: Math.round(assets - liabilities),
    breakdown: {
      plaid: {
        linked: plaid.linked,
        accounts: plaid.accounts.length,
        assets: Math.round(plaid.assets),
        debts: Math.round(plaid.debts),
      },
      manual: {
        accounts: manual.length,
        assets: Math.round(manualAssets),
        debts: Math.round(manualDebts),
      },
    },
    source: plaid.linked && manual.length ? 'plaid+manual'
      : plaid.linked ? 'plaid'
      : manual.length ? 'manual'
      : 'no_data',
  }
}

export function getCashFlowForecast({ days = 30 } = {}) {
  const income = monthlyNetIncome()
  if (income.status === 'no_data') {
    return {
      days, status: 'no_data', source: 'no_data',
      inflow: null, outflow: null, net: null,
      note: 'No income on file — add your income in onboarding or Settings to forecast cash flow.',
    }
  }
  const monthlyOut = monthlyBillsTotal() + money().monthlyVariableSpend
  const factor = days / 30
  const inflow = Math.round(income.amount * factor)
  const outflow = Math.round(monthlyOut * factor)
  return { days, status: 'ok', inflow, outflow, net: inflow - outflow, source: 'derived' }
}

export function getSurplus({ days = 30 } = {}) {
  const f = getCashFlowForecast({ days })
  return { days, status: f.status, surplus: f.net, inflow: f.inflow, outflow: f.outflow, source: f.source, ...(f.note ? { note: f.note } : {}) }
}

/**
 * Safe-to-spend engine (§7.1). Monthly take-home minus the bills still due this
 * month, minus what goals need this month, minus the profile's cash buffer.
 * Shared so the dashboard hero and the getSafeToSpend tool agree exactly.
 *
 * Returns { status: 'no_data', … } when no income is on file (redesign fix #1) —
 * consumers must render an "add your income" state / suppress insights instead
 * of computing on a number the user never entered.
 */
export function computeSafeToSpend() {
  const m = money()
  const income = monthlyNetIncome()
  if (income.status === 'no_data') {
    return {
      status: 'no_data',
      amount: null,
      components: null,
      source: 'no_data',
      note: 'No income on file — add your income to see safe-to-spend.',
    }
  }
  const upcomingBills = getRecurringBills({ days: 31 }).total
  const goalReserves = m.goals.reduce((sum, g) => sum + (Number(g.monthlyNeeded) || 0), 0)
  // §7.1: protected_buffer = max(profile floor || $300, 10% of monthly expenses).
  const monthlyExpenses = monthlyBillsTotal() + m.monthlyVariableSpend
  const buffer = Math.max(Number(getProfile().minimum_buffer) || 300, Math.round(0.1 * monthlyExpenses))
  const amount = Math.round(income.amount - upcomingBills - goalReserves - buffer)
  return {
    status: 'ok',
    amount,
    components: {
      monthly_income: income.amount,
      upcoming_bills: Math.round(upcomingBills),
      goal_reserves: Math.round(goalReserves),
      protected_buffer: buffer,
    },
    source: 'derived',
  }
}

export function getSafeToSpend() {
  return computeSafeToSpend()
}

/**
 * Subscription & price-creep audit over real data only: linked Plaid
 * transactions + persisted bills + the spend log. Dollar amounts are rounded
 * for chat/insight consumption; the pure engine works in integer cents.
 * source 'no_data' when there is nothing to audit (honest empty state).
 */
export function getSubscriptionAudit() {
  const audit = auditSubscriptions({
    transactions: getPlaidTransactions(),
    bills: billRows(),
    spendLog: money().spendLog,
  })
  const d = (cents) => Math.round((Number(cents) || 0) / 100)
  return {
    source: audit.status === 'ok' ? 'derived' : 'no_data',
    findings: audit.findings.map((f) => ({
      id: f.id,
      type: f.type,
      merchant: f.merchant || null,
      category: f.category || null,
      old: f.old_cents != null ? d(f.old_cents) : null,
      new: f.new_cents != null ? d(f.new_cents) : null,
      monthly: f.monthly_cents != null ? d(f.monthly_cents) : null,
      annualized: d(f.annualizedDelta_cents ?? f.annualized_cents ?? f.overlapAnnual_cents ?? 0),
      evidence: f.evidence,
    })),
    flagged: audit.flagged.map((f) => ({ merchant: f.merchant, monthly: d(f.monthly_cents), annual: d(f.annual_cents), reason: f.reason, source: f.source })),
    totals: {
      monthly_recurring: d(audit.totals.monthlyRecurring_cents),
      annualized_creep: d(audit.totals.annualizedCreep_cents),
      potential_annual_savings: d(audit.totals.potentialAnnualSavings_cents),
    },
    counts: audit.counts,
  }
}

export function getTaxEstimate() {
  const annual = annualNetIncome()
  if (annual.status === 'no_data') {
    // Never estimate tax on income the user didn't enter (redesign fix #1).
    return {
      ok: false,
      status: 'no_data',
      reason: 'no_income',
      income_basis: 'take_home_net_proxy',
      note: 'No income on file. Complete onboarding or Settings.',
    }
  }
  const est = estimateTax({ profile: getProfile(), annualIncome: annual.amount })
  return {
    ...est,
    status: est.ok ? 'ok' : 'incomplete_profile',
    income_basis: 'take_home_net_proxy',
    note: 'Estimate annualizes take-home (net) income as a gross proxy. Enter gross income in Settings for accuracy.',
  }
}
