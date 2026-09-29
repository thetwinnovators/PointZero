/**
 * The month-by-month evidence ledger.
 *
 * What is worth pinning here is not that it adds up — it is the handful of
 * choices that would mislead quietly if they broke: the month range staying
 * continuous so a gap reads as a gap, the Eastern-time bucketing that decides
 * which month a late trade belongs to, and the filters that have to match the
 * tables these charts sit beside. A chart that disagrees with the table above
 * it is worse than no chart, and nothing about it would look wrong.
 */
import { describe, it, expect } from 'vitest'
import { computeMonthlyLedger, monthOfET, monthRange } from '../monthlyLedger.js'

/** A db whose three queries are told apart by what they select. */
function fakeDb(rows: { strat?: unknown[]; pat?: unknown[]; sess?: unknown[] }) {
  return {
    prepare(sql: string) {
      const pick = sql.includes('pattern_type') ? rows.pat
        : sql.includes('setup_type AS setup') ? rows.strat
        : rows.sess
      return { all: () => (pick ?? []) as unknown[] }
    },
  }
}

describe('monthOfET', () => {
  it('buckets by Eastern time, not UTC', () => {
    // 01:30 UTC on 1 October is still 21:30 on 30 September in New York.
    expect(monthOfET('2026-10-01T01:30:00Z')).toBe('2026-09')
    expect(monthOfET('2026-10-01T16:00:00Z')).toBe('2026-10')
  })

  it('gives back null rather than a wrong month for junk', () => {
    expect(monthOfET(null)).toBeNull()
    expect(monthOfET('not a date')).toBeNull()
  })
})

describe('monthRange', () => {
  it('is continuous, so a month nobody traded is still a column', () => {
    expect(monthRange('2026-01', '2026-05')).toEqual(['2026-01', '2026-02', '2026-03', '2026-04', '2026-05'])
  })

  it('crosses a year boundary', () => {
    expect(monthRange('2025-11', '2026-02')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02'])
  })

  it('handles a single month, and refuses a reversed pair instead of spinning', () => {
    expect(monthRange('2026-03', '2026-03')).toEqual(['2026-03'])
    expect(monthRange('2026-05', '2026-01')).toEqual([])
  })
})

describe('computeMonthlyLedger', () => {
  it('leaves a quiet month in place rather than closing the gap', () => {
    const out = computeMonthlyLedger(fakeDb({
      pat: [
        { pattern: 'hammer', pnl: 100, risk: 50, closed_at: '2026-01-15T18:00:00Z' },
        // Nothing in February.
        { pattern: 'hammer', pnl: -25, risk: 50, closed_at: '2026-03-10T18:00:00Z' },
      ],
    }))

    expect(out.months).toEqual(['2026-01', '2026-02', '2026-03'])
    const hammer = out.patterns.series.find((s) => s.key === 'hammer')
    expect(hammer?.points.map((p) => p.n)).toEqual([1, 0, 1])
    // +2R in January, −0.5R in March.
    expect(hammer?.points.map((p) => p.value)).toEqual([2, 0, -0.5])
    expect(hammer?.total).toMatchObject({ n: 2, wins: 1, losses: 1, value: 1.5 })
  })

  it('counts strategies in money, because their rows carry no risk', () => {
    const out = computeMonthlyLedger(fakeDb({
      strat: [
        { symbol: 'SPY', pnl: 120, closed_at: '2026-04-02T18:00:00Z', strategy: 'orb' },
        { symbol: 'SPY', pnl: -40, closed_at: '2026-04-20T18:00:00Z', strategy: 'orb' },
      ],
    }))

    expect(out.strategies.metric).toBe('usd')
    const orb = out.strategies.series.find((s) => s.key === 'orb')
    expect(orb?.total).toMatchObject({ n: 2, wins: 1, losses: 1, value: 80, grossWin: 120, grossLoss: 40 })
  })

  it('drops symbols the engine can no longer trade, exactly as the table does', () => {
    const out = computeMonthlyLedger(fakeDb({
      strat: [
        { symbol: 'SPY',  pnl: 100, closed_at: '2026-04-02T18:00:00Z', strategy: 'orb' },
        // Not in any correlation group — retired-era history gates nothing.
        { symbol: 'ZZZZ', pnl: 999, closed_at: '2026-04-03T18:00:00Z', strategy: 'orb' },
      ],
    }))

    expect(out.strategies.series.find((s) => s.key === 'orb')?.total).toMatchObject({ n: 1, value: 100 })
  })

  it('names the series with no trades rather than dropping them silently', () => {
    const out = computeMonthlyLedger(fakeDb({
      strat: [{ symbol: 'SPY', pnl: 10, closed_at: '2026-04-02T18:00:00Z', strategy: 'orb' }],
    }))

    expect(out.strategies.series.map((s) => s.key)).toEqual(['orb'])
    expect(out.strategies.empty).toContain('momentum_breakout')
    expect(out.strategies.empty).toContain('vwap_reclaim')
  })

  it('keeps off-hours out of the session ledger, as the session table does', () => {
    const out = computeMonthlyLedger(fakeDb({
      sess: [
        // 14:00 UTC = 10:00 ET — inside the opening drive.
        { symbol: 'SPY', opened_at: '2026-04-02T14:00:00Z', closed_at: '2026-04-02T18:00:00Z', pnl: 50, risk: 25 },
        // 02:00 UTC = 22:00 ET the evening before — off hours, gates nothing.
        { symbol: 'SPY', opened_at: '2026-04-03T02:00:00Z', closed_at: '2026-04-03T18:00:00Z', pnl: 999, risk: 25 },
      ],
    }))

    const drive = out.sessions.series.find((s) => s.key === 'open_drive')
    expect(drive?.total).toMatchObject({ n: 1, value: 2 })
    expect(out.sessions.series.reduce((n, s) => n + s.total.n, 0)).toBe(1)
  })

  it('returns an empty axis rather than inventing one when nothing has resolved', () => {
    const out = computeMonthlyLedger(fakeDb({}))
    expect(out.months).toEqual([])
    expect(out.strategies.series).toEqual([])
    expect(out.patterns.series).toEqual([])
  })
})
