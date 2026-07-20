// subscription_audit insight trigger — fires on real data only, weekly
// dedupe, and every dollar amount in the generated insight traces to the
// snapshot (the §5 validator's number-grounding guard must pass).

import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useStore } from '../../../../store/useStore.js'
import { TRIGGERS, isoWeekKey } from '../triggers.js'
import { validate } from '../validator.js'
import { setMemory, clearHistory } from '../store.js'

const trigger = TRIGGERS.find((t) => t.id === 'subscription_audit')

function resetStore() {
  localStorage.clear()
  clearHistory()
  const { result } = renderHook(() => useStore())
  act(() => result.current.resetAllData())
  return result
}

describe('subscription_audit trigger', () => {
  beforeEach(() => { resetStore() })

  it('is registered with a weekly-ish TTL', () => {
    expect(trigger).toBeTruthy()
    expect(trigger.ttl_days).toBe(7)
  })

  it('stays silent with no real data (no sample-driven insights)', () => {
    expect(trigger.evaluate()).toBeNull()
  })

  it('stays silent below the $50/yr savings threshold', () => {
    const result = resetStore()
    act(() => {
      // Streaming overlap of $3.50/mo → $42/yr < $50.
      result.current.addMoneyFlowBill({ label: 'Netflix', amount_cents: 1549, kind: 'subscription' })
      result.current.addMoneyFlowBill({ label: 'Hulu', amount_cents: 350, kind: 'subscription' })
    })
    expect(trigger.evaluate()).toBeNull()
  })

  it('fires above threshold with a validator-passing, number-grounded insight', () => {
    const result = resetStore()
    act(() => {
      // Overlap: Hulu $7.99/mo → $95.88/yr ≥ $50.
      result.current.addMoneyFlowBill({ label: 'Netflix', amount_cents: 1549, kind: 'subscription' })
      result.current.addMoneyFlowBill({ label: 'Hulu', amount_cents: 799, kind: 'subscription' })
    })
    const evalResult = trigger.evaluate()
    expect(evalResult).toBeTruthy()
    expect(evalResult.dedupe_key).toBe(`subscription_audit:${isoWeekKey()}`)
    expect(evalResult.payload.savings).toBeGreaterThanOrEqual(50)

    const proposed = trigger.generate(evalResult.payload, evalResult.snapshot)
    expect(proposed.insight).toMatch(/\$/)
    // The trust gate: every $ amount in the text must exist in the snapshot.
    expect(validate(proposed, evalResult.snapshot)).toEqual({ valid: true })
    expect(proposed.suggested_action).toEqual({ type: 'open_view', params: { view: 'expenses' } })
  })

  it('dedupes to once per ISO week via insight memory', () => {
    const result = resetStore()
    act(() => {
      result.current.addMoneyFlowBill({ label: 'Netflix', amount_cents: 1549, kind: 'subscription' })
      result.current.addMoneyFlowBill({ label: 'Hulu', amount_cents: 799, kind: 'subscription' })
    })
    const first = trigger.evaluate()
    expect(first).toBeTruthy()
    // The engine applies memoryPatch after a validated run — simulate that.
    setMemory(first.memoryPatch)
    expect(trigger.evaluate()).toBeNull()
  })
})

describe('isoWeekKey', () => {
  it('produces stable ISO-8601 week keys', () => {
    expect(isoWeekKey(new Date('2026-01-01T12:00:00Z'))).toBe('2026-W01')
    expect(isoWeekKey(new Date('2026-07-20T12:00:00Z'))).toBe('2026-W30')
    // Jan 1 2027 is a Friday → ISO week 53 of 2026.
    expect(isoWeekKey(new Date('2027-01-01T12:00:00Z'))).toBe('2026-W53')
  })
})
