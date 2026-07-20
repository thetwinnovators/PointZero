// src/lib/flowAI/tools/_store.js
//
// Shared synchronous readers for the Flow.AI tool registry (§3). All tools read
// from the live store via getState() — no async, no network, no mutation. These
// helpers normalize the money slice so each tool stays small and defensive
// (acceptance §3.4: no tool throws on empty stores).

import { getState } from '../../../store/useStore.js'

export const PAY_PERIODS = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 }

/** Map a persisted moneyFlowBills row (integer cents) to the tools' dollar shape. */
function storeBillToDollars(b) {
  return {
    id: b.id,
    label: b.label,
    amount: Math.round(Number(b.amount_cents) || 0) / 100,
    dueDay: b.dueDay || 1,
    category: b.kind === 'subscription' ? 'subscriptions' : 'bills',
    provenance: b.provenance || 'manual',
  }
}

/** Normalized money slice. Prefers V2 fields, falls back to legacy onboarding. */
export function money() {
  const s = getState() || {}
  const ob = s.moneyFlowOnboarding || {}
  const obBills = (ob.recurringBills && ob.recurringBills.length ? ob.recurringBills : ob.bills) || []
  const sliceBills = Object.values(s.moneyFlowBills || {}).map(storeBillToDollars)
  const bills = [...(Array.isArray(obBills) ? obBills : []), ...sliceBills]
  const debts = (ob.v2Debts && ob.v2Debts.length ? ob.v2Debts : ob.debts) || []
  const goals = (s.moneyFlowGoals && s.moneyFlowGoals.length ? s.moneyFlowGoals : ob.goals) || []
  return {
    onboarding: ob,
    income: ob.income || {},
    monthlyTakeHome: Number(ob.monthlyTakeHome) || 0,
    incomeProvenance: ob.incomeProvenance || null,
    monthlyVariableSpend: Number(ob.monthlyVariableSpend) || 0,
    incomeSource: ob.incomeSource || {},
    bills,
    debts: Array.isArray(debts) ? debts : [],
    goals: Array.isArray(goals) ? goals : [],
    retirement: ob.retirement || {},
    spendLog: Array.isArray(s.moneyFlowSpendLog) ? s.moneyFlowSpendLog : [],
    manualAccounts: Object.values(s.moneyFlowManualAccounts || {}),
    notifications: ob.notifications || {},
  }
}

/**
 * Best-available annual take-home (net) income from whatever the user provided.
 * Returns { status: 'ok', amount } — or { status: 'no_data', amount: null } when
 * no income is on file (redesign fix #1: absent income is null, never a default;
 * every consumer must handle the no_data state instead of computing on nothing).
 */
export function annualNetIncome() {
  const m = money()
  if (m.monthlyTakeHome > 0) return { status: 'ok', amount: m.monthlyTakeHome * 12 }
  const src = m.incomeSource
  if (Number(src.takeHomePerPaycheck) > 0) {
    return { status: 'ok', amount: Number(src.takeHomePerPaycheck) * (PAY_PERIODS[src.cadence] || 26) }
  }
  const inc = m.income
  if (Number(inc.net) > 0) return { status: 'ok', amount: Number(inc.net) * (PAY_PERIODS[inc.frequency] || 12) }
  return { status: 'no_data', amount: null }
}

/** Monthly take-home with the same { status, amount } contract as annualNetIncome. */
export function monthlyNetIncome() {
  const a = annualNetIncome()
  return a.status === 'ok' ? { status: 'ok', amount: Math.round(a.amount / 12) } : a
}

export function monthlyBillsTotal() {
  return money().bills.reduce((sum, b) => sum + (Number(b.amount) || 0), 0)
}

/** Raw persisted moneyFlowBills rows (integer cents) — for cents-native
 *  consumers like the subscription auditor. */
export function billRows() {
  const s = getState() || {}
  return Object.values(s.moneyFlowBills || {})
}
