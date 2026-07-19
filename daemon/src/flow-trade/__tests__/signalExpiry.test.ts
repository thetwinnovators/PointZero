import { describe, it, beforeEach, afterEach } from 'vitest'
import assert from 'node:assert/strict'
import type Database from 'better-sqlite3'
import { openFlowTradeDb, sweepExpiredSignals } from '../db.js'

const NOW = '2026-07-17T15:00:00.000Z'

let db: Database.Database

function insertSignal(id: string, status: string, expiresAt: string): void {
  db.prepare(`
    INSERT INTO signals
      (id, symbol, setup_type, direction, trigger_price, trigger_volume,
       entry_zone_low, entry_zone_high, stop_level, target_level,
       risk_reward, rationale, status, fired_at, expires_at)
    VALUES (?, 'SPY', 'momentum_breakout', 'long', 500, 10000,
            500, 502, 495, 512, 2.4, 'test', ?, '2026-07-17T14:00:00.000Z', ?)
  `).run(id, status, expiresAt)
}

function statusOf(id: string): string {
  return (db.prepare('SELECT status FROM signals WHERE id = ?').get(id) as { status: string }).status
}

beforeEach(() => { db = openFlowTradeDb(':memory:') })
afterEach(() => { db.close() })

describe('sweepExpiredSignals', () => {
  it('marks active signals past expires_at as expired', () => {
    insertSignal('past',   'active', '2026-07-17T14:30:00.000Z')  // 30 min ago
    insertSignal('future', 'active', '2026-07-17T15:30:00.000Z')  // 30 min ahead
    const changed = sweepExpiredSignals(db, NOW)
    assert.equal(changed, 1)
    assert.equal(statusOf('past'),   'expired')
    assert.equal(statusOf('future'), 'active')
  })

  it('never touches non-active rows (historical statuses preserved)', () => {
    insertSignal('blocked', 'risk_blocked',    '2026-07-17T14:30:00.000Z')
    insertSignal('below',   'below_threshold', '2026-07-17T14:30:00.000Z')
    insertSignal('already', 'expired',         '2026-07-17T14:30:00.000Z')
    const changed = sweepExpiredSignals(db, NOW)
    assert.equal(changed, 0)
    assert.equal(statusOf('blocked'), 'risk_blocked')
    assert.equal(statusOf('below'),   'below_threshold')
    assert.equal(statusOf('already'), 'expired')
  })

  it('is idempotent — a second sweep finds nothing left to expire', () => {
    insertSignal('past', 'active', '2026-07-17T14:30:00.000Z')
    assert.equal(sweepExpiredSignals(db, NOW), 1)
    assert.equal(sweepExpiredSignals(db, NOW), 0)
  })

  it('leaves a signal expiring exactly at now untouched (strict <)', () => {
    insertSignal('edge', 'active', NOW)
    assert.equal(sweepExpiredSignals(db, NOW), 0)
    assert.equal(statusOf('edge'), 'active')
  })
})
