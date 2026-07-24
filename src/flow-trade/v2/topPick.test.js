import { describe, it, expect } from 'vitest'
import { bySignalRank, pickTop, quality, tierRank } from './topPick.js'

// The 2026-07-22 USO case: a disabled-bucket momentum signal was the only
// actionable card and wore "★ Top pick" and "Disabled" at once. Evidence must
// outrank looks — a disabled strategy never takes the star.

const sig = (ticker, autopilotTier, conviction, rr) => ({ ticker, autopilotTier, conviction, rr })

describe('bySignalRank — validation tier outranks chart quality', () => {
  it('a lower-quality shadow signal sorts above a prettier disabled one', () => {
    const disabled = sig('USO', 'disabled', 5, 3.0)   // quality 15 — best-looking
    const shadow   = sig('SPY', 'shadow',   3, 2.0)   // quality 6
    expect([disabled, shadow].sort(bySignalRank)[0].ticker).toBe('SPY')
  })

  it('full > limited > shadow > disabled regardless of quality', () => {
    const list = [
      sig('D', 'disabled', 5, 5),
      sig('S', 'shadow',   5, 5),
      sig('F', 'full',     1, 1),
      sig('L', 'limited',  2, 1),
    ].sort(bySignalRank)
    expect(list.map(s => s.ticker)).toEqual(['F', 'L', 'S', 'D'])
  })

  it('quality breaks ties within a tier', () => {
    const a = sig('A', 'shadow', 4, 2.5)  // 10
    const b = sig('B', 'shadow', 4, 2.0)  // 8
    expect([b, a].sort(bySignalRank)[0].ticker).toBe('A')
  })

  it('missing tier ranks like shadow (unproven, not condemned)', () => {
    expect(tierRank(sig('X', undefined, 3, 2))).toBe(tierRank(sig('Y', 'shadow', 3, 2)))
    expect(tierRank(sig('X', null, 3, 2))).toBeGreaterThan(tierRank(sig('Z', 'disabled', 3, 2)))
  })
})

describe('pickTop — the star and the honest label are mutually exclusive', () => {
  it('skips a higher-ranked-by-quality disabled signal for the best non-disabled one', () => {
    const actionable = [
      sig('SPY', 'shadow',   3, 2.0),
      sig('USO', 'disabled', 5, 3.0),
    ].sort(bySignalRank)
    const { topPick, disabledLeader } = pickTop(actionable)
    expect(topPick.ticker).toBe('SPY')
    expect(disabledLeader).toBeNull()
  })

  it('all-disabled board: no star, quality leader gets the honest label', () => {
    const actionable = [
      sig('USO', 'disabled', 4, 2.2),
      sig('UCO', 'disabled', 3, 2.0),
    ].sort(bySignalRank)
    const { topPick, disabledLeader } = pickTop(actionable)
    expect(topPick).toBeNull()
    expect(disabledLeader.ticker).toBe('USO')
  })

  it('empty or missing list awards nothing', () => {
    expect(pickTop([])).toEqual({ topPick: null, disabledLeader: null })
    expect(pickTop(undefined)).toEqual({ topPick: null, disabledLeader: null })
  })

  it('a signal the engine already acted on never takes the star — the next fresh one does', () => {
    // The 2026-07-24 SPY case: Full-tier signal, order rejected, card still
    // wore the star for 22 minutes as if untouched.
    const attempted = { ...sig('SPY', 'full', 4, 2.0), attemptStatus: 'rejected' }
    const freshOne  = sig('USO', 'shadow', 3, 2.0)
    const { topPick, disabledLeader } = pickTop([attempted, freshOne].sort(bySignalRank))
    expect(topPick.ticker).toBe('USO')
    expect(disabledLeader).toBeNull()
  })

  it('an all-attempted board awards nothing at all', () => {
    const a = { ...sig('SPY', 'full', 5, 3.0), attemptStatus: 'filled' }
    const b = { ...sig('USO', 'disabled', 3, 2.0), attemptStatus: 'rejected' }
    expect(pickTop([a, b])).toEqual({ topPick: null, disabledLeader: null })
  })

  it('quality() multiplies confirmation by R/R with safe fallbacks', () => {
    expect(quality(sig('A', 'shadow', 4, 2.2))).toBeCloseTo(8.8)
    expect(quality({ ticker: 'B' })).toBe(0)
  })
})
