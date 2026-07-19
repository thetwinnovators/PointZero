// buildPlanInputsFromStore — plan-generator input building from store state
// (Money Flow redesign fix #5: revive planGenerator behind the Finance Plan tab).
// Pure unit tests — no React, no DOM.

import { describe, it, expect } from 'vitest'
import { buildPlanInputsFromStore, planIncome } from './planInputs.js'
import { generatePlan } from './planGenerator.js'

describe('planIncome — income gating', () => {
  it('returns null when nothing is on file', () => {
    expect(planIncome({})).toBeNull()
    expect(planIncome(null)).toBeNull()
  })

  it('accepts monthlyTakeHome with user provenance', () => {
    expect(planIncome({ monthlyTakeHome: 4200, incomeProvenance: 'user' })).toEqual({ net: 4200, frequency: 'monthly' })
  })

  it('rejects the retired fabricated 5800 default without provenance', () => {
    expect(planIncome({ monthlyTakeHome: 5800 })).toBeNull()
  })

  it('accepts 5800 when provenance says the user entered it', () => {
    expect(planIncome({ monthlyTakeHome: 5800, incomeProvenance: 'user' })).toEqual({ net: 5800, frequency: 'monthly' })
  })

  it('accepts non-default legacy monthlyTakeHome without provenance', () => {
    expect(planIncome({ monthlyTakeHome: 6100 })).toEqual({ net: 6100, frequency: 'monthly' })
  })

  it('falls back to legacy wizard income.net (never had a fabricated default)', () => {
    expect(planIncome({ income: { net: 2000, frequency: 'biweekly' } })).toEqual({ net: 2000, frequency: 'biweekly' })
  })
})

describe('buildPlanInputsFromStore', () => {
  it('returns no_data when income is missing', () => {
    const out = buildPlanInputsFromStore({ moneyFlowOnboarding: {}, moneyFlowGoals: [] })
    expect(out.status).toBe('no_data')
    expect(out.reason).toBe('no_income')
  })

  it('builds profile from onboarding + merges the persisted bills slice (cents→dollars)', () => {
    const state = {
      moneyFlowOnboarding: {
        monthlyTakeHome: 5000,
        incomeProvenance: 'user',
        recurringBills: [{ id: 'b1', label: 'Rent', amount: 1500, dueDay: 1, category: 'bill' }],
        v2Debts: [{ id: 'd1', type: 'credit-card', label: 'Chase card', balance: 1800, apr: 22, minPayment: 60 }],
        retirement: { fourOhOneK: { enabled: true, contribPct: 2, matchFormula: '100% up to 3%' } },
        personality: { frugality: 4, detailLevel: 3 },
      },
      moneyFlowBills: {
        mbill_1: { id: 'mbill_1', label: 'Internet', amount_cents: 7000, dueDay: 15, kind: 'bill', fixed: true },
        mbill_2: { id: 'mbill_2', label: 'Netflix', amount_cents: 1600, kind: 'subscription' },
      },
      moneyFlowGoals: [{ id: 'g1', label: 'Emergency fund', target: 10000, status: 'active' }],
    }
    const out = buildPlanInputsFromStore(state)
    expect(out.status).toBe('ok')
    expect(out.profile.income).toEqual({ net: 5000, frequency: 'monthly' })
    const labels = out.profile.bills.map((b) => b.label)
    expect(labels).toEqual(['Rent', 'Internet', 'Netflix'])
    expect(out.profile.bills[1].amount).toBe(70)
    expect(out.profile.bills[2].amount).toBe(16)
    expect(out.profile.debts).toHaveLength(1)
    expect(out.goals).toHaveLength(1)
  })

  it('feeds generatePlan without throwing and yields ordered items', () => {
    const state = {
      moneyFlowOnboarding: {
        monthlyTakeHome: 5000,
        incomeProvenance: 'user',
        v2Debts: [{ id: 'd1', label: 'Card', balance: 1800, apr: 22, minPayment: 60 }],
        retirement: {},
        personality: {},
      },
      moneyFlowBills: {},
      moneyFlowGoals: [{ id: 'g1', label: 'Vacation', target: 3000, status: 'active', autoAllocate: true }],
    }
    const inputs = buildPlanInputsFromStore(state)
    const plan = generatePlan(inputs.profile, inputs.goals)
    expect(Array.isArray(plan.items)).toBe(true)
    expect(plan.items.length).toBeGreaterThan(0)
    const kinds = plan.items.map((i) => i.kind)
    expect(kinds).toContain('foundation')
    expect(kinds).toContain('debt')
    expect(kinds).toContain('goal')
    // Phase order is monotonic (foundation → debt → goals).
    const phases = plan.items.map((i) => i._phase)
    expect([...phases].sort((a, b) => a - b)).toEqual(phases)
  })

  it('falls back to legacy onboarding bills/debts/goals when V2 slices are empty', () => {
    const state = {
      moneyFlowOnboarding: {
        income: { net: 2500, frequency: 'biweekly' },
        bills: [{ id: 'lb1', label: 'Rent', amount: 1200 }],
        debts: [{ id: 'ld1', label: 'Loan', balance: 5000, apr: 6, minPayment: 100 }],
        goals: [{ id: 'lg1', label: 'Car', target: 8000 }],
      },
    }
    const out = buildPlanInputsFromStore(state)
    expect(out.status).toBe('ok')
    expect(out.profile.bills).toHaveLength(1)
    expect(out.profile.debts).toHaveLength(1)
    expect(out.goals).toHaveLength(1)
  })
})
