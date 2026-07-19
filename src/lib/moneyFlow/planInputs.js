// src/lib/moneyFlow/planInputs.js
//
// Builds the planGenerator's inputs from the live store state (redesign fix #5:
// revive the dead generator behind the Finance Plan tab). Pure — takes a
// state-shaped object, returns { status, profile, goals }.
//
// Income policy (fix #1): the plan only ever runs on income the user actually
// entered. Post-migration, the fabricated 5800/2700 defaults are nulled, so
// acceptable income sources are:
//   - monthlyTakeHome with incomeProvenance 'user' (V2 flows stamp this), or
//   - monthlyTakeHome that is not the retired fabricated default (legacy V2
//     writes predate the provenance field but were typed by the user), or
//   - legacy onboarding income.net (that wizard never had a non-zero default).
// Anything else → { status: 'no_data' } and the caller renders "add your income".

const FABRICATED_MONTHLY_DEFAULT = 5800

/** Extract user-entered monthly net income, or null. */
export function planIncome(onboarding) {
  const ob = onboarding || {}
  const takeHome = Number(ob.monthlyTakeHome) || 0
  if (takeHome > 0 && (ob.incomeProvenance === 'user' || takeHome !== FABRICATED_MONTHLY_DEFAULT)) {
    return { net: takeHome, frequency: 'monthly' }
  }
  const legacyNet = Number(ob.income?.net) || 0
  if (legacyNet > 0) {
    return { net: legacyNet, frequency: ob.income?.frequency || 'monthly' }
  }
  return null
}

/** Map a persisted moneyFlowBills row (integer cents) to the generator's dollar shape. */
function storeBillToDollars(b) {
  return {
    id: b.id,
    label: b.label,
    amount: Math.round(Number(b.amount_cents) || 0) / 100,
    dueDay: b.dueDay || 1,
    category: b.kind === 'subscription' ? 'subscription' : 'bill',
  }
}

/**
 * Build generatePlan(profile, goals) inputs from store state.
 * @param {object} state — the useStore state (or any object with the same slices)
 * @returns {{ status: 'ok', profile, goals } | { status: 'no_data', reason: 'no_income' }}
 */
export function buildPlanInputsFromStore(state) {
  const s = state || {}
  const ob = s.moneyFlowOnboarding || {}

  const income = planIncome(ob)
  if (!income) return { status: 'no_data', reason: 'no_income' }

  const obBills = (Array.isArray(ob.recurringBills) && ob.recurringBills.length ? ob.recurringBills : ob.bills) || []
  const sliceBills = Object.values(s.moneyFlowBills || {}).map(storeBillToDollars)
  const bills = [...(Array.isArray(obBills) ? obBills : []), ...sliceBills]

  const debts = (Array.isArray(ob.v2Debts) && ob.v2Debts.length ? ob.v2Debts : ob.debts) || []
  const goals = (Array.isArray(s.moneyFlowGoals) && s.moneyFlowGoals.length ? s.moneyFlowGoals : ob.goals) || []

  return {
    status: 'ok',
    profile: {
      income,
      bills,
      debts: Array.isArray(debts) ? debts : [],
      retirement: ob.retirement || {},
      personality: ob.personality || {},
    },
    goals: Array.isArray(goals) ? goals : [],
  }
}
