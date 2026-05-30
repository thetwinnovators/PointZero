// src/lib/moneyFlow/planGenerator.test.js
// Pure unit tests — no React, no DOM.

import { describe, it, expect } from 'vitest'
import { generatePlan, computeGoalFeasibility, computeMonthlyCapacity } from './planGenerator.js'

// ── Shared test fixtures ──────────────────────────────────────────────────────

function makeProfile(overrides = {}) {
  return {
    income: { net: 5000, frequency: 'monthly' },
    bills: [{ id: 'b1', label: 'Rent', amount: 1500 }],
    debts: [],
    retirement: {
      fourOhOneK: { enabled: false, balance: 0, contribPct: 0, matchFormula: '', vesting: 'immediate' },
      rothIra: { enabled: false },
    },
    personality: { riskComfort: 3, frugality: 3, detailLevel: 3, freeNote: '' },
    ...overrides,
  }
}

const ONE_YEAR_FROM_NOW = (() => {
  const d = new Date()
  d.setFullYear(d.getFullYear() + 1)
  return d.toISOString()
})()

// ── Test 1: No debts + one goal → foundation + goal items, no debt items ─────

describe('generatePlan — no debts + one goal', () => {
  it('produces foundation items and a goal item, with no debt items', () => {
    const profile = makeProfile({ debts: [] })
    const goals = [
      {
        id: 'goal_abc',
        label: 'Vacation',
        target: 3000,
        targetDate: ONE_YEAR_FROM_NOW,
        priority: 3,
        autoAllocate: true,
        monthlyNeeded: 250,
        feasibility: 'feasible',
        status: 'active',
      },
    ]

    const plan = generatePlan(profile, goals)

    expect(plan.generatorVersion).toBe('1.0')
    expect(Array.isArray(plan.items)).toBe(true)

    const kinds = plan.items.map(i => i.kind)
    expect(kinds).toContain('foundation')
    expect(kinds).toContain('goal')
    expect(kinds).not.toContain('debt')

    const goalItem = plan.items.find(i => i.kind === 'goal')
    expect(goalItem).toBeDefined()
    expect(goalItem.goalId).toBe('goal_abc')
    expect(goalItem.label).toMatch(/Vacation/)

    // Foundation items come before goal items in phase order
    const firstGoalIdx = plan.items.findIndex(i => i.kind === 'goal')
    const lastFoundationIdx = [...plan.items]
      .reverse()
      .findIndex(i => i.kind === 'foundation')
    // If there are foundation items they should all precede goal items
    const foundationItems = plan.items.filter(i => i.kind === 'foundation')
    for (const fi of foundationItems) {
      expect(fi._phase).toBeLessThan(plan.items[firstGoalIdx]._phase)
    }
  })
})

// ── Test 2: Two debts (avalanche order — higher APR first) ────────────────────

describe('generatePlan — two debts, avalanche strategy (default)', () => {
  it('puts higher-APR debt first in the payoff chain', () => {
    const profile = makeProfile({
      personality: { riskComfort: 3, frugality: 4, detailLevel: 3 }, // frugality >= 3 → avalanche
      debts: [
        { id: 'debt_cc',  label: 'Credit Card',  balance: 5000, apr: 22, minPayment: 100, type: 'credit_card' },
        { id: 'debt_sl',  label: 'Student Loan', balance: 15000, apr: 6, minPayment: 200, type: 'student_loan' },
      ],
    })

    const plan = generatePlan(profile, [])
    const debtPayoffs = plan.items.filter(i => i.kind === 'debt')

    expect(debtPayoffs.length).toBe(2)

    // Avalanche: higher APR (Credit Card 22%) should appear first (lower _phase or earlier position)
    const ccIdx = plan.items.findIndex(i => i.debtId === 'debt_cc' && i.kind === 'debt')
    const slIdx = plan.items.findIndex(i => i.debtId === 'debt_sl' && i.kind === 'debt')

    expect(ccIdx).toBeLessThan(slIdx)

    // Minimum items should also be present
    const minimums = plan.items.filter(i => i.kind === 'foundation' && i.debtId != null)
    expect(minimums.length).toBe(2)
  })
})

// ── Test 3: frugality=2 → snowball order (lower balance first) ───────────────

describe('generatePlan — frugality=2 (snowball strategy)', () => {
  it('puts lower-balance debt first in the payoff chain', () => {
    const profile = makeProfile({
      personality: { riskComfort: 3, frugality: 2, detailLevel: 3 }, // frugality < 3 → snowball
      debts: [
        { id: 'debt_high_apr',  label: 'Credit Card',  balance: 8000,  apr: 24, minPayment: 160, type: 'credit_card' },
        { id: 'debt_low_bal',   label: 'Medical Bill', balance: 800,   apr: 0,  minPayment: 50,  type: 'medical' },
      ],
    })

    const plan = generatePlan(profile, [])
    const debtPayoffs = plan.items.filter(i => i.kind === 'debt')

    expect(debtPayoffs.length).toBe(2)

    // Snowball: lower balance (Medical Bill $800) should appear first
    const lowBalIdx = plan.items.findIndex(i => i.debtId === 'debt_low_bal' && i.kind === 'debt')
    const highAprIdx = plan.items.findIndex(i => i.debtId === 'debt_high_apr' && i.kind === 'debt')

    expect(lowBalIdx).toBeLessThan(highAprIdx)
  })
})

// ── Test 4: computeGoalFeasibility — target=12000, 1 year, monthly=1200 → feasible ──

describe('computeGoalFeasibility', () => {
  it('returns feasible when monthly contribution covers the target in time', () => {
    const goal = { target: 12000, targetDate: ONE_YEAR_FROM_NOW }
    const result = computeGoalFeasibility(goal, 1200)

    expect(result.feasibility).toBe('feasible')
    // ~1000/mo for 12 months; ceil() + sub-30-day month rounding may push to 1001
    expect(result.monthlyNeeded).toBeLessThanOrEqual(1002)
    expect(result.impliedDate).toBe(ONE_YEAR_FROM_NOW)
  })
})

// ── Test 5: computeGoalFeasibility — target=50000, 1 year, monthly=1000 → infeasible ──

describe('computeGoalFeasibility', () => {
  it('returns infeasible when monthly contribution cannot reach the target in time', () => {
    const goal = { target: 50000, targetDate: ONE_YEAR_FROM_NOW }
    const result = computeGoalFeasibility(goal, 1000)

    // ~$4,167/mo needed; $1,000 available → well below 80% threshold → infeasible
    expect(result.feasibility).toBe('infeasible')
    expect(result.monthlyNeeded).toBeGreaterThan(1000)
  })
})

// ── Test 6: computeMonthlyCapacity — basic arithmetic ────────────────────────

describe('computeMonthlyCapacity', () => {
  it('returns income minus bills minus debt minimums', () => {
    const profile = makeProfile({
      income: { net: 4000, frequency: 'monthly' },
      bills:  [{ id: 'b1', amount: 1200 }, { id: 'b2', amount: 300 }],
      debts:  [{ id: 'd1', balance: 5000, apr: 10, minPayment: 150 }],
    })
    // 4000 - 1200 - 300 - 150 = 2350
    expect(computeMonthlyCapacity(profile)).toBe(2350)
  })

  it('returns 0 when expenses exceed income (never negative)', () => {
    const profile = makeProfile({
      income: { net: 1000, frequency: 'monthly' },
      bills:  [{ id: 'b1', amount: 800 }],
      debts:  [{ id: 'd1', balance: 5000, apr: 10, minPayment: 400 }],
    })
    // 1000 - 800 - 400 = -200 → clamped to 0
    expect(computeMonthlyCapacity(profile)).toBe(0)
  })

  it('converts biweekly income correctly', () => {
    const profile = makeProfile({
      income: { net: 1923.08, frequency: 'biweekly' },  // ~$50k/yr biweekly
      bills:  [],
      debts:  [],
    })
    const monthly = computeMonthlyCapacity(profile)
    // 1923.08 * 26 / 12 ≈ 4166.67
    expect(monthly).toBeGreaterThan(4100)
    expect(monthly).toBeLessThan(4250)
  })
})

// ── Test 7: generatePlan — 401k match capture item when below match cap ───────

describe('generatePlan — 401k match capture', () => {
  it('creates a foundation item for capturing uncaptured 401k match', () => {
    const profile = makeProfile({
      retirement: {
        fourOhOneK: {
          enabled: true,
          balance: 10000,
          contribPct: 1,       // contributing only 1%
          matchFormula: '100% up to 3%',  // match cap is 3%
          vesting: 'immediate',
        },
        rothIra: { enabled: false },
      },
    })

    const plan = generatePlan(profile, [])
    const matchItem = plan.items.find(
      i => i.kind === 'foundation' && /401.?k/i.test(i.label)
    )

    expect(matchItem).toBeDefined()
    expect(matchItem._phase).toBe(2)
    expect(matchItem.recurrence).toBe('monthly')
    expect(matchItem.label).toMatch(/3%/)
  })

  it('does NOT create a 401k item when already at or above match cap', () => {
    const profile = makeProfile({
      retirement: {
        fourOhOneK: {
          enabled: true,
          balance: 20000,
          contribPct: 4,       // above the 3% cap
          matchFormula: '100% up to 3%',
          vesting: 'immediate',
        },
        rothIra: { enabled: false },
      },
    })

    const plan = generatePlan(profile, [])
    const matchItem = plan.items.find(
      i => i.kind === 'foundation' && /401.?k/i.test(i.label)
    )

    expect(matchItem).toBeUndefined()
  })
})

// ── Test 8: progress object shape ─────────────────────────────────────────────

describe('generatePlan — progress object', () => {
  it('returns a valid progress object with expected keys', () => {
    const plan = generatePlan(makeProfile(), [])

    expect(plan.progress).toHaveProperty('totalItems')
    expect(plan.progress).toHaveProperty('doneItems')
    expect(plan.progress).toHaveProperty('nextDueAt')
    expect(plan.progress).toHaveProperty('onTrackPercent')
    expect(plan.progress.doneItems).toBe(0)
    expect(plan.progress.onTrackPercent).toBe(0)
    expect(plan.progress.totalItems).toBeGreaterThan(0)
  })
})
