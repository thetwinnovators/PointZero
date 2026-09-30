/**
 * Budgets, and getting them back.
 *
 * Two faults met here and made a run unrecoverable.
 *
 * Implementation runs eight layers inside one phase, and all eight were charged
 * to `implementation`. The first — scaffold — spent all 120 calls, so the seven
 * after it were blocked before they began.
 *
 * And `reset` was never called on a re-run, so pressing "Re-run Implementation"
 * started an attempt whose first tool call was refused by the counter left over
 * from the attempt being replaced. The terminal showed it plainly:
 *
 *     scaffold: blocked after 1 turn(s), 60 tool call(s)
 *     ── scaffold ──
 *     scaffold: blocked after 1 turn(s), 0 tool call(s)
 *
 * Zero tool calls: a turn spent, a model call paid for, and nothing that could
 * possibly happen.
 */

import { describe, it, expect } from 'vitest'
import { createLimiter } from '../execution/limits.js'

const spend = (limiter: ReturnType<typeof createLimiter>, key: string, n: number) => {
  let allowed = 0
  for (let i = 0; i < n; i++) if (limiter.tool(key).ok) allowed++
  return allowed
}

describe('tool budgets', () => {
  it('cuts a unit off at its limit, and says so', () => {
    const limiter = createLimiter({ maxToolCallsPerPhase: 3 })
    expect(spend(limiter, 'implementation', 5)).toBe(3)
    expect(limiter.tool('implementation').reason).toMatch(/budget of 3 tool calls/)
  })

  it('gives each layer its own purse, so the first cannot starve the rest', () => {
    const limiter = createLimiter({ maxToolCallsPerPhase: 3 })
    expect(spend(limiter, 'implementation:scaffold', 5)).toBe(3)
    // The layer that follows is untouched by the one that overspent.
    expect(limiter.tool('implementation:primitives').ok).toBe(true)
  })
})

describe('reset, which nothing used to call', () => {
  it('hands a phase its budget back', () => {
    const limiter = createLimiter({ maxToolCallsPerPhase: 2 })
    spend(limiter, 'implementation', 2)
    expect(limiter.tool('implementation').ok).toBe(false)
    limiter.reset('implementation')
    expect(limiter.tool('implementation').ok).toBe(true)
  })

  it('clears the layers charged under it, not just the phase itself', () => {
    const limiter = createLimiter({ maxToolCallsPerPhase: 2 })
    spend(limiter, 'implementation:scaffold', 2)
    spend(limiter, 'implementation:primitives', 2)
    expect(limiter.tool('implementation:scaffold').ok).toBe(false)

    limiter.reset('implementation')

    // This is the assertion that matters: a phase-level reset has to reach the
    // namespaced keys, or a re-run inherits the purse that stopped it.
    expect(limiter.tool('implementation:scaffold').ok).toBe(true)
    expect(limiter.tool('implementation:primitives').ok).toBe(true)
  })

  it('leaves another phase alone', () => {
    const limiter = createLimiter({ maxToolCallsPerPhase: 2 })
    spend(limiter, 'critique', 2)
    spend(limiter, 'implementation:scaffold', 2)
    limiter.reset('implementation')
    expect(limiter.tool('critique').ok).toBe(false)
  })

  it('does not match a phase that merely starts with the same letters', () => {
    const limiter = createLimiter({ maxToolCallsPerPhase: 2 })
    spend(limiter, 'implementation-notes', 2)
    limiter.reset('implementation')
    // Namespacing is on `phase:`, so a different phase sharing a prefix keeps
    // its counter.
    expect(limiter.tool('implementation-notes').ok).toBe(false)
  })

  it('forgets the repeat-failure history too, so a retry is a real retry', () => {
    const limiter = createLimiter({ maxRepeats: 2 })
    limiter.failure('implementation', 'boom at line 4')
    expect(limiter.failure('implementation', 'boom at line 9').blocked).toBe(true)
    limiter.reset('implementation')
    expect(limiter.failure('implementation', 'boom at line 4').blocked).toBe(false)
  })
})
