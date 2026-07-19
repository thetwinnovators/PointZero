// Fabricated-income migration heuristic (Money Flow redesign fix #1) +
// the new Money Flow V2 persistence slices/actions (fix #3).

import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { migrate, useStore, STORAGE_KEY } from '../useStore.js'

// ── migrate(): fabricated-default normalization ───────────────────────────────

const fabricatedOnboarding = (extra = {}) => ({
  monthlyTakeHome: 5800,
  incomeSource: { employer: '', cadence: 'biweekly', takeHomePerPaycheck: 2700 },
  ...extra,
})

describe('migrate — fabricated income defaults', () => {
  it('nulls the exact 5800/2700 default pair when there is no user marker', () => {
    const out = migrate({ moneyFlowOnboarding: fabricatedOnboarding() })
    expect(out.moneyFlowOnboarding.monthlyTakeHome).toBeNull()
    expect(out.moneyFlowOnboarding.incomeSource.takeHomePerPaycheck).toBeNull()
  })

  it('preserves 5800/2700 when incomeProvenance is user (user really entered it)', () => {
    const out = migrate({ moneyFlowOnboarding: fabricatedOnboarding({ incomeProvenance: 'user' }) })
    expect(out.moneyFlowOnboarding.monthlyTakeHome).toBe(5800)
    expect(out.moneyFlowOnboarding.incomeSource.takeHomePerPaycheck).toBe(2700)
  })

  it('preserves non-default user-entered values without a provenance marker', () => {
    const out = migrate({
      moneyFlowOnboarding: {
        monthlyTakeHome: 6100,
        incomeSource: { cadence: 'biweekly', takeHomePerPaycheck: 2500 },
      },
    })
    expect(out.moneyFlowOnboarding.monthlyTakeHome).toBe(6100)
    expect(out.moneyFlowOnboarding.incomeSource.takeHomePerPaycheck).toBe(2500)
  })

  it('preserves 5800 when the paycheck value differs from the default pair', () => {
    const out = migrate({
      moneyFlowOnboarding: {
        monthlyTakeHome: 5800,
        incomeSource: { cadence: 'biweekly', takeHomePerPaycheck: 2900 },
      },
    })
    expect(out.moneyFlowOnboarding.monthlyTakeHome).toBe(5800)
  })

  it('is idempotent — a second pass changes nothing', () => {
    const once = migrate({ moneyFlowOnboarding: fabricatedOnboarding() })
    const twice = migrate(once)
    expect(twice.moneyFlowOnboarding.monthlyTakeHome).toBeNull()
    expect(twice.moneyFlowOnboarding.incomeSource.takeHomePerPaycheck).toBeNull()
  })

  it('no longer back-fills income defaults into stores that lack them', () => {
    const out = migrate({ moneyFlowOnboarding: {} })
    expect(out.moneyFlowOnboarding.monthlyTakeHome).toBeNull()
    expect(out.moneyFlowOnboarding.incomeSource.takeHomePerPaycheck).toBeNull()
    expect(out.moneyFlowOnboarding.incomeProvenance).toBeNull()
  })

  it('is additive — untouched slices survive', () => {
    const out = migrate({ moneyFlowOnboarding: fabricatedOnboarding(), saves: { a: 1 }, moneyFlowGoals: [{ id: 'g1' }] })
    expect(out.saves).toEqual({ a: 1 })
    expect(out.moneyFlowGoals).toEqual([{ id: 'g1' }])
  })
})

// ── new V2 persistence slices + provenance stamping ──────────────────────────

describe('Money Flow V2 store slices', () => {
  beforeEach(() => {
    localStorage.clear()
    const { result } = renderHook(() => useStore())
    act(() => result.current.resetAllData())
  })

  it('EMPTY defaults have null income and empty V2 slices', () => {
    const { result } = renderHook(() => useStore())
    expect(result.current.moneyFlowOnboarding.monthlyTakeHome).toBeNull()
    expect(result.current.moneyFlowOnboarding.incomeSource.takeHomePerPaycheck).toBeNull()
    expect(result.current.moneyFlowManualAccounts).toEqual({})
    expect(result.current.moneyFlowBills).toEqual({})
  })

  it('setMoneyFlowOnboarding stamps incomeProvenance user on income writes', () => {
    const { result } = renderHook(() => useStore())
    act(() => result.current.setMoneyFlowOnboarding({ monthlyTakeHome: 4200 }))
    expect(result.current.moneyFlowOnboarding.monthlyTakeHome).toBe(4200)
    expect(result.current.moneyFlowOnboarding.incomeProvenance).toBe('user')
  })

  it('setMoneyFlowOnboarding does NOT stamp provenance on non-income writes', () => {
    const { result } = renderHook(() => useStore())
    act(() => result.current.setMoneyFlowOnboarding({ firstName: 'Jeno' }))
    expect(result.current.moneyFlowOnboarding.incomeProvenance).toBeNull()
  })

  it('manual accounts: add / update / delete persist in cents', () => {
    const { result } = renderHook(() => useStore())
    let acct
    act(() => { acct = result.current.addMoneyFlowManualAccount({ name: 'HYSA at Ally', kind: 'liquid', balance_cents: 500000 }) })
    expect(acct.id).toMatch(/^macct_/)
    expect(result.current.moneyFlowManualAccounts[acct.id].balance_cents).toBe(500000)
    expect(result.current.moneyFlowManualAccounts[acct.id].provenance).toBe('manual')

    act(() => result.current.updateMoneyFlowManualAccount(acct.id, { balance_cents: 750000 }))
    expect(result.current.moneyFlowManualAccounts[acct.id].balance_cents).toBe(750000)

    act(() => result.current.deleteMoneyFlowManualAccount(acct.id))
    expect(result.current.moneyFlowManualAccounts[acct.id]).toBeUndefined()
  })

  it('bills: add / update / delete persist with kind + cents', () => {
    const { result } = renderHook(() => useStore())
    let bill, sub
    act(() => { bill = result.current.addMoneyFlowBill({ label: 'Rent', amount_cents: 145000, dueDay: 1, kind: 'bill', fixed: true }) })
    act(() => { sub = result.current.addMoneyFlowBill({ label: 'Netflix', amount_cents: 1600, kind: 'subscription' }) })
    expect(result.current.moneyFlowBills[bill.id].amount_cents).toBe(145000)
    expect(result.current.moneyFlowBills[sub.id].kind).toBe('subscription')

    act(() => result.current.updateMoneyFlowBill(bill.id, { amount_cents: 150000 }))
    expect(result.current.moneyFlowBills[bill.id].amount_cents).toBe(150000)

    act(() => result.current.deleteMoneyFlowBill(sub.id))
    expect(result.current.moneyFlowBills[sub.id]).toBeUndefined()
  })

  it('writes the new slices to localStorage', () => {
    const { result } = renderHook(() => useStore())
    let acct
    act(() => { acct = result.current.addMoneyFlowManualAccount({ name: 'Brokerage', kind: 'locked', balance_cents: 1200000 }) })
    // localStorage writes are debounced (300 ms) — flush by waiting.
    return new Promise((resolve) => {
      setTimeout(() => {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEY))
        expect(raw.moneyFlowManualAccounts[acct.id].name).toBe('Brokerage')
        resolve()
      }, 400)
    })
  })
})
