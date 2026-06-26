import assert from 'node:assert/strict'
import { describe, it } from 'vitest'

function makeIntent(overrides = {}): import('../models/CanonicalOrderIntent.js').CanonicalOrderIntent {
  return {
    intentId:     'int_test_001',
    strategyId:   'momentum_breakout',
    regime:       'trend_expansion',
    symbol:       'AAPL',
    side:         'buy',
    quantityType: 'shares',
    quantity:     10,
    entryType:    'limit',
    entryPrice:   180,
    stopLoss:     175,
    takeProfit:   190,
    tif:          'day',
    sourceMode:   'autopilot',
    environment:  'sim',
    metadata:     { flowTradeVersion: 'v4' },
    ...overrides,
  }
}

describe('AlpacaExecutionProvider', () => {
  it('submits a native bracket order with both protective legs', async () => {
    const { AlpacaExecutionProvider } = await import('../providers/AlpacaExecutionProvider.js')
    const calls: Array<{ path: string; opts: any }> = []
    const fetchAlpaca = async (path: string, opts?: any) => {
      calls.push({ path, opts })
      return { id: 'alp_1', status: 'new', submitted_at: '2026-06-18T14:00:00Z' }
    }
    const p = new AlpacaExecutionProvider(fetchAlpaca, 'sim')
    const ack = await p.submitOrder(makeIntent())

    const body = calls[0]!.opts.body
    assert.equal(body.order_class, 'bracket', 'must be a bracket order')
    assert.equal(body.take_profit.limit_price, 190)
    assert.equal(body.stop_loss.stop_price, 175)
    assert.equal(body.type, 'limit')
    assert.equal(body.limit_price, 180)
    assert.equal(body.side, 'buy')
    assert.equal(body.client_order_id, 'int_test_001', 'client_order_id = intentId for broker idempotency')
    assert.equal(ack.providerOrderId, 'alp_1')
    assert.equal(ack.status, 'pending', "'new' normalizes to 'pending'")
  })

  it('returns the existing order on a duplicate client_order_id (broker idempotency)', async () => {
    const { AlpacaExecutionProvider } = await import('../providers/AlpacaExecutionProvider.js')
    let posted = 0
    const fetchAlpaca = async (path: string, opts?: any) => {
      if (path === '/v2/orders' && opts?.method === 'POST') {
        posted++
        throw new Error('Alpaca API 422: {"code":40010001,"message":"client_order_id must be unique, already exists"}')
      }
      if (path.startsWith('/v2/orders:by_client_order_id')) {
        return { id: 'alp_existing', status: 'filled', filled_avg_price: '180.05', filled_qty: '10' }
      }
      throw new Error('unexpected path ' + path)
    }
    const p = new AlpacaExecutionProvider(fetchAlpaca, 'sim')
    const ack = await p.submitOrder(makeIntent())

    assert.equal(posted, 1, 'POST attempted exactly once')
    assert.equal(ack.providerOrderId, 'alp_existing', 'falls back to the existing order')
    assert.equal(ack.status, 'filled')
  })

  it('flattenAll liquidates positions and cancels resting orders', async () => {
    const { AlpacaExecutionProvider } = await import('../providers/AlpacaExecutionProvider.js')
    const calls: Array<{ path: string; method?: string }> = []
    const fetchAlpaca = async (path: string, opts?: any) => {
      calls.push({ path, method: opts?.method })
      return [{ symbol: 'AAPL', status: 200, order_id: 'o1' }]
    }
    const p = new AlpacaExecutionProvider(fetchAlpaca, 'sim')
    const res = await p.flattenAll()

    assert.ok(
      calls.some(c => c.path === '/v2/positions?cancel_orders=true' && c.method === 'DELETE'),
      'liquidates all positions and cancels resting orders in one call',
    )
    assert.equal(res[0]!.symbol, 'AAPL')
    assert.equal(res[0]!.flattened, true)
  })

  it('healthCheck reflects Alpaca account state', async () => {
    const { AlpacaExecutionProvider } = await import('../providers/AlpacaExecutionProvider.js')
    const blocked = new AlpacaExecutionProvider(async () => ({ status: 'ACTIVE', trading_blocked: true }), 'sim')
    assert.equal((await blocked.healthCheck()).healthy, false, 'trading_blocked → unhealthy')

    const active = new AlpacaExecutionProvider(async () => ({ status: 'ACTIVE', trading_blocked: false }), 'sim')
    assert.equal((await active.healthCheck()).healthy, true, 'active account → healthy')
  })
})

describe('autopilot account-level hard gates', () => {
  it('forces disabled when the daily-loss breaker has tripped', async () => {
    const { checkAutopilotEligibility } = await import('../../autopilotEligibility.js')
    const r = checkAutopilotEligibility(
      'momentum_breakout', 'AAPL', 'trend_expansion', null,
      { dailyLossBlocked: true, consecLossBlocked: false },
    )
    assert.equal(r.tier, 'disabled')
    assert.equal(r.sizeMultiplier, 0)
  })

  it('forces disabled on the consecutive-loss breaker', async () => {
    const { checkAutopilotEligibility } = await import('../../autopilotEligibility.js')
    const r = checkAutopilotEligibility(
      'orb', 'SPY', 'trend_expansion', null,
      { dailyLossBlocked: false, consecLossBlocked: true },
    )
    assert.equal(r.tier, 'disabled')
    assert.equal(r.sizeMultiplier, 0)
  })
})
