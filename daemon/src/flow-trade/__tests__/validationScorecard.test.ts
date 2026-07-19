import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import type Database from 'better-sqlite3'
import { openFlowTradeDb } from '../db.js'
import { ValidationScorecard } from '../validationScorecard.js'

function seed(db: Database.Database, o: {
  strategy: string; bucket: string; regime: string; version: string; sample: number; status?: string
}) {
  db.prepare(`
    INSERT INTO scorecard (strategy, symbol_bucket, regime, version,
      sample_size, wins, losses, total_pnl, gross_wins, gross_losses, max_drawdown,
      total_r, gross_win_r, gross_loss_r, status, updated_at)
    VALUES (?, ?, ?, ?, ?, 0, 0, 0, 0, 0, 0, 0, 0, 0, ?, '2026-01-01T00:00:00Z')
  `).run(o.strategy, o.bucket, o.regime, o.version, o.sample, o.status ?? 'shadow')
}

describe('ValidationScorecard.getEffectiveEntries', () => {
  it('returns the version-preferred row per combo: v5 at 20+ samples, else v4, else lone v5', () => {
    const db = openFlowTradeDb(':memory:')
    const sc = new ValidationScorecard(db)

    // Mature v5 → v5 wins over v4
    seed(db, { strategy: 'orb', bucket: 'etf', regime: 'open_drive', version: 'v4', sample: 40 })
    seed(db, { strategy: 'orb', bucket: 'etf', regime: 'open_drive', version: 'v5', sample: 25 })
    // Immature v5 → v4 wins (no promotion cliff)
    seed(db, { strategy: 'momentum_breakout', bucket: 'etf', regime: 'trend_expansion', version: 'v4', sample: 30 })
    seed(db, { strategy: 'momentum_breakout', bucket: 'etf', regime: 'trend_expansion', version: 'v5', sample: 5 })
    // v5-only combo (post-cutover bucket) → v5 even when immature
    seed(db, { strategy: 'vwap_reclaim', bucket: 'other', regime: 'trend_expansion', version: 'v5', sample: 3 })

    const eff  = sc.getEffectiveEntries()
    const find = (s: string) => eff.find(e => e.strategy === s)!

    assert.equal(eff.length, 3)  // exactly one row per combo
    assert.equal(find('orb').version, 'v5')
    assert.equal(find('orb').sample_size, 25)
    assert.equal(find('momentum_breakout').version, 'v4')
    assert.equal(find('momentum_breakout').sample_size, 30)
    assert.equal(find('vwap_reclaim').version, 'v5')
  })

  it('exactly at the 20-sample boundary the v5 row takes over', () => {
    const db = openFlowTradeDb(':memory:')
    const sc = new ValidationScorecard(db)
    seed(db, { strategy: 'orb', bucket: 'etf', regime: 'open_drive', version: 'v4', sample: 100 })
    seed(db, { strategy: 'orb', bucket: 'etf', regime: 'open_drive', version: 'v5', sample: 20 })
    assert.equal(sc.getEffectiveEntries()[0]!.version, 'v5')
  })
})
