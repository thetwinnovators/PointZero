import { describe, it, beforeEach, afterEach } from 'vitest'
import assert from 'node:assert/strict'
import { FlowTradeModule } from '../index.js'

// Regression: 'disabled' scorecard status gates CAPITAL, never DATA.
// Auto-disabled buckets (PF < 0.7 at n ≥ 10) previously opened no shadow
// trades either, freezing their evidence forever — the silent-engine behavior
// observed live on 2026-07-21: QQQM/IBIT pullback signals hit the disabled
// pullback_continuation/other/trend_expansion bucket and produced nothing.

let m: any

function rawSignal(over: Record<string, any> = {}) {
  return {
    id: `sig_${Math.random().toString(36).slice(2, 10)}`,
    symbol: 'QQQM',
    setup_type: 'pullback_continuation',
    direction: 'long',
    trigger_price: 200,
    trigger_volume: 50_000,
    entry_zone_low: 199.8,
    entry_zone_high: 200.2,
    stop_level: 198,
    target_level: 205,
    risk_reward: 2.5,
    rationale: 'test',
    fired_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
    regime: 'trend_expansion',
    confirmation_score: 4,
    ...over,
  }
}

function seedDisabled(strategy: string, bucket: string, regime: string): void {
  m.db.prepare(`
    INSERT INTO scorecard (strategy, symbol_bucket, regime, version, sample_size,
      wins, losses, total_pnl, gross_wins, gross_losses, max_drawdown, status, updated_at)
    VALUES (?, ?, ?, 'v4', 10, 2, 8, -120, 30, 150, 80, 'disabled', ?)
  `).run(strategy, bucket, regime, new Date().toISOString())
}

function fire(raw: any): void {
  m.writeSignal(raw, 'active')
  m.actOnSignal(raw, 'autopilot', true)
}

function shadowsFor(symbol: string): any[] {
  return m.db.prepare('SELECT * FROM shadow_trades WHERE symbol = ?').all(symbol)
}

function count(table: string): number {
  return (m.db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c
}

beforeEach(() => {
  m = new FlowTradeModule(':memory:') as any
  m.accountBalance = 100_000
})
afterEach(() => { m.db.close() })

describe('shadow gating — disabled buckets keep learning', () => {
  it('approved symbol whose bucket is disabled: shadow opens, no real order (the 2026-07-21 QQQM case)', () => {
    seedDisabled('pullback_continuation', 'other', 'trend_expansion')
    fire(rawSignal())

    const sh = shadowsFor('QQQM')
    assert.equal(sh.length, 1)
    assert.equal(sh[0].status, 'open')
    assert.equal(sh[0].setup_type, 'pullback_continuation')
    assert.equal(sh[0].regime, 'trend_expansion')
    // Capital stays gated: disabled means no paper fill, no approval item.
    assert.equal(count('positions'), 0)
    assert.equal(count('approval_queue'), 0)
  })

  it('unapproved symbol in ETF-only mode with a disabled bucket: still shadows', () => {
    seedDisabled('pullback_continuation', 'high_beta', 'trend_expansion')
    fire(rawSignal({ symbol: 'TSLA' }))

    const sh = shadowsFor('TSLA')
    assert.equal(sh.length, 1)
    assert.equal(sh[0].status, 'open')
    assert.equal(count('positions'), 0)
  })

  it('one open shadow per symbol — a re-fire on the next bar does not stack', () => {
    seedDisabled('pullback_continuation', 'other', 'trend_expansion')
    fire(rawSignal())
    fire(rawSignal())

    assert.equal(shadowsFor('QQQM').length, 1)
  })

  it('news_distorted stays a true no-trade regime — no shadow either', () => {
    fire(rawSignal({ regime: 'news_distorted' }))

    assert.equal(shadowsFor('QQQM').length, 0)
    assert.equal(count('shadow_trades'), 0)
  })

  it('FULL-tier real fill uses the trigger price — bracket stays valid (2026-07-24 SPY reject)', () => {
    // The old entry-zone-midpoint fill sat 0.25% off the trigger, which on this
    // exact live setup pushed a short's entry (737.26) past its take-profit
    // (737.35) — an inverted bracket the broker rejected.
    m.executionRouter.updateConfig({ provider: 'local' })
    m.db.prepare(`
      INSERT INTO scorecard (strategy, symbol_bucket, regime, version, sample_size,
        wins, losses, total_pnl, gross_wins, gross_losses, max_drawdown, status, updated_at)
      VALUES ('failed_breakout_fade', 'etf', 'no_trade_chop', 'v4', 67, 40, 27, 262, 462, 200, 20, 'full', ?)
    `).run(new Date().toISOString())

    fire(rawSignal({
      symbol: 'SPY', setup_type: 'failed_breakout_fade', direction: 'short',
      regime: 'no_trade_chop',
      trigger_price: 739.11, entry_zone_low: 735.41, entry_zone_high: 739.11,
      stop_level: 739.99, target_level: 737.35, risk_reward: 2.0,
    }))

    const pos = m.db.prepare("SELECT * FROM positions WHERE symbol = 'SPY'").all()
    assert.equal(pos.length, 1, 'FULL tier must place a real (local-sim) fill')
    assert.equal(pos[0].entry_price, 739.11)             // trigger — not zone midpoint 737.26
    assert.ok(pos[0].target_level < pos[0].entry_price)  // short: take-profit below entry
    assert.ok(pos[0].stop_level   > pos[0].entry_price)  // short: stop above entry
    assert.equal(pos[0].status, 'open')
    assert.equal(shadowsFor('SPY').length, 0)            // real fill, not a shadow

    // Consumption state: a filled signal is recorded as taken.
    const sigRow = m.db.prepare("SELECT attempt_status, attempted_at FROM signals WHERE symbol = 'SPY'").get()
    assert.equal(sigRow.attempt_status, 'filled')
    assert.ok(sigRow.attempted_at)
  })

  it('one REAL position per correlated group — the second index signal shadows (2026-07-24 triple-short)', () => {
    m.executionRouter.updateConfig({ provider: 'local' })
    // Full-tier bucket covering both SPY and QQQ (both symbolBucket 'etf').
    m.db.prepare(`
      INSERT INTO scorecard (strategy, symbol_bucket, regime, version, sample_size,
        wins, losses, total_pnl, gross_wins, gross_losses, max_drawdown, status, updated_at)
      VALUES ('failed_breakout_fade', 'etf', 'no_trade_chop', 'v4', 67, 40, 27, 262, 462, 200, 20, 'full', ?)
    `).run(new Date().toISOString())

    fire(rawSignal({
      symbol: 'SPY', setup_type: 'failed_breakout_fade', direction: 'short',
      regime: 'no_trade_chop', trigger_price: 738.12,
      entry_zone_low: 734.43, entry_zone_high: 738.12,
      stop_level: 739.99, target_level: 734.00, risk_reward: 2.2,
    }))
    fire(rawSignal({
      symbol: 'QQQ', setup_type: 'failed_breakout_fade', direction: 'short',
      regime: 'no_trade_chop', trigger_price: 683.90,
      entry_zone_low: 680.48, entry_zone_high: 683.90,
      stop_level: 685.60, target_level: 680.00, risk_reward: 2.2,
    }))

    // First index signal claims the group with a real fill…
    assert.equal(m.db.prepare("SELECT COUNT(*) AS c FROM positions WHERE symbol = 'SPY' AND status = 'open'").get().c, 1)
    // …the second is capital-blocked into a shadow: no position, rep preserved.
    assert.equal(m.db.prepare("SELECT COUNT(*) AS c FROM positions WHERE symbol = 'QQQ'").get().c, 0)
    assert.equal(shadowsFor('QQQ').length, 1)
  })

  it('markSignalAttempt records rejects with a reason and keeps the FIRST attempt time', () => {
    const raw = rawSignal()
    m.writeSignal(raw, 'active')

    m.markSignalAttempt(raw.id, 'rejected', 'take_profit on the wrong side of entry')
    const row = m.db.prepare('SELECT * FROM signals WHERE id = ?').get(raw.id)
    assert.equal(row.attempt_status, 'rejected')
    assert.equal(row.attempt_reason, 'take_profit on the wrong side of entry')
    assert.ok(row.attempted_at)

    m.markSignalAttempt(raw.id, 'filled')
    const row2 = m.db.prepare('SELECT * FROM signals WHERE id = ?').get(raw.id)
    assert.equal(row2.attempted_at, row.attempted_at)  // COALESCE preserves first attempt
    assert.equal(row2.attempt_status, 'filled')
  })
})
