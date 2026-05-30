// src/lib/moneyFlow/syncOnboardingToModules.js
//
// One-time bridge: completed onboarding → Money Flow module state slices.
// Populates:
//   goals        → cashGoals (Cash > Goals)  +  moneyFlowGoals (Advisor Goals)
//   retirement   → investAccounts (Invest module, one account per enabled type)
//   bills        → cashBudgets   (Cash > Budgets, per-category spend cap)
//
// Guards via onboarding.syncedToModulesAt — never double-populates.
// Pass the DRAFT onboarding object (not the store selector value) from the
// finish() handler so timing is deterministic.

// ── Helpers ───────────────────────────────────────────────────────────────────

function labelToGoalType(label) {
  const l = (label || '').toLowerCase()
  if (l.includes('emergency'))                                    return 'emergency'
  if (l.includes('vacation') || l.includes('travel') || l.includes('trip')) return 'vacation'
  if (l.includes('debt') || l.includes('pay'))                   return 'debt'
  return 'purchase'
}

// Onboarding stores priority as 'high'/'medium'/'low'; advisor goals use 1-5.
function priorityToNum(p) {
  if (p === 'high') return 1
  if (p === 'low')  return 5
  return 3
}

// Ordered list of retirement account types to auto-create as Invest accounts.
const RETIRE_ACCOUNT_MAP = [
  { key: 'fourOhOneK',       name: '401(k)',           type: '401k',    getBalance: a => a.balance    },
  { key: 'rothIra',          name: 'Roth IRA',          type: 'ira',     getBalance: () => 0           },
  { key: 'tradIra',          name: 'Traditional IRA',   type: 'ira',     getBalance: a => a.balance    },
  { key: 'taxableBrokerage', name: 'Taxable Brokerage', type: 'taxable', getBalance: a => a.balance    },
  { key: 'hsa',              name: 'HSA',               type: 'hsa',     getBalance: a => a.balance    },
]

// ── Main export ───────────────────────────────────────────────────────────────

/**
 * syncOnboardingToModules(onboarding, actions)
 *
 * @param {object} onboarding  — Completed onboarding draft (includes completedAt).
 *                               Must have syncedToModulesAt === null/undefined.
 * @param {object} actions     — Full actions object from useStoreActions().
 */
export function syncOnboardingToModules(onboarding, actions) {
  // ── Guards ──────────────────────────────────────────────────────────────────
  if (onboarding.syncedToModulesAt) return   // already ran — skip
  if (!onboarding.completedAt)      return   // onboarding not finished

  // ── 1. Goals → cashGoals  +  moneyFlowGoals ──────────────────────────────
  ;(onboarding.goals || []).forEach(goal => {
    const target = Number(goal.target)
    if (!goal.label || !(target > 0)) return

    // Cash > Goals page
    actions.addCashGoal({
      name:          goal.label,
      type:          labelToGoalType(goal.label),
      targetAmount:  target,
      targetDate:    goal.dueDate || null,
      currentAmount: 0,
      accountId:     null,
      notes:         '',
    })

    // Advisor goals (Money Flow > Goals / plan generation)
    actions.addMoneyFlowGoal({
      label:         goal.label,
      target,
      targetDate:    goal.dueDate || null,
      priority:      priorityToNum(goal.priority),
      autoAllocate:  true,
      monthlyNeeded: Number(goal.monthlyNeeded) || 0,
    })
  })

  // ── 2. Retirement accounts → investAccounts ───────────────────────────────
  const retirement = onboarding.retirement || {}
  RETIRE_ACCOUNT_MAP.forEach(({ key, name, type, getBalance }) => {
    const acct = retirement[key]
    if (!acct?.enabled) return
    actions.addInvestAccount({
      name,
      type,
      institution: '',
      balance:     Number(getBalance(acct)) || 0,
      notes:       'From onboarding setup',
    })
  })

  // ── 3. Bills → cashBudgets (monthly spend cap per category) ──────────────
  ;(onboarding.bills || []).forEach(bill => {
    const amount = Number(bill.amount)
    if (!(amount > 0) || !bill.label) return
    actions.setCashBudget(bill.label, {
      cap:      amount,
      rollover: false,
    })
  })

  // ── Mark synced — prevents re-running on subsequent renders / page loads ──
  actions.setMoneyFlowOnboarding({ syncedToModulesAt: new Date().toISOString() })
}
