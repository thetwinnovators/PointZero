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
})
