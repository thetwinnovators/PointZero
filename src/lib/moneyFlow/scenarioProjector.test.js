// scenarioProjector — pure unit tests with a fully hand-computed seed case.
// Zero-APR seed makes every month's arithmetic exact by hand; a 12%-APR case
// pins the interest accrual to the cent. No LLM anywhere near this math.

import { describe, it, expect } from 'vitest'
import {
  projectScenario,
  projectScenarios,
  buildBaseFromPlanInputs,
  compareScenarios,
  monthlyIncomeCents,
  cancelFlaggedSubsVariant,
  cutVariableSpendVariant,
  extraToDebtVariant,
} from './scenarioProjector.js'

const NOW = new Date('2026-05-01T00:00:00Z').getTime()

// Seed: $5,000/mo income, $2,000 bills, $500 variable, one $3,000 debt at 0%
// APR with a $150 minimum. Hand-computed month by month:
//   capacity after minimum = 5000 − 2000 − 500 − 150 = $2,350
//   M1: starter EF $1,000 → extra debt 50% of $1,350 = $675 (bal $2,175) → EF +$675
//   M2: extra debt $1,175 (bal $850) → EF +$1,175 ($2,850 total)
//   M3: debt cleared with $850 of the $1,175 budget → EF $4,500 → DEBT-FREE
//   M4: no minimum anymore → capacity $2,500 → EF hits $6,000 target → FULL EF
//   Net position rises exactly $2,500/mo (income − bills − variable) → $30,000 @ M12
const SEED_BASE = {
  monthlyIncome_cents: 500000,
  monthlyBills_cents: 200000,
  monthlyVariable_cents: 50000,
  extraOutflow_cents: 0,
  debts: [{ id: 'd1', label: 'Card', balance_cents: 300000, apr: 0, minPayment_cents: 15000 }],
  efInitial_cents: 0,
}

describe('projectScenario — hand-computed zero-APR seed', () => {
  const p = projectScenario(SEED_BASE, {}, { now: NOW })

  it('hits the starter EF in month 1', () => {
    expect(p.monthsToStarterEF).toBe(1)
    expect(p.series[0].ef_cents).toBe(167500) // 1,000 starter + 675 overflow
  })

  it('is debt-free in month 3, dated 3 calendar months out', () => {
    expect(p.debtFreeMonths).toBe(3)
    expect(p.debtFreeDate).toBe('2026-08-01')
    expect(p.series[0].debt_cents).toBe(217500)
    expect(p.series[1].debt_cents).toBe(85000)
    expect(p.series[2].debt_cents).toBe(0)
  })

  it('fills the 3-months-of-bills EF ($6,000) in month 4', () => {
    expect(p.efTarget_cents).toBe(600000)
    expect(p.monthsToFullEF).toBe(4)
    expect(p.series[3].ef_cents).toBe(600000)
    expect(p.series[3].goal_cents).toBe(100000)
  })

  it('net-position curve is exact to the cent (12 points, +$2,500/mo)', () => {
    expect(p.curve).toHaveLength(12)
    expect(p.curve[0].net_cents).toBe(250000)
    expect(p.curve[2].net_cents).toBe(750000)
    expect(p.curve[11].net_cents).toBe(3000000)
  })
})

describe('projectScenario — interest accrual is cent-exact', () => {
  it('accrues 12% APR monthly on the remaining balance', () => {
    // Income exactly covers bills + variable + minimum → no extra paydown.
    const base = {
      monthlyIncome_cents: 260000,
      monthlyBills_cents: 200000,
      monthlyVariable_cents: 50000,
      extraOutflow_cents: 0,
      debts: [{ id: 'd1', label: 'Card', balance_cents: 100000, apr: 12, minPayment_cents: 10000 }],
    }
    const p = projectScenario(base, {}, { now: NOW })
    // M1: 100000 + 1% interest = 101000, minus 10000 min → 91000
    expect(p.series[0].debt_cents).toBe(91000)
    // M2: 91000 + 910 − 10000 → 81910
    expect(p.series[1].debt_cents).toBe(81910)
    // Net reflects principal repaid net of interest: 100000 − 91000 = 9000.
    expect(p.series[0].net_cents).toBe(9000)
  })
})

describe('variants and deltas', () => {
  it('cut-variable-10% is worth exactly $50/mo → +$600 after 12 months (0% APR)', () => {
    const baseline = projectScenario(SEED_BASE, {}, { now: NOW })
    const variant = projectScenario(SEED_BASE, { variableSpendPct: -0.10 }, { now: NOW })
    const delta = compareScenarios(baseline, variant)
    expect(delta.twelveMoNetDelta_cents).toBe(60000) // 5000¢/mo × 12
    expect(delta.fullEFMonthsSooner).toBe(0) // seed clears targets fast either way
    expect(delta.debtFreeMonthsSooner).toBe(0)
  })

  it('extra-to-debt beats baseline when APR > 0 (less interest paid)', () => {
    const base = {
      ...SEED_BASE,
      debts: [{ id: 'd1', label: 'Card', balance_cents: 500000, apr: 24, minPayment_cents: 15000 }],
    }
    const baseline = projectScenario(base, {}, { now: NOW })
    const variant = projectScenario(base, { extraDebt_cents: 50000 }, { now: NOW })
    expect(variant.debtFreeMonths).toBeLessThanOrEqual(baseline.debtFreeMonths)
    const delta = compareScenarios(baseline, variant)
    expect(delta.twelveMoNetDelta_cents).toBeGreaterThan(0)
  })

  it('cancel-flagged-subs frees exactly the flagged monthly total', () => {
    const flagged = [
      { merchant: 'Hulu', monthly_cents: 799, source: 'bills' },
      { merchant: 'Spotify', monthly_cents: 999, source: 'transactions' },
    ]
    const v = cancelFlaggedSubsVariant(flagged)
    expect(v.mods).toEqual({ billsDelta_cents: -799, extraOutflowDelta_cents: -999 })
    expect(v.flaggedMonthly_cents).toBe(1798)

    // Baseline carries the txn-detected sub as extra outflow; the variant
    // removes both → net improves by exactly $17.98/mo → 21576¢ over 12 months.
    const base = { ...SEED_BASE, extraOutflow_cents: 999, monthlyBills_cents: 200000 + 799 }
    const baseline = projectScenario(base, {}, { now: NOW })
    const variant = projectScenario(base, v.mods, { now: NOW })
    const delta = compareScenarios(baseline, variant)
    expect(delta.twelveMoNetDelta_cents).toBe(1798 * 12)
  })

  it('variant builders return null when the data cannot support them', () => {
    expect(cancelFlaggedSubsVariant([])).toBeNull()
    expect(cutVariableSpendVariant(0)).toBeNull()
    expect(extraToDebtVariant([], 100)).toBeNull()
    expect(extraToDebtVariant([{ balance: 3000 }], 100).mods.extraDebt_cents).toBe(10000)
  })
})

describe('projectScenarios — planInputs integration + no_data honesty', () => {
  const planInputs = {
    status: 'ok',
    profile: {
      income: { net: 5000, frequency: 'monthly' },
      bills: [{ id: 'b1', label: 'Rent', amount: 2000 }],
      debts: [{ id: 'd1', label: 'Card', balance: 3000, apr: 0, minPayment: 150 }],
    },
    goals: [],
  }

  it('matches the hand-computed seed when built from plan inputs', () => {
    const out = projectScenarios(planInputs, {
      monthlyVariableSpend: 500,
      now: NOW,
      variants: [cutVariableSpendVariant(500)].filter(Boolean),
    })
    expect(out.status).toBe('ok')
    expect(out.baseline.monthsToStarterEF).toBe(1)
    expect(out.baseline.debtFreeMonths).toBe(3)
    expect(out.baseline.monthsToFullEF).toBe(4)
    expect(out.baseline.curve[11].net_cents).toBe(3000000)
    expect(out.variants).toHaveLength(1)
    expect(out.variants[0].delta.twelveMoNetDelta_cents).toBe(60000)
  })

  it('propagates no_data instead of projecting on income the user never entered', () => {
    const out = projectScenarios({ status: 'no_data', reason: 'no_income' }, { now: NOW })
    expect(out.status).toBe('no_data')
    expect(out.reason).toBe('no_income')
  })

  it('keeps fractional-dollar bills exact in cents', () => {
    const built = buildBaseFromPlanInputs({
      status: 'ok',
      profile: { income: { net: 5000 }, bills: [{ amount: 1999.99 }], debts: [] },
      goals: [],
    })
    expect(built.base.monthlyBills_cents).toBe(199999)
    const p = projectScenario(built.base, {}, { now: NOW })
    expect(p.efTarget_cents).toBe(599997)
  })

  it('normalizes income frequencies to monthly cents', () => {
    expect(monthlyIncomeCents({ net: 5000, frequency: 'monthly' })).toBe(500000)
    expect(monthlyIncomeCents({ net: 2500, frequency: 'biweekly' })).toBe(Math.round((2500 * 26 / 12) * 100))
    expect(monthlyIncomeCents({ net: 60000, frequency: 'annually' })).toBe(500000)
  })

  it('leaves unreachable targets null instead of inventing a date', () => {
    // Income below outflow: nothing is ever saved, debt only sees minimums.
    const base = {
      monthlyIncome_cents: 200000,
      monthlyBills_cents: 200000,
      monthlyVariable_cents: 50000,
      extraOutflow_cents: 0,
      debts: [],
    }
    const p = projectScenario(base, {}, { now: NOW })
    expect(p.monthsToStarterEF).toBeNull()
    expect(p.monthsToFullEF).toBeNull()
    expect(p.debtFreeMonths).toBe(0) // no debt to begin with
  })
})
