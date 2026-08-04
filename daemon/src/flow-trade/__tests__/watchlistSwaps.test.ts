import { describe, it } from 'vitest'
import assert from 'node:assert/strict'

import { proposeSwaps, SWAP_RULE, type TapeRow, type WatchRow } from '../watchlistSwaps.js'

const NOW = Date.parse('2026-07-31T18:00:00Z')
const OLD = new Date(NOW - 30 * 86_400_000).toISOString()   // long-tenured
const NEW = new Date(NOW - 2 * 86_400_000).toISOString()    // just added

const w = (symbol: string, over: Partial<WatchRow> = {}): WatchRow =>
  ({ symbol, added_at: OLD, pinned: 0, ...over })

const quiet:  TapeRow = { relVol: 0.4, changePct: 0.1, recommended: false, reason: '0.4× volume pace · +0.1% today' }
const busy:   TapeRow = { relVol: 2.4, changePct: 6.5, recommended: true,  reason: '2.4× volume pace · +6.5% today' }
const busier: TapeRow = { relVol: 3.1, changePct: 8.0, recommended: true,  reason: '3.1× volume pace · +8.0% today' }

function run(over: Partial<Parameters<typeof proposeSwaps>[0]> = {}) {
  return proposeSwaps({
    watch:      [w('DEAD')],
    candidates: ['HOT'],
    held:       new Set<string>(),
    signals:    new Map<string, number>(),
    shadows:    new Map<string, number>(),
    scan:       { DEAD: quiet, HOT: busy },
    nowMs:      NOW,
    ...over,
  })
}

describe('proposeSwaps — a wasted seat may be challenged, never taken', () => {
  it('pairs a dormant incumbent with a moving challenger', () => {
    const [p] = run()
    assert.ok(p, 'expected a proposal')
    assert.equal(p!.remove.symbol, 'DEAD')
    assert.equal(p!.add.symbol, 'HOT')
    assert.match(p!.remove.reason, /no signals and no shadow trades in 14 days/)
    assert.equal(p!.add.reason, busy.reason)
  })

  it('a symbol that produced signals keeps its seat', () => {
    assert.deepEqual(run({ signals: new Map([['DEAD', 1]]) }), [])
  })

  it('a symbol that produced shadow trades keeps its seat', () => {
    assert.deepEqual(run({ shadows: new Map([['DEAD', 3]]) }), [])
  })

  it('a symbol trading at or above its own pace is not dormant', () => {
    assert.deepEqual(run({ scan: { DEAD: { ...quiet, relVol: 0.9 }, HOT: busy } }), [])
  })

  it('never evicts on missing data — an unresolvable scan keeps the seat', () => {
    assert.deepEqual(run({ scan: { DEAD: { ...quiet, relVol: null }, HOT: busy } }), [])
  })

  it('never evicts a pinned symbol', () => {
    assert.deepEqual(run({ watch: [w('DEAD', { pinned: 1 })] }), [])
  })

  it('never evicts a symbol holding an open position — the exit manager needs its ticks', () => {
    assert.deepEqual(run({ held: new Set(['DEAD']) }), [])
  })

  it('never evicts a recently added symbol (tenure grace period)', () => {
    assert.deepEqual(run({ watch: [w('DEAD', { added_at: NEW })] }), [])
  })

  it('a challenger that is not moving with participation is not proposed', () => {
    assert.deepEqual(run({ scan: { DEAD: quiet, HOT: { ...busy, recommended: false } } }), [])
  })

  it('a challenger already on the watchlist is skipped', () => {
    assert.deepEqual(run({ watch: [w('DEAD'), w('HOT')], candidates: ['HOT'] }), [])
  })

  it('ranks the quietest incumbent against the busiest challenger', () => {
    const out = proposeSwaps({
      watch:      [w('MILD'), w('DEADEST')],
      candidates: ['WARM', 'HOTTEST'],
      held:       new Set<string>(),
      signals:    new Map(), shadows: new Map(),
      scan: {
        MILD:    { ...quiet, relVol: 0.7 },
        DEADEST: { ...quiet, relVol: 0.2 },
        WARM:    busy,
        HOTTEST: busier,
      },
      nowMs: NOW,
    })
    assert.equal(out[0]!.remove.symbol, 'DEADEST')
    assert.equal(out[0]!.add.symbol, 'HOTTEST')
    assert.equal(out[1]!.remove.symbol, 'MILD')
    assert.equal(out[1]!.add.symbol, 'WARM')
  })

  it('caps how many proposals are raised at once', () => {
    const many = Array.from({ length: 8 }, (_, i) => w(`D${i}`))
    const scan: Record<string, TapeRow> = {}
    for (const row of many) scan[row.symbol] = quiet
    const cands = Array.from({ length: 8 }, (_, i) => `H${i}`)
    for (const c of cands) scan[c] = busy
    const out = proposeSwaps({
      watch: many, candidates: cands, held: new Set(),
      signals: new Map(), shadows: new Map(), scan, nowMs: NOW,
    })
    assert.equal(out.length, SWAP_RULE.maxProposals)
  })

  it('an empty watchlist proposes nothing', () => {
    assert.deepEqual(run({ watch: [] }), [])
  })
})
