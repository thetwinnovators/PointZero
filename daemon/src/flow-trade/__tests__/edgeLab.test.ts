import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import type Database from 'better-sqlite3'
import { openFlowTradeDb, createShadowPathRecorder } from '../db.js'
import { EdgeLab, etHour, etDayOfWeek, rrBand, MIN_SLICE_N, MIN_DELTA_R, MAX_FINDINGS } from '../edgeLab.js'

// 2026-07-15 is a Wednesday; 13:45 UTC = 09:45 EDT.
const OPEN_AT = '2026-07-15T13:45:00.000Z'

let seq = 0

/** Resolved (or open) shadow trade. R = (pnl/qty)/|entry−stop|, so with the
 *  qty=10 / risk=1 defaults, pnl = 10 × desired R. */
function seedShadow(db: Database.Database, o: {
  pnl: number | null
  symbol?: string; direction?: string; setup?: string; regime?: string
  entry?: number; stop?: number; target?: number; qty?: number
  status?: string; openedAt?: string; signalId?: string | null
}): string {
  const id = `sh_${seq++}`
  db.prepare(`
    INSERT INTO shadow_trades (id, signal_id, symbol, direction, setup_type, regime,
      entry_price, stop_level, target_level, quantity, status, close_price, pnl, opened_at, closed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
  `).run(
    id, o.signalId ?? null, o.symbol ?? 'SPY', o.direction ?? 'long',
    o.setup ?? 'orb', o.regime ?? 'trend_expansion',
    o.entry ?? 100, o.stop ?? 99, o.target ?? 102, o.qty ?? 10,
    o.status ?? ((o.pnl ?? 0) > 0 ? 'target_hit' : 'stop_hit'), o.pnl,
    o.openedAt ?? OPEN_AT, o.status === 'open' ? null : '2026-07-15T15:00:00.000Z',
  )
  return id
}

function seedSignal(db: Database.Database, o: {
  id: string; rr?: number; conf?: number | null; pattern?: string | null; level?: string | null
}): void {
  db.prepare(`
    INSERT INTO signals (id, symbol, setup_type, direction, trigger_price, trigger_volume,
      entry_zone_low, entry_zone_high, stop_level, target_level, risk_reward, rationale,
      status, fired_at, expires_at, pattern_type, level_type, confirmation_score)
    VALUES (?, 'SPY', 'orb', 'long', 100, 1000, 99.9, 100.1, 99, 102, ?, 'seed',
      'expired', ?, ?, ?, ?, ?)
  `).run(o.id, o.rr ?? 2.0, OPEN_AT, '2026-07-15T14:00:00.000Z', o.pattern ?? null, o.level ?? null, o.conf ?? null)
}

describe('EdgeLab.mineFindings', () => {
  it('finds a seeded hot slice with exact expectancyR / parent / delta, both directions', () => {
    const db = openFlowTradeDb(':memory:')
    // Hot: 20 QQQ trades at +2R each. Cold baseline: 60 SPY at −1R each.
    for (let i = 0; i < 20; i++) seedShadow(db, { symbol: 'QQQ', pnl: 20 })
    for (let i = 0; i < 60; i++) seedShadow(db, { symbol: 'SPY', pnl: -10 })

    const findings = new EdgeLab(db).mineFindings()
    // Every other dimension has a single slice (delta 0) or no data — exactly
    // the two symbol slices clear the bar.
    assert.equal(findings.length, 2)

    const qqq = findings.find(f => f.slice === 'QQQ')!
    assert.equal(qqq.dimension, 'symbol')
    assert.equal(qqq.n, 20)
    assert.equal(qqq.winRate, 1)
    assert.equal(qqq.expectancyR, 2)
    // Parent: (20×2 + 60×−1) / 80 = −0.25
    assert.equal(qqq.parentExpectancyR, -0.25)
    assert.equal(qqq.deltaR, 2.25)
    assert.equal(qqq.direction, 'exploit')

    const spy = findings.find(f => f.slice === 'SPY')!
    assert.equal(spy.n, 60)
    assert.equal(spy.winRate, 0)
    assert.equal(spy.expectancyR, -1)
    assert.equal(spy.deltaR, -0.75)
    assert.equal(spy.direction, 'avoid')

    // Sort: |Δ|×√n → QQQ (2.25×√20 ≈ 10.1) before SPY (0.75×√60 ≈ 5.8)
    assert.equal(findings[0]!.slice, 'QQQ')
  })

  it('suppresses slices below the minimum sample (n < 15)', () => {
    const db = openFlowTradeDb(':memory:')
    for (let i = 0; i < MIN_SLICE_N - 1; i++) seedShadow(db, { symbol: 'QQQ', pnl: 20 })  // hot but n=14
    for (let i = 0; i < 60; i++) seedShadow(db, { symbol: 'SPY', pnl: -10 })

    const findings = new EdgeLab(db).mineFindings()
    assert.ok(!findings.some(f => f.slice === 'QQQ'), 'n=14 slice must never be reported')
    // The suppression is per-slice, not per-dimension: SPY itself still qualifies.
    assert.ok(findings.some(f => f.slice === 'SPY' && f.direction === 'avoid'))
  })

  it('suppresses slices whose |delta| is under 0.15R', () => {
    const db = openFlowTradeDb(':memory:')
    for (let i = 0; i < 40; i++) seedShadow(db, { symbol: 'SPY', pnl: 0, status: 'eod_flat' })  // 0R
    for (let i = 0; i < 20; i++) seedShadow(db, { symbol: 'QQQ', pnl: 1.2 })                    // +0.12R
    // Parent = 0.04R; QQQ Δ = +0.08, SPY Δ = −0.04 — both under MIN_DELTA_R.
    assert.ok(MIN_DELTA_R > 0.08)
    assert.equal(new EdgeLab(db).mineFindings().length, 0)
  })

  it('caps findings at 12, sorted by |delta| × sqrt(n)', () => {
    const db = openFlowTradeDb(':memory:')
    // 14 symbols with alternating strong edges + one neutral mass.
    for (let s = 0; s < 14; s++) {
      const r = s % 2 === 0 ? 1 + s * 0.1 : -1 - s * 0.1
      for (let i = 0; i < 20; i++) seedShadow(db, { symbol: `SY${s}`, pnl: r * 10 })
    }
    const findings = new EdgeLab(db).mineFindings()
    assert.ok(findings.length <= MAX_FINDINGS)
    for (let i = 1; i < findings.length; i++) {
      const score = (f: typeof findings[number]) => Math.abs(f.deltaR) * Math.sqrt(f.n)
      assert.ok(score(findings[i - 1]!) >= score(findings[i]!) - 1e-9)
    }
  })
})

describe('EdgeLab R computation and pooling', () => {
  it('computes R as (pnl/quantity)/|entry−stop| and excludes zero-risk rows', () => {
    const db = openFlowTradeDb(':memory:')
    seedShadow(db, { pnl: 25, qty: 10, entry: 100, stop: 99.5 })   // (25/10)/0.5 = +5R
    seedShadow(db, { pnl: -3, qty: 6,  entry: 50,  stop: 51, direction: 'short' })  // (−3/6)/1 = −0.5R
    seedShadow(db, { pnl: 99, qty: 10, entry: 100, stop: 100 })    // zero risk → excluded
    seedShadow(db, { pnl: null, status: 'open' })                  // open → not in pool

    const { overall } = new EdgeLab(db).summary()
    assert.equal(overall.n, 2)
    assert.equal(overall.excluded, 1)
    assert.equal(overall.totalR, 4.5)
    assert.equal(overall.expectancyR, 2.25)
    assert.equal(overall.winRate, 0.5)
    assert.equal(overall.shadowN, 2)
    assert.equal(overall.realN, 0)
  })

  it('pools resolved signal-linked positions using initial_quantity as the R basis', () => {
    const db = openFlowTradeDb(':memory:')
    seedSignal(db, { id: 'sig_p1' })
    // Scaled position: quantity shrank to 5, initial 10. R = (20/10)/1 = +2, not +4.
    db.prepare(`
      INSERT INTO positions (id, signal_id, symbol, direction, entry_price, stop_level, target_level,
        quantity, initial_quantity, status, pnl, opened_at, closed_at)
      VALUES ('pos1', 'sig_p1', 'SPY', 'long', 100, 99, 102, 5, 10, 'target_hit', 20, ?, ?)
    `).run(OPEN_AT, '2026-07-15T15:00:00.000Z')
    // A position without signal_id must NOT enter the pool (no dimensions to join).
    db.prepare(`
      INSERT INTO positions (id, signal_id, symbol, direction, entry_price, stop_level, target_level,
        quantity, status, pnl, opened_at, closed_at)
      VALUES ('pos2', NULL, 'SPY', 'long', 100, 99, 102, 10, 'stop_hit', -10, ?, ?)
    `).run(OPEN_AT, '2026-07-15T15:00:00.000Z')

    const { overall } = new EdgeLab(db).summary()
    assert.equal(overall.n, 1)
    assert.equal(overall.realN, 1)
    assert.equal(overall.totalR, 2)
  })

  it('signal-join dimensions (rr band, confirmation) only count linked trades', () => {
    const db = openFlowTradeDb(':memory:')
    seedSignal(db, { id: 'sig_a', rr: 2.2, conf: 4 })
    seedSignal(db, { id: 'sig_b', rr: 3.5, conf: 5 })
    seedShadow(db, { pnl: 20, signalId: 'sig_a' })
    seedShadow(db, { pnl: -10, signalId: 'sig_b' })
    seedShadow(db, { pnl: -10, signalId: null })  // unlinked — excluded from these dims only

    const { dimensions } = new EdgeLab(db).summary()
    const rr   = dimensions.find(d => d.dimension === 'rr_band')!
    const conf = dimensions.find(d => d.dimension === 'confirmation_score')!
    const sym  = dimensions.find(d => d.dimension === 'symbol')!
    assert.equal(rr.parentN, 2)
    assert.deepEqual(rr.slices.map(s => s.slice), ['2–2.5', '3+'])
    assert.equal(conf.parentN, 2)
    assert.deepEqual(conf.slices.map(s => s.slice), ['4', '5'])
    assert.equal(sym.parentN, 3)  // the unlinked trade still slices by symbol
  })
})

describe('ET hour / day-of-week bucketing', () => {
  it('extracts the ET hour across DST (EDT and EST)', () => {
    assert.equal(etHour('2026-07-15T13:45:00.000Z'), 9)   // EDT: UTC−4
    assert.equal(etHour('2026-01-15T14:30:00.000Z'), 9)   // EST: UTC−5
    assert.equal(etHour('2026-07-15T19:59:00.000Z'), 15)
    assert.equal(etHour('not-a-date'), null)
  })

  it('extracts the ET weekday', () => {
    assert.equal(etDayOfWeek('2026-07-15T13:45:00.000Z'), 'Wed')
    assert.equal(etDayOfWeek('2026-01-15T14:30:00.000Z'), 'Thu')
    // 01:00 UTC Saturday is still Friday evening in New York
    assert.equal(etDayOfWeek('2026-07-18T01:00:00.000Z'), 'Fri')
    assert.equal(etDayOfWeek('', ), null)
  })

  it('buckets trades into zero-padded hour slices in chronological order', () => {
    const db = openFlowTradeDb(':memory:')
    seedShadow(db, { pnl: 20,  openedAt: '2026-07-15T13:45:00.000Z' })  // 09:00 ET
    seedShadow(db, { pnl: -10, openedAt: '2026-07-15T18:10:00.000Z' })  // 14:00 ET
    seedShadow(db, { pnl: -10, openedAt: '2026-07-15T18:40:00.000Z' })  // 14:00 ET
    const hours = new EdgeLab(db).summary().dimensions.find(d => d.dimension === 'hour_et')!
    assert.deepEqual(hours.slices.map(s => s.slice), ['09:00', '14:00'])
    assert.equal(hours.slices[1]!.n, 2)
  })

  it('rrBand edges', () => {
    assert.equal(rrBand(2), '2–2.5')
    assert.equal(rrBand(2.49), '2–2.5')
    assert.equal(rrBand(2.5), '2.5–3')
    assert.equal(rrBand(3), '3+')
    assert.equal(rrBand(40.6), '3+')
    assert.equal(rrBand(1.9), '<2')
  })
})

describe('createShadowPathRecorder (MFE/MAE capture)', () => {
  const getPath = (db: Database.Database, id: string) =>
    db.prepare('SELECT mfe, mae FROM shadow_trades WHERE id = ?').get(id) as { mfe: number | null; mae: number | null }

  it('long: records excursions in R units and only ever improves', () => {
    const db  = openFlowTradeDb(':memory:')
    const rec = createShadowPathRecorder(db)
    const id  = seedShadow(db, { pnl: null, status: 'open', entry: 100, stop: 99 })  // risk 1
    const sh  = { id, direction: 'long', entry_price: 100, stop_level: 99 }

    rec(sh, 100.5)                                       // fav +0.5, adv −0.5
    assert.deepEqual(getPath(db, id), { mfe: 0.5, mae: 0 })
    rec(sh, 100.2)                                       // nothing improves → untouched
    assert.deepEqual(getPath(db, id), { mfe: 0.5, mae: 0 })
    rec(sh, 99.3)                                        // adverse 0.7 → mae improves, mfe kept
    assert.deepEqual(getPath(db, id), { mfe: 0.5, mae: 0.7 })
    rec(sh, 101.5)                                       // favorable 1.5 → mfe improves, mae kept
    assert.deepEqual(getPath(db, id), { mfe: 1.5, mae: 0.7 })
  })

  it('short: mirrors the excursion signs', () => {
    const db  = openFlowTradeDb(':memory:')
    const rec = createShadowPathRecorder(db)
    const id  = seedShadow(db, { pnl: null, status: 'open', direction: 'short', entry: 100, stop: 101 })
    const sh  = { id, direction: 'short', entry_price: 100, stop_level: 101 }

    rec(sh, 99)                                          // short: down 1 = favorable 1R
    assert.deepEqual(getPath(db, id), { mfe: 1, mae: 0 })
    rec(sh, 100.4)                                       // up 0.4 = adverse 0.4R
    assert.deepEqual(getPath(db, id), { mfe: 1, mae: 0.4 })
  })

  it('never touches closed rows and never divides by zero risk', () => {
    const db  = openFlowTradeDb(':memory:')
    const rec = createShadowPathRecorder(db)
    const closedId = seedShadow(db, { pnl: 10, status: 'target_hit', entry: 100, stop: 99 })
    rec({ id: closedId, direction: 'long', entry_price: 100, stop_level: 99 }, 150)
    assert.deepEqual(getPath(db, closedId), { mfe: null, mae: null })

    const zeroId = seedShadow(db, { pnl: null, status: 'open', entry: 100, stop: 100 })
    rec({ id: zeroId, direction: 'long', entry_price: 100, stop_level: 100 }, 150)  // no throw
    assert.deepEqual(getPath(db, zeroId), { mfe: null, mae: null })
  })
})
