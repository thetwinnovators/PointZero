// computeSafeToSpend / getTaxEstimate no_data contract (Money Flow redesign
// fix #1) + one-net-worth tool sources (fix #4) + income-entry hygiene in the
// spend aggregations.

import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useStore } from '../../../../store/useStore.js'
import {
  computeSafeToSpend,
  getSafeToSpend,
  getTaxEstimate,
  getNetWorth,
  getSpendByCategory,
  getWeeklySpend,
} from '../moneyFlow.js'
import { TRIGGERS } from '../../insights/triggers.js'

function resetStore() {
  localStorage.clear()
  const { result } = renderHook(() => useStore())
  act(() => result.current.resetAllData())
  return result
}

describe('computeSafeToSpend — no_data path', () => {
  beforeEach(() => { resetStore() })

  it('returns status no_data with null amount when no income is on file', () => {
    const sts = computeSafeToSpend()
    expect(sts.status).toBe('no_data')
    expect(sts.source).toBe('no_data')
    expect(sts.amount).toBeNull()
    expect(sts.components).toBeNull()
    expect(getSafeToSpend().status).toBe('no_data')
  })

  it('suppresses the surplus and bill-shortfall insights on no_data', () => {
    const surplus = TRIGGERS.find((t) => t.id === 'surplus_detected')
    const shortfall = TRIGGERS.find((t) => t.id === 'bill_shortfall')
    expect(surplus.evaluate()).toBeNull()
    expect(shortfall.evaluate()).toBeNull()
  })

  it('computes normally once the user enters income', () => {
    const result = resetStore()
    act(() => result.current.setMoneyFlowOnboarding({ monthlyTakeHome: 4000 }))
    const sts = computeSafeToSpend()
    expect(sts.status).toBe('ok')
    expect(sts.source).toBe('derived')
    // 4000 income − 0 bills − 0 goal reserves − 300 buffer floor
    expect(sts.amount).toBe(3700)
    expect(sts.components.monthly_income).toBe(4000)
  })
})

describe('getTaxEstimate — no_data path', () => {
  beforeEach(() => { resetStore() })

  it('refuses to estimate without income instead of inventing numbers', () => {
    const est = getTaxEstimate()
    expect(est.ok).toBe(false)
    expect(est.status).toBe('no_data')
    expect(est.reason).toBe('no_income')
    expect(est.federal_estimate).toBeUndefined()
  })
})

describe('getNetWorth — Plaid + manual accounts only (one net worth)', () => {
  beforeEach(() => { resetStore() })

  it('is no_data with empty sources', () => {
    const nw = getNetWorth()
    expect(nw.source).toBe('no_data')
    expect(nw.net).toBe(0)
  })

  it('includes persisted manual accounts with a source breakdown', () => {
    const result = resetStore()
    act(() => result.current.addMoneyFlowManualAccount({ name: 'HYSA', kind: 'liquid', balance_cents: 500000 }))
    const nw = getNetWorth()
    expect(nw.source).toBe('manual')
    expect(nw.assets).toBe(5000)
    expect(nw.net).toBe(5000)
    expect(nw.breakdown.manual.accounts).toBe(1)
    expect(nw.breakdown.manual.assets).toBe(5000)
    expect(nw.breakdown.plaid.linked).toBe(false)
  })

  it('ignores onboarding retirement/debt slices (dashboard parity)', () => {
    const result = resetStore()
    act(() => result.current.setMoneyFlowOnboarding({
      retirement: { fourOhOneK: { enabled: true, balance: 24000 } },
      v2Debts: [{ id: 'd1', type: 'credit-card', balance: 1800, apr: 22, minPayment: 60 }],
    }))
    const nw = getNetWorth()
    expect(nw.source).toBe('no_data')
    expect(nw.net).toBe(0)
  })
})

describe('spend aggregations — quick-logged income entries', () => {
  beforeEach(() => { resetStore() })

  it('income entries never count as spending', () => {
    const result = resetStore()
    const today = new Date().toISOString().slice(0, 10)
    act(() => result.current.addSpendEntry({ date: today, merchant: 'Groceries', category: 'Groceries', amount: 80, type: 'expense', _source: 'quicklog' }))
    act(() => result.current.addSpendEntry({ date: today, merchant: 'Paycheck', category: 'Income', amount: -2600, type: 'income', _source: 'quicklog' }))
    const cat = getSpendByCategory()
    expect(cat.total).toBe(80)
    expect(cat.categories.find((c) => c.category === 'Income')).toBeUndefined()
    const wk = getWeeklySpend()
    expect(wk.total).toBe(80)
  })
})
