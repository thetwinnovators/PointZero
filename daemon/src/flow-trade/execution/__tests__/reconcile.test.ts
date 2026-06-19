import { describe, it } from 'vitest'
import assert from 'node:assert/strict'

import { ReconciliationService } from '../reconciliation/reconcileExecutionState.js'
import { openFlowTradeDb } from '../../db.js'
import type { ExecutionProvider } from '../ExecutionProvider.js'
import type { ProviderPosition } from '../models/ProviderModels.js'

// A no-op SSE hub — reconciliation only emits, it never reads back.
const fakeHub = { emit() {} } as any

function mkProviderPosition(symbol: string, size: number): ProviderPosition {
  return {
    providerPositionId: `pp_${symbol}`,
    symbol,
    side: 'long',
    size,
    avgEntry: 100,
    lastReconciledAt: new Date().toISOString(),
  }
}

/** Minimal ExecutionProvider that only needs name + getPositions for reconciliation. */
function fakeProvider(name: string, positions: ProviderPosition[]): ExecutionProvider {
  return {
    name,
    environment: 'sim',
    async healthCheck() { throw new Error('not implemented') },
    async submitOrder() { throw new Error('not implemented') },
    async cancelOrder() { throw new Error('not implemented') },
    async getOpenOrders() { return [] },
    async getPositions() { return positions },
    async getFills() { return [] },
    async flattenSymbol() { throw new Error('not implemented') },
    async flattenAll() { return [] },
  } as ExecutionProvider
}

let posSeq = 0
function insertLocalPosition(
  db: ReturnType<typeof openFlowTradeDb>,
  opts: { symbol: string; quantity: number; provider: string; status?: string },
): void {
  db.prepare(`
    INSERT INTO positions
      (id, signal_id, symbol, direction, entry_price, stop_level, target_level, quantity, status, opened_at, provider)
    VALUES (?, NULL, ?, 'long', 100, 95, 110, ?, ?, ?, ?)
  `).run(
    `pos_${Date.now()}_${posSeq++}`,
    opts.symbol,
    opts.quantity,
    opts.status ?? 'open',
    new Date().toISOString(),
    opts.provider,
  )
}

describe('ReconciliationService', () => {
  it('returns early and never blocks for the local provider', async () => {
    const db = openFlowTradeDb(':memory:')
    const svc = new ReconciliationService(db, fakeHub)

    // Even with local open positions that have no provider counterpart, the
    // local provider short-circuits before counting any mismatch.
    insertLocalPosition(db, { symbol: 'AAPL', quantity: 10, provider: 'local' })
    insertLocalPosition(db, { symbol: 'NVDA', quantity: 5, provider: 'local' })
    insertLocalPosition(db, { symbol: 'TSLA', quantity: 5, provider: 'local' })
    insertLocalPosition(db, { symbol: 'MSFT', quantity: 5, provider: 'local' })

    const provider = fakeProvider('local', [])
    await svc.run(provider)
    assert.equal(svc.isBlocked(), false)
    db.close()
  })

  it('blocks when more than 2 orphan-local mismatches are found', async () => {
    const db = openFlowTradeDb(':memory:')
    const svc = new ReconciliationService(db, fakeHub)

    // 3 alpaca-owned local positions, none present at the provider → 3 orphan_local.
    insertLocalPosition(db, { symbol: 'AAPL', quantity: 10, provider: 'alpaca' })
    insertLocalPosition(db, { symbol: 'NVDA', quantity: 5, provider: 'alpaca' })
    insertLocalPosition(db, { symbol: 'TSLA', quantity: 7, provider: 'alpaca' })

    const provider = fakeProvider('alpaca', []) // provider sees nothing
    await svc.run(provider)
    assert.equal(svc.isBlocked(), true, 'breaker trips with >2 mismatches')
    db.close()
  })

  it('does not block at exactly 2 mismatches (boundary)', async () => {
    const db = openFlowTradeDb(':memory:')
    const svc = new ReconciliationService(db, fakeHub)

    insertLocalPosition(db, { symbol: 'AAPL', quantity: 10, provider: 'alpaca' })
    insertLocalPosition(db, { symbol: 'NVDA', quantity: 5, provider: 'alpaca' })

    const provider = fakeProvider('alpaca', []) // 2 orphan_local mismatches
    await svc.run(provider)
    assert.equal(svc.isBlocked(), false, '2 mismatches is at the threshold, not over it')
    db.close()
  })

  it('auto-clears the breaker once mismatches return to zero', async () => {
    const db = openFlowTradeDb(':memory:')
    const svc = new ReconciliationService(db, fakeHub)

    // Trip the breaker first: 3 local-only alpaca positions.
    insertLocalPosition(db, { symbol: 'AAPL', quantity: 10, provider: 'alpaca' })
    insertLocalPosition(db, { symbol: 'NVDA', quantity: 5, provider: 'alpaca' })
    insertLocalPosition(db, { symbol: 'TSLA', quantity: 7, provider: 'alpaca' })

    await svc.run(fakeProvider('alpaca', []))
    assert.equal(svc.isBlocked(), true)

    // Now the provider reports the exact same positions/sizes → mismatches === 0.
    const reconciled = [
      mkProviderPosition('AAPL', 10),
      mkProviderPosition('NVDA', 5),
      mkProviderPosition('TSLA', 7),
    ]
    await svc.run(fakeProvider('alpaca', reconciled))
    assert.equal(svc.isBlocked(), false, 'breaker auto-clears on a clean reconciliation')
    db.close()
  })

  it('does not count positions owned by a different provider (provider scoping)', async () => {
    const db = openFlowTradeDb(':memory:')
    const svc = new ReconciliationService(db, fakeHub)

    // These belong to 'local', not 'alpaca' — the scoped query must exclude them,
    // so reconciling against alpaca (with an empty provider) yields 0 mismatches.
    insertLocalPosition(db, { symbol: 'AAPL', quantity: 10, provider: 'local' })
    insertLocalPosition(db, { symbol: 'NVDA', quantity: 5, provider: 'local' })
    insertLocalPosition(db, { symbol: 'TSLA', quantity: 7, provider: 'local' })

    await svc.run(fakeProvider('alpaca', []))
    assert.equal(svc.isBlocked(), false, 'foreign-provider rows must not trip the breaker')
    db.close()
  })

  it('counts orphan-provider positions (provider has rows not tracked locally)', async () => {
    const db = openFlowTradeDb(':memory:')
    const svc = new ReconciliationService(db, fakeHub)

    // No local positions at all; provider reports 3 → 3 orphan_provider mismatches.
    const provider = fakeProvider('alpaca', [
      mkProviderPosition('AAPL', 10),
      mkProviderPosition('NVDA', 5),
      mkProviderPosition('TSLA', 7),
    ])
    await svc.run(provider)
    assert.equal(svc.isBlocked(), true, 'orphan-provider positions also trip the breaker')
    db.close()
  })

  it('does not block on provider error (getPositions throws → unavailable)', async () => {
    const db = openFlowTradeDb(':memory:')
    const svc = new ReconciliationService(db, fakeHub)

    insertLocalPosition(db, { symbol: 'AAPL', quantity: 10, provider: 'alpaca' })

    const provider = {
      ...fakeProvider('alpaca', []),
      async getPositions(): Promise<ProviderPosition[]> { throw new Error('network down') },
    } as ExecutionProvider

    await svc.run(provider)
    assert.equal(svc.isBlocked(), false, 'provider unavailability is a warning, not a block')
    db.close()
  })
})
