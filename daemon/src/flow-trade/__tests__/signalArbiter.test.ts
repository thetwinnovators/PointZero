import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { arbitrate } from '../signalArbiter.js'
import type { RawSignal } from '../types.js'
import type { SetupType } from '../types.js'

// Mirror of the private priority const in signalArbiter.ts, kept here so the
// tie-break tests document the exact ordering they exercise.
//   STRATEGY_PRIORITY: momentum_breakout=1, orb=2, pullback_continuation=3,
//                      vwap_reclaim=4, vwap_failure=4, failed_breakout_fade=5
// (The correlated-tech-name cap was removed — the arbiter only ever sees one
// symbol's candidates per bar-close cycle, so the cap could never fire.)

let seq = 0
function sig(
  symbol: string,
  risk_reward: number,
  setup_type: SetupType = 'momentum_breakout',
  overrides: Partial<RawSignal> = {},
): RawSignal {
  seq += 1
  return {
    id: `sig-${seq}`,
    symbol,
    setup_type,
    direction: 'long',
    trigger_price: 100,
    trigger_volume: 10_000,
    entry_zone_low: 99.5,
    entry_zone_high: 100.5,
    stop_level: 98,
    target_level: 106,
    risk_reward,
    rationale: 'test',
    fired_at: '2026-06-19T14:00:00Z',
    expires_at: '2026-06-19T14:30:00Z',
    ...overrides,
  }
}

function symbols(out: RawSignal[]): string[] {
  return out.map((s) => s.symbol).sort()
}

describe('arbitrate — already-open symbols', () => {
  it('drops every candidate whose symbol already has an open position', () => {
    const candidates = [sig('AAPL', 3), sig('SPY', 2.5), sig('F', 2)]
    const out = arbitrate(candidates, new Set(['AAPL', 'SPY']))
    assert.deepEqual(symbols(out), ['F'])
  })

  it('returns nothing when all candidates are for open symbols', () => {
    const out = arbitrate([sig('AAPL', 3), sig('SPY', 2)], new Set(['AAPL', 'SPY']))
    assert.equal(out.length, 0)
  })
})

describe('arbitrate — one signal per symbol', () => {
  it('keeps only the highest R/R signal for a symbol', () => {
    // Three competing setups on the same non-tech symbol; R/R 4.0 wins.
    const candidates = [
      sig('F', 2.0, 'orb'),
      sig('F', 4.0, 'vwap_reclaim'),
      sig('F', 3.0, 'pullback_continuation'),
    ]
    const out = arbitrate(candidates, new Set())
    assert.equal(out.length, 1)
    assert.equal(out[0]!.symbol, 'F')
    assert.equal(out[0]!.risk_reward, 4.0)
    assert.equal(out[0]!.setup_type, 'vwap_reclaim')
  })

  it('tie on R/R is broken by strategy priority (lower number wins)', () => {
    // Equal R/R: pullback_continuation (3) vs momentum_breakout (1) → momentum.
    const candidates = [
      sig('F', 3.0, 'pullback_continuation'),
      sig('F', 3.0, 'momentum_breakout'),
    ]
    const out = arbitrate(candidates, new Set())
    assert.equal(out.length, 1)
    assert.equal(out[0]!.setup_type, 'momentum_breakout')
  })

  it('tie on R/R with equal priority keeps the first-seen signal', () => {
    // vwap_reclaim and vwap_failure share priority 4; the comparison is strict
    // `<`, so the earlier candidate is retained.
    const first = sig('F', 3.0, 'vwap_reclaim', { id: 'first' })
    const second = sig('F', 3.0, 'vwap_failure', { id: 'second' })
    const out = arbitrate([first, second], new Set())
    assert.equal(out.length, 1)
    assert.equal(out[0]!.id, 'first')
  })

  it('lower R/R never displaces a higher one even at better priority', () => {
    // momentum_breakout (priority 1) but lower R/R must NOT beat orb at higher R/R.
    const candidates = [
      sig('F', 4.0, 'orb'),
      sig('F', 2.0, 'momentum_breakout'),
    ]
    const out = arbitrate(candidates, new Set())
    assert.equal(out.length, 1)
    assert.equal(out[0]!.setup_type, 'orb')
    assert.equal(out[0]!.risk_reward, 4.0)
  })
})

describe('arbitrate — no cross-symbol cap', () => {
  it('passes through every distinct symbol, tech names included', () => {
    // The old tech-correlation cap is gone — distinct symbols never displace
    // each other; only same-symbol candidates compete.
    const candidates = [sig('AAPL', 3), sig('NVDA', 3), sig('AMD', 3), sig('SPY', 3)]
    const out = arbitrate(candidates, new Set())
    assert.deepEqual(symbols(out), ['AAPL', 'AMD', 'NVDA', 'SPY'])
  })
})
