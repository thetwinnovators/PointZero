import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { openFlowTradeDb } from '../db.js'
import { RiskEngine, lossCooldownUntil } from '../riskEngine.js'

// CONSEC_LOSS_LIMIT is a private const in riskEngine.ts (= 3). Mirror it here.
const CONSEC_LOSS_LIMIT = 3

function freshEngine(): { db: Database.Database; eng: RiskEngine } {
  // Fresh in-memory DB per test — openFlowTradeDb builds the full schema
  // (incl. daily_risk) so there is no shared state between tests.
  const db = openFlowTradeDb(':memory:')
  return { db, eng: new RiskEngine(db) }
}

describe('RiskEngine.canOpenSignal', () => {
  it('blocks once open positions reach maxPositions', () => {
    const { eng } = freshEngine()
    eng.updateConfig({ maxPositions: 2 })

    // Below the cap → allowed.
    assert.equal(eng.canOpenSignal(100_000).allowed, true)

    eng.incrementPositions()
    eng.incrementPositions() // count = 2 == maxPositions

    const res = eng.canOpenSignal(100_000)
    assert.equal(res.allowed, false)
    assert.equal(res.reason, 'Max positions reached')
  })

  it('trips the daily-loss breaker and blocks when realized_pnl <= -(balance * dailyLossPct)', () => {
    const { eng } = freshEngine()
    eng.updateConfig({ maxPositions: 3, dailyLossPct: 0.02 })
    const balance = 100_000 // loss limit = -2,000

    // NOTE: recordPnl() runs a bare UPDATE and does NOT ensureToday(), so the
    // today-row must already exist or the P&L is silently dropped. Seed the row
    // via canOpenSignal() (which calls ensureToday) before recording P&L.
    assert.equal(eng.canOpenSignal(balance).allowed, true)

    // Just inside the limit → still allowed, not yet blocked.
    eng.recordPnl(-1_999)
    assert.equal(eng.canOpenSignal(balance).allowed, true)
    assert.equal(eng.isDailyLossBlocked(), false)

    // Cross the threshold → blocked this call and persisted.
    eng.recordPnl(-1) // realized_pnl now -2,000 == -(balance*pct)
    const res = eng.canOpenSignal(balance)
    assert.equal(res.allowed, false)
    assert.equal(res.reason, 'Daily loss limit reached')
    assert.equal(eng.isDailyLossBlocked(), true)
  })
})

describe('RiskEngine consecutive-loss breaker', () => {
  it('trips at CONSEC_LOSS_LIMIT losses in a row', () => {
    const { eng } = freshEngine()

    for (let i = 0; i < CONSEC_LOSS_LIMIT - 1; i++) {
      eng.recordLoss()
      assert.equal(eng.consecutiveLossBlocked(), false)
    }

    eng.recordLoss() // hits the limit
    assert.equal(eng.consecutiveLossBlocked(), true)
    // The breaker also sets the daily-loss block flag.
    assert.equal(eng.isDailyLossBlocked(), true)
  })

  it('recordWin resets the consecutive-loss counter', () => {
    const { eng } = freshEngine()

    eng.recordLoss()
    eng.recordLoss()
    assert.equal(eng.getDailyRisk().consecutive_losses, 2)

    eng.recordWin()
    assert.equal(eng.getDailyRisk().consecutive_losses, 0)
    assert.equal(eng.consecutiveLossBlocked(), false)

    // A subsequent single loss does not immediately re-trip the breaker.
    eng.recordLoss()
    assert.equal(eng.consecutiveLossBlocked(), false)
  })
})

describe('RiskEngine.sizePosition', () => {
  it('sizes from equity × riskPct ÷ stop-distance, capped by 10% notional', () => {
    const { eng } = freshEngine()
    eng.updateConfig({ riskPerTradePct: 0.005 }) // $500 risk on $100k

    // Risk binds: $500 / $5 stop = 100 shares (notional 100×$100 = $10k = the cap, allowed).
    assert.equal(eng.sizePosition(100_000, 100, 95), 100)
    // Notional cap binds: $500 / $1 = 500 shares would be $50k — capped at $10k/$100 = 100.
    assert.equal(eng.sizePosition(100_000, 100, 99), 100)
    // Tier multiplier scales the risk budget, not the notional cap.
    assert.equal(eng.sizePosition(100_000, 100, 95, 0.35), 35)
  })

  it('gross cap: sizes only into the remaining 30% total-notional budget', () => {
    const { db, eng } = freshEngine()
    eng.updateConfig({ riskPerTradePct: 0.005 })
    const insert = db.prepare(`
      INSERT INTO positions (id, signal_id, symbol, direction, entry_price, stop_level,
        target_level, quantity, status, opened_at)
      VALUES (?, NULL, ?, 'short', ?, 1, 1, ?, 'open', '2026-07-24T19:39:00.000Z')
    `)
    // Open notional: 100 × $100 + 50 × $300 = $25k of the $30k gross budget.
    insert.run('p1', 'SPY', 100, 100)
    insert.run('p2', 'QQQ', 300, 50)

    // Remaining budget $5k → 50 shares at $100, even though risk allows 100.
    assert.equal(eng.sizePosition(100_000, 100, 95), 50)

    // Budget exhausted → zero, regardless of the per-trade risk math.
    insert.run('p3', 'IWM', 100, 60) // +$6k → $31k open
    assert.equal(eng.sizePosition(100_000, 100, 95), 0)
  })

  it('returns 0 when the trade cannot be sized to one share', () => {
    const { eng } = freshEngine()
    eng.updateConfig({ riskPerTradePct: 0.005 })

    // Risk budget too small for the stop distance.
    assert.equal(eng.sizePosition(1_000, 600, 590), 0)
    // Degenerate inputs.
    assert.equal(eng.sizePosition(100_000, 100, 100), 0) // zero stop distance
    assert.equal(eng.sizePosition(0, 100, 95), 0)        // no equity
    assert.equal(eng.sizePosition(100_000, 100, 95, 0), 0) // shadow tier
  })
})

describe('RiskEngine equity anchor for the daily-loss limit', () => {
  it('setEquityOpen anchors the breaker base regardless of live balance', () => {
    const { eng } = freshEngine()
    eng.updateConfig({ dailyLossPct: 0.02 })
    eng.setEquityOpen(50_000) // limit = $1,000

    assert.equal(eng.canOpenSignal(100_000).allowed, true)
    eng.recordPnl(-1_000)
    // Live balance says $100k (limit $2k) but the anchored base says $50k → blocked.
    assert.equal(eng.canOpenSignal(100_000).allowed, false)
  })

  it('keeps the first snapshot of the day (COALESCE) so a restart cannot move the line', () => {
    const { eng } = freshEngine()
    eng.updateConfig({ dailyLossPct: 0.02 })
    eng.setEquityOpen(50_000)
    eng.setEquityOpen(80_000) // later fetch — must not overwrite

    assert.equal(eng.dailyLossLimit(100_000), 1_000)
  })
})

describe('RiskEngine position counters', () => {
  it('increment/decrement adjust the count and decrement floors at 0', () => {
    const { eng } = freshEngine()
    assert.equal(eng.getDailyRisk().open_position_count, 0)

    eng.incrementPositions()
    eng.incrementPositions()
    assert.equal(eng.getDailyRisk().open_position_count, 2)

    eng.decrementPositions()
    assert.equal(eng.getDailyRisk().open_position_count, 1)

    // Floor at 0 — extra decrements never go negative.
    eng.decrementPositions()
    eng.decrementPositions()
    assert.equal(eng.getDailyRisk().open_position_count, 0)
  })
})

describe('lossCooldownUntil — two straight real losses pause real entries 15 min', () => {
  const T = 1_700_000_000_000

  it('two consecutive losses → cooldown ends 15 min after the most recent', () => {
    const until = lossCooldownUntil([
      { pnl: -12, closedAtMs: T },            // most recent
      { pnl: -8,  closedAtMs: T - 5 * 60_000 },
    ])
    assert.equal(until, T + 15 * 60_000)
  })

  it('a win at the head breaks the streak — no cooldown', () => {
    assert.equal(lossCooldownUntil([
      { pnl: 20, closedAtMs: T },
      { pnl: -8, closedAtMs: T - 5 * 60_000 },
    ]), null)
  })

  it('a scratch (pnl 0) breaks the streak too', () => {
    assert.equal(lossCooldownUntil([
      { pnl: 0,  closedAtMs: T },
      { pnl: -8, closedAtMs: T - 5 * 60_000 },
    ]), null)
  })

  it('one loss alone is not a streak', () => {
    assert.equal(lossCooldownUntil([{ pnl: -8, closedAtMs: T }]), null)
    assert.equal(lossCooldownUntil([]), null)
  })

  it('a third loss slides the window — anchored to the newest close', () => {
    const until = lossCooldownUntil([
      { pnl: -5, closedAtMs: T + 10 * 60_000 }, // newest
      { pnl: -12, closedAtMs: T },
      { pnl: -8, closedAtMs: T - 5 * 60_000 },
    ])
    assert.equal(until, T + 25 * 60_000)
  })
})
