// src/lib/moneyFlow/planGenerator.js
// Pure computation module — NO React, NO UI imports, no localStorage.
// All functions are pure (given input → output).
//
// Implements the deterministic Master Plan generator per §P.2 of the
// FlowMap Money Flow Agentic Advisor spec.

export const GENERATOR_VERSION = '1.0'

// ── UID helper ────────────────────────────────────────────────────────────────

function uid() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

// ── Date helpers ──────────────────────────────────────────────────────────────

function addDays(date, n) {
  const d = new Date(date)
  d.setDate(d.getDate() + n)
  return d
}

function addMonthsToDate(date, n) {
  const d = new Date(date)
  d.setMonth(d.getMonth() + n)
  return d
}

function firstOfNextMonth() {
  const d = new Date()
  d.setDate(1)
  d.setMonth(d.getMonth() + 1)
  d.setHours(0, 0, 0, 0)
  return d
}

function isoDate(date) {
  return new Date(date).toISOString()
}

// ── Match formula parser ──────────────────────────────────────────────────────
// Parses strings like "100% up to 3%" or "50% up to 6%" → returns cap pct as number.
// Returns 0 if unparseable.

function parseMatchCapPct(formula) {
  if (!formula || typeof formula !== 'string') return 0
  // Match trailing percentage: "... up to X%"
  const m = formula.match(/up\s+to\s+(\d+(?:\.\d+)?)\s*%/i)
  if (m) return parseFloat(m[1])
  // Fallback: last standalone "X%" in the string
  const all = [...formula.matchAll(/(\d+(?:\.\d+)?)\s*%/g)]
  if (all.length >= 2) return parseFloat(all[all.length - 1][1])
  return 0
}

// ── computeMonthlyCapacity ────────────────────────────────────────────────────

/**
 * Compute total monthly discretionary capacity after foundation items.
 * @param {object} profile — onboarding slice from useStore
 * @returns {number} $/month available for goals + extra debt payoff
 */
export function computeMonthlyCapacity(profile) {
  if (!profile) return 0

  const income = profile.income ?? {}
  const bills = Array.isArray(profile.bills) ? profile.bills : []
  const debts = Array.isArray(profile.debts) ? profile.debts : []

  // Normalise net income to monthly
  const raw = Number(income.net) || 0
  const freq = income.frequency || 'monthly'
  let monthlyIncome
  if (freq === 'biweekly') {
    monthlyIncome = raw * 26 / 12
  } else if (freq === 'weekly') {
    monthlyIncome = raw * 52 / 12
  } else if (freq === 'semimonthly') {
    monthlyIncome = raw * 2
  } else if (freq === 'annually') {
    monthlyIncome = raw / 12
  } else {
    // 'monthly' or anything else
    monthlyIncome = raw
  }

  // Sum monthly bills
  const totalBills = bills.reduce((sum, b) => sum + (Number(b.amount) || 0), 0)

  // Sum debt minimums
  const totalMinimums = debts.reduce((sum, d) => sum + (Number(d.minPayment) || 0), 0)

  const capacity = monthlyIncome - totalBills - totalMinimums
  return Math.max(0, capacity)
}

// ── computeGoalFeasibility ────────────────────────────────────────────────────

/**
 * Compute monthlyNeeded + feasibility for a single goal given available monthly capacity.
 * @param {object} goal    — { target, targetDate } (targetDate may be null)
 * @param {number} monthly — available $/month for this goal
 * @returns {{ monthlyNeeded, feasibility, impliedDate }}
 */
export function computeGoalFeasibility(goal, monthly) {
  const target = Number(goal.target) || 0
  const now = new Date()

  let monthsAvailable = null
  let impliedDate

  if (goal.targetDate) {
    const td = new Date(goal.targetDate)
    const diffMs = td - now
    monthsAvailable = Math.max(1, diffMs / (1000 * 60 * 60 * 24 * 30.44))
    impliedDate = isoDate(td)
  }

  // Monthly needed to reach target by the targetDate
  const monthlyNeeded = monthsAvailable ? Math.ceil(target / monthsAvailable) : 0

  let feasibility
  if (!goal.targetDate) {
    // No date constraint — always feasible if monthly > 0
    feasibility = monthly > 0 ? 'feasible' : 'infeasible'
    // Compute implied date from the available monthly amount
    if (monthly > 0 && target > 0) {
      const impliedMonths = Math.ceil(target / monthly)
      impliedDate = isoDate(addMonthsToDate(now, impliedMonths))
    } else {
      impliedDate = null
    }
  } else if (monthly >= monthlyNeeded) {
    feasibility = 'feasible'
  } else if (monthly >= monthlyNeeded * 0.8) {
    feasibility = 'tight'
  } else {
    feasibility = 'infeasible'
  }

  return { monthlyNeeded, feasibility, impliedDate }
}

// ── Plan item factory ─────────────────────────────────────────────────────────

function makeItem(overrides) {
  return {
    id:          `plan_${uid()}`,
    kind:        'foundation',
    label:       '',
    rationale:   '',
    dollars:     0,
    dueDate:     isoDate(firstOfNextMonth()),
    recurrence:  null,
    status:      'pending',
    completedAt: null,
    dependsOn:   [],
    goalId:      null,
    debtId:      null,
    _phase:      1,
    ...overrides,
  }
}

// ── generatePlan ──────────────────────────────────────────────────────────────

/**
 * Generate a full Master Plan from user inputs.
 * @param {object} profile — onboarding slice from useStore
 * @param {Array}  goals   — array of goal objects
 * @returns {object}       — { generatedAt, generatorVersion, items, progress }
 */
export function generatePlan(profile, goals) {
  const now = new Date()
  const items = []

  // Normalise inputs
  const income   = profile?.income      ?? {}
  const bills    = Array.isArray(profile?.bills)  ? profile.bills  : []
  const debts    = Array.isArray(profile?.debts)  ? profile.debts  : []
  const retirement = profile?.retirement ?? {}
  const personality = profile?.personality ?? {}
  const fourOhOne = retirement.fourOhOneK ?? {}
  const activeGoals = Array.isArray(goals) ? goals.filter(g => g.status !== 'archived') : []

  const frugality    = Number(personality.frugality)   || 3
  const detailLevel  = Number(personality.detailLevel) || 3
  const goalBias     = personality.goalBias || ''

  // ── PHASE 1: Starter Emergency Fund ─────────────────────────────────────────
  // Only create if no EF goal already exists with target >= 1000
  const hasEfGoal = activeGoals.some(g =>
    /emergency|ef\b/i.test(g.label || '') && (Number(g.target) || 0) >= 1000
  )
  if (!hasEfGoal) {
    items.push(makeItem({
      kind:       'foundation',
      label:      'Build $1,000 starter emergency fund',
      rationale:  'A small cash cushion prevents new debt when unexpected expenses hit.',
      dollars:    1000,
      dueDate:    isoDate(addDays(now, 60)),
      recurrence: 'once',
      _phase:     1,
    }))
  }

  // ── PHASE 2: Capture full 401(k) match ───────────────────────────────────────
  if (fourOhOne.enabled) {
    const contribPct  = Number(fourOhOne.contribPct)  || 0
    const matchCapPct = parseMatchCapPct(fourOhOne.matchFormula || '')
    if (matchCapPct > 0 && contribPct < matchCapPct) {
      items.push(makeItem({
        kind:       'foundation',
        label:      `Capture full 401(k) match (contribute ${matchCapPct}%)`,
        rationale:  `Your employer matches up to ${matchCapPct}% — uncaptured match is lost compensation.`,
        dollars:    0,  // dollar amount depends on salary, expressed as a pct action
        dueDate:    isoDate(firstOfNextMonth()),
        recurrence: 'monthly',
        _phase:     2,
      }))
    }
  }

  // ── PHASE 3: Pay all minimums ─────────────────────────────────────────────────
  const minimumItems = []
  const firstOfNext = isoDate(firstOfNextMonth())

  for (const debt of debts) {
    if ((Number(debt.balance) || 0) <= 0) continue
    const minItem = makeItem({
      kind:       'foundation',
      label:      `Pay minimum on ${debt.label || debt.type || 'debt'}`,
      rationale:  'Paying at least the minimum keeps the account current and prevents late fees.',
      dollars:    Number(debt.minPayment) || 0,
      dueDate:    firstOfNext,
      recurrence: 'monthly',
      debtId:     debt.id ?? null,
      _phase:     3,
    })
    minimumItems.push(minItem)
    items.push(minItem)
  }

  // ── Phase 4 + 5: Debt payoff items (above minimums) ──────────────────────────
  // Determine order: avalanche (default) or snowball (frugality < 3).
  // For avalanche: split into high-APR (>10%, phase 4) and lower-APR (≤10%, phase 5).
  // For snowball:  all debts run in balance-ascending order, all assigned phase 4
  //               so the chosen order is always honoured regardless of APR split.
  const activeDebts = debts.filter(d => (Number(d.balance) || 0) > 0)

  // Monthly capacity = income - bills - minimums (floored at 0)
  const monthlyCapacity = computeMonthlyCapacity(profile)

  // Debt payoff items keyed by debtId so we can build dependsOn chains
  const debtPayoffIds = {}  // debtId -> plan item id (for dependsOn chaining)
  const EXTRA_CAPACITY_DEBT_ALLOCATION = 0.5  // 50% of capacity to extra debt paydown

  let extraForDebts = monthlyCapacity * EXTRA_CAPACITY_DEBT_ALLOCATION
  if (extraForDebts < 0) extraForDebts = 0

  let debtGroups
  let highAprDebts  // referenced later for Roth IRA dependsOn

  if (frugality < 3) {
    // ── Snowball strategy ────────────────────────────────────────────────────
    // Sort ALL debts lowest-balance-first, assign them all to phase 4.
    // No APR-based phase split — the balance order must be honoured end-to-end.
    const snowballSorted = [...activeDebts].sort(
      (a, b) => (Number(a.balance) || 0) - (Number(b.balance) || 0)
    )
    debtGroups = [{ debts: snowballSorted, phase: 4 }]
    // For Roth IRA phase-dependency: treat debts with APR > 10% as high-APR
    // (even though they may appear later in the snowball chain).
    highAprDebts = activeDebts.filter(d => (Number(d.apr) || 0) > 10)
  } else {
    // ── Avalanche strategy ───────────────────────────────────────────────────
    // Sort highest-APR first, then split into phase 4 (>10% APR) and phase 5.
    const avalancheSorted = [...activeDebts].sort(
      (a, b) => (Number(b.apr) || 0) - (Number(a.apr) || 0)
    )
    highAprDebts = avalancheSorted.filter(d => (Number(d.apr) || 0) > 10)
    const lowerAprDebts = avalancheSorted.filter(d => (Number(d.apr) || 0) <= 10)
    debtGroups = [
      { debts: highAprDebts,  phase: 4 },
      { debts: lowerAprDebts, phase: 5 },
    ]
  }

  for (const group of debtGroups) {
    let prevDebtItemId = null
    // Extra allocation goes to the first debt in the first group only
    const isFirstGroup = group === debtGroups[0]

    for (let i = 0; i < group.debts.length; i++) {
      const debt = group.debts[i]
      const balance    = Number(debt.balance)    || 0
      const apr        = Number(debt.apr)        || 0
      const minPayment = Number(debt.minPayment) || 0

      // First debt in the chain gets extra allocation; rest get minimum only
      const extraAlloc = (i === 0 && isFirstGroup) ? extraForDebts : 0
      const totalPayment = minPayment + extraAlloc

      // Project payoff date at this payment rate
      let payoffDate = null
      if (totalPayment > 0 && apr > 0) {
        const monthlyRate = apr / 12 / 100
        // N = -ln(1 - r*PV/PMT) / ln(1+r)  (standard amortisation formula)
        const rPvPmt = monthlyRate * balance / totalPayment
        if (rPvPmt < 1) {
          const months = -Math.log(1 - rPvPmt) / Math.log(1 + monthlyRate)
          payoffDate = isoDate(addMonthsToDate(now, Math.ceil(months)))
        }
      } else if (totalPayment > 0 && apr === 0) {
        const months = Math.ceil(balance / totalPayment)
        payoffDate = isoDate(addMonthsToDate(now, months))
      }

      const strategyLabel = frugality < 3
        ? 'Lowest balance debt — paying this off first gives the fastest psychological win.'
        : 'Highest APR debt — paying this first saves the most interest.'

      const dependsOnIds = []
      if (prevDebtItemId) dependsOnIds.push(prevDebtItemId)
      // Always depend on the minimum payment item for this debt
      const minItem = minimumItems.find(m => m.debtId === debt.id)
      if (minItem) dependsOnIds.push(minItem.id)

      const payoffItem = makeItem({
        kind:       'debt',
        label:      `Pay off ${debt.label || debt.type || 'debt'}`,
        rationale:  strategyLabel,
        dollars:    Math.round(totalPayment),
        dueDate:    payoffDate ?? firstOfNext,
        recurrence: 'monthly',
        debtId:     debt.id ?? null,
        dependsOn:  dependsOnIds,
        _phase:     group.phase,
      })

      debtPayoffIds[debt.id] = payoffItem.id
      prevDebtItemId = payoffItem.id
      items.push(payoffItem)
    }
  }

  // ── Phase 6: Max Roth IRA ─────────────────────────────────────────────────────
  // Add after high-APR debt cleared; show if goalBias is wealth/retirement OR detailLevel > 3
  const showRothIra = goalBias === 'wealth' || goalBias === 'retirement' || detailLevel > 3
  const highAprPayoffIds = highAprDebts.map(d => debtPayoffIds[d.id]).filter(Boolean)

  if (showRothIra && retirement.rothIra?.enabled !== false) {
    items.push(makeItem({
      kind:       'invest',
      label:      'Max Roth IRA ($583/mo)',
      rationale:  'Tax-free growth for retirement — best after high-interest debt is cleared.',
      dollars:    583,  // $7,000 / 12 rounded
      dueDate:    firstOfNext,
      recurrence: 'monthly',
      dependsOn:  highAprPayoffIds,
      _phase:     6,
    }))
  }

  // ── Phase 7: Named goal items ─────────────────────────────────────────────────
  // Allocate remaining capacity (after debt allocation) across goals
  const remainingForGoals = monthlyCapacity * (1 - 0.5)  // other 50%
  const autoGoals = activeGoals.filter(g => g.autoAllocate !== false)
  const perGoalMonthly = autoGoals.length > 0
    ? Math.floor(remainingForGoals / autoGoals.length)
    : 0

  // Collect all foundation item IDs for dependsOn
  const foundationIds = items.filter(i => i.kind === 'foundation').map(i => i.id)

  for (const goal of activeGoals) {
    const { monthlyNeeded, feasibility, impliedDate } = computeGoalFeasibility(
      goal,
      goal.autoAllocate !== false ? perGoalMonthly : (Number(goal.monthlyNeeded) || 0)
    )

    items.push(makeItem({
      kind:       'goal',
      label:      `Save $${monthlyNeeded || Number(goal.monthlyNeeded) || 0}/mo toward ${goal.label || 'goal'}`,
      rationale:  feasibility === 'feasible'
        ? 'On track to reach your goal by the target date.'
        : feasibility === 'tight'
          ? 'Slightly behind pace — consider increasing monthly contribution.'
          : 'Goal timeline is aggressive given current capacity — consider extending target date.',
      dollars:    monthlyNeeded || Number(goal.monthlyNeeded) || 0,
      dueDate:    goal.targetDate ?? impliedDate ?? firstOfNext,
      recurrence: 'monthly',
      goalId:     goal.id ?? null,
      dependsOn:  foundationIds,
      _phase:     7,
    }))
  }

  // ── Sort: by _phase, then by insertion order within phase ────────────────────
  // Debt items are ordered by strategy (avalanche/snowball) during insertion, so
  // within the same phase we preserve the original push order. A secondary
  // dueDate sort would corrupt the debt chain ordering (e.g. an early payoff
  // date on the first debt in a snowball chain would move it after later debts).
  items.forEach((item, i) => { item._insertIdx = i })
  items.sort((a, b) => {
    if (a._phase !== b._phase) return a._phase - b._phase
    return a._insertIdx - b._insertIdx
  })
  // Clean up internal helper field
  items.forEach(item => { delete item._insertIdx })

  // ── Build progress object ─────────────────────────────────────────────────────
  const doneItems  = items.filter(i => i.status === 'done').length
  const totalItems = items.length
  const pending    = items.filter(i => i.status === 'pending' || i.status === 'in_progress')
  const nextDueAt  = pending.length > 0
    ? pending.reduce((earliest, i) =>
        !earliest || new Date(i.dueDate) < new Date(earliest) ? i.dueDate : earliest
      , null)
    : null

  return {
    generatedAt:      isoDate(now),
    generatorVersion: GENERATOR_VERSION,
    items,
    progress: {
      totalItems,
      doneItems,
      nextDueAt,
      onTrackPercent: totalItems > 0 ? Math.round(doneItems / totalItems * 100) : 0,
    },
  }
}
