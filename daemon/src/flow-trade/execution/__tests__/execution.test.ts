import assert from 'node:assert/strict'
import { describe, it } from 'vitest'

// ── Helpers ───────────────────────────────────────────────────────────────────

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

// ── Unit: canonical intent → Tickblaze bridge mapping ─────────────────────────

describe('TickblazeExecutionProvider', () => {
  it('returns existing ack on duplicate intentId (idempotency)', async () => {
    const { TickblazeExecutionProvider } = await import('../providers/TickblazeExecutionProvider.js')

    const calls: string[] = []
    const fakeGlobal = { fetch: async (url: string) => {
      calls.push(url)
      if (url.includes('/orders/by-intent/')) {
        return { ok: true, json: async () => ({ intentId: 'int_test_001', providerOrderId: 'bro_existing', providerEnvironment: 'sim', status: 'filled', acknowledgedAt: new Date().toISOString() }) }
      }
      return { ok: true, json: async () => ({ intentId: 'int_test_001', providerOrderId: 'bro_new', providerEnvironment: 'sim', status: 'filled', acknowledgedAt: new Date().toISOString() }) }
    }}

    const provider = new TickblazeExecutionProvider('http://localhost:7890', 'sim')
    ;(provider as any).call = async (path: string) => {
      calls.push(path)
      if (path.includes('/orders/by-intent/')) return { intentId: 'int_test_001', providerOrderId: 'bro_existing', status: 'filled', providerEnvironment: 'sim', acknowledgedAt: new Date().toISOString() }
      return { intentId: 'int_test_001', providerOrderId: 'bro_new', status: 'filled', providerEnvironment: 'sim', acknowledgedAt: new Date().toISOString() }
    }

    const intent = makeIntent()
    const ack1 = await provider.submitOrder(intent)
    const ack2 = await provider.submitOrder(intent) // second call — should fetch existing

    assert.equal(ack1.providerOrderId, 'bro_new', 'first submit hits /submit-order')
    assert.equal(ack2.providerOrderId, 'bro_existing', 'second submit fetches existing by intentId')
    assert.ok(calls.some(c => c.includes('/orders/by-intent/')), 'idempotency lookup triggered')
  })

  it('reports unhealthy when bridge is unreachable', async () => {
    const { TickblazeExecutionProvider } = await import('../providers/TickblazeExecutionProvider.js')
    const provider = new TickblazeExecutionProvider('http://localhost:9999', 'sim')
    ;(provider as any).call = async () => { throw new Error('connection refused') }

    const health = await provider.healthCheck()
    assert.equal(health.healthy, false)
    assert.ok(health.message?.includes('connection refused'))
  })
})

// ── Unit: LocalPaperExecutionProvider ─────────────────────────────────────────

describe('LocalPaperExecutionProvider', async () => {
  it('inserts position and returns filled ack', async () => {
    const Database = (await import('better-sqlite3')).default
    const { LocalPaperExecutionProvider } = await import('../providers/LocalPaperExecutionProvider.js')
    const { openFlowTradeDb } = await import('../../db.js')

    const db       = openFlowTradeDb(':memory:')
    const provider = new LocalPaperExecutionProvider(db)
    const intent   = makeIntent()

    const ack = await provider.submitOrder(intent)
    assert.equal(ack.status, 'filled')
    assert.equal(ack.fillQty, intent.quantity)
    assert.equal(ack.fillPrice, intent.entryPrice)

    const positions = await provider.getPositions()
    assert.equal(positions.length, 1)
    assert.equal(positions[0]!.symbol, 'AAPL')
  })

  it('flattenAll closes all open positions', async () => {
    const { LocalPaperExecutionProvider } = await import('../providers/LocalPaperExecutionProvider.js')
    const { openFlowTradeDb } = await import('../../db.js')

    const db       = openFlowTradeDb(':memory:')
    const provider = new LocalPaperExecutionProvider(db)

    await provider.submitOrder(makeIntent({ symbol: 'AAPL', intentId: 'int_a' }))
    await provider.submitOrder(makeIntent({ symbol: 'NVDA', intentId: 'int_b' }))

    const results = await provider.flattenAll()
    assert.equal(results.length, 2)
    assert.ok(results.every(r => r.flattened))
    const remaining = await provider.getPositions()
    assert.equal(remaining.length, 0)
  })
})

// ── Unit: KillSwitchService ────────────────────────────────────────────────────

describe('KillSwitchService', async () => {
  it('enforce throws when active', async () => {
    const Database = (await import('better-sqlite3')).default
    const { KillSwitchService } = await import('../../services/killSwitchService.js')
    const { SseHub } = await import('../../sseHub.js')
    const { openFlowTradeDb } = await import('../../db.js')

    const db  = openFlowTradeDb(':memory:')
    const hub = new SseHub()
    const ks  = new KillSwitchService(db, hub)

    ks.activate('test')
    assert.throws(() => ks.enforce(), /Kill switch/)

    ks.deactivate()
    assert.doesNotThrow(() => ks.enforce())
  })

  it('persists active state across restart', async () => {
    const Database = (await import('better-sqlite3')).default
    const { KillSwitchService } = await import('../../services/killSwitchService.js')
    const { SseHub } = await import('../../sseHub.js')
    const { openFlowTradeDb } = await import('../../db.js')

    const db  = openFlowTradeDb(':memory:')
    const hub = new SseHub()
    const ks1 = new KillSwitchService(db, hub)
    ks1.activate()

    const ks2 = new KillSwitchService(db, hub) // simulate restart
    assert.equal(ks2.isActive(), true, 'kill switch persists across restart')
  })
})

// ── Unit: canonical intent config validation ──────────────────────────────────

describe('TradingProviderConfig', () => {
  it('DEFAULT_PROVIDER_CONFIG is the Alpaca paper provider, sim env, kill switch off', async () => {
    const { DEFAULT_PROVIDER_CONFIG } = await import('../models/CanonicalOrderIntent.js')
    assert.equal(DEFAULT_PROVIDER_CONFIG.environment, 'sim')
    assert.equal(DEFAULT_PROVIDER_CONFIG.provider, 'alpaca')
    assert.equal(DEFAULT_PROVIDER_CONFIG.killSwitch, false)
  })
})

// ── Unit: shadow mode (noSubmit) ──────────────────────────────────────────────

describe('Shadow mode', async () => {
  it('noSubmit=true returns pending ack without calling provider', async () => {
    const Database = (await import('better-sqlite3')).default
    const { ExecutionRoutingService } = await import('../../services/executionRoutingService.js')
    const { SseHub } = await import('../../sseHub.js')
    const { openFlowTradeDb } = await import('../../db.js')

    const db      = openFlowTradeDb(':memory:')
    const hub     = new SseHub()
    const router  = new ExecutionRoutingService(db, hub)

    const intent = makeIntent({ metadata: { noSubmit: true } })
    const ack    = await router.submitOrder(intent)

    assert.equal(ack.status, 'pending')
    assert.ok(ack.providerOrderId.startsWith('shadow_'))
  })
})
