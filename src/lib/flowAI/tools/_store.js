// src/lib/flowAI/tools/_store.js
//
// Shared synchronous readers for the Flow.AI tool registry (§3). All tools read
// from the live store via getState() — no async, no network, no mutation. These
// helpers normalize the money slice so each tool stays small and defensive
// (acceptance §3.4: no tool throws on empty stores).

import { getState } from '../../../store/useStore.js'

export const PAY_PERIODS = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 }

/** Normalized money slice. Prefers V2 fields, falls back to legacy onboarding. */
export function money() {
  const s = getState() || {}
  const ob = s.moneyFlowOnboarding || {}
  const bills = (ob.recurringBills && ob.recurringBills.length ? ob.recurringBills : ob.bills) || []
  const debts = (ob.v2Debts && ob.v2Debts.length ? ob.v2Debts : ob.debts) || []
  const goals = (s.moneyFlowGoals && s.moneyFlowGoals.length ? s.moneyFlowGoals : ob.goals) || []
  return {
    onboarding: ob,
    income: ob.income || {},
    monthlyTakeHome: Number(ob.monthlyTakeHome) || 0,
    monthlyVariableSpend: Number(ob.monthlyVariableSpend) || 0,
    incomeSource: ob.incomeSource || {},
    bills: Array.isArray(bills) ? bills : [],
    debts: Array.isArray(debts) ? debts : [],
    goals: Array.isArray(goals) ? goals : [],
    retirement: ob.retirement || {},
    spendLog: Array.isArray(s.moneyFlowSpendLog) ? s.moneyFlowSpendLog : [],
    notifications: ob.notifications || {},
  }
}

/** Best-available annual take-home (net) income from whatever the user provided. */
export function annualNetIncome() {
  const m = money()
  if (m.monthlyTakeHome > 0) return m.monthlyTakeHome * 12
  const src = m.incomeSource
  if (Number(src.takeHomePerPaycheck) > 0) {
    return Number(src.takeHomePerPaycheck) * (PAY_PERIODS[src.cadence] || 26)
  }
  const inc = m.income
  if (Number(inc.net) > 0) return Number(inc.net) * (PAY_PERIODS[inc.frequency] || 12)
  return 0
}

export function monthlyNetIncome() {
  return Math.round(annualNetIncome() / 12)
}

export function monthlyBillsTotal() {
  return money().bills.reduce((sum, b) => sum + (Number(b.amount) || 0), 0)
}
