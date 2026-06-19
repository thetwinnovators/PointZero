import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { openFlowTradeDb } from '../db.js'
import { RiskEngine } from '../riskEngine.js'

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

describe('RiskEngine.convictionShares', () => {
  it('returns the documented share bands', () => {
    const { eng } = freshEngine()

    // Score 4 band: 5–10 shares (rrFactor 0 at 2.0, 1 at 4.0+).
    assert.equal(eng.convictionShares(4, 2.0), 5)
    assert.equal(eng.convictionShares(4, 4.0), 10)
    // Score 5 band: 10–20 shares.
    assert.equal(eng.convictionShares(5, 2.0), 10)
    assert.equal(eng.convictionShares(5, 4.0), 20)
    // R/R clamps above 4.0 (no extra shares beyond the band ceiling).
    assert.equal(eng.convictionShares(5, 6.0), 20)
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
