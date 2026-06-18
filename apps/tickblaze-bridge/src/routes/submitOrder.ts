import type { Router, Request, Response } from 'express'
import { getDb, newId } from '../db.js'
import type { BridgeOrder } from '../models/TickblazeBridgeModels.js'

export function submitOrderRoutes(router: Router): void {
  // Submit a canonical Flow Trade order intent
  router.post('/submit-order', (req: Request, res: Response) => {
    const body = req.body as Record<string, any>
    const {
      intentId, symbol, side, quantity, entryPrice,
      stopLoss = 0, takeProfit = 0,
      strategyId = 'unknown', regime = 'unknown',
      sourceMode = 'autopilot', environment = 'sim',
      metadata = {},
    } = body

    if (!intentId || !symbol || !side || !quantity || entryPrice == null) {
      return res.status(400).json({ error: 'intentId, symbol, side, quantity, entryPrice required' })
    }

    const liveEnabled = process.env['LIVE_ENABLED'] === 'true'
    if (environment === 'live' && !liveEnabled) {
      return res.status(403).json({ error: 'Live trading not enabled — set LIVE_ENABLED=true' })
    }

    const db  = getDb()
    const now = new Date().toISOString()

    // Idempotency: return existing ack if intentId already processed
    const existing = db.prepare('SELECT * FROM orders WHERE intent_id = ?').get(intentId) as BridgeOrder | undefined
    if (existing) {
      return res.json(toAck(existing, intentId))
    }

    const orderId  = newId('bro')
    const fillPrice = Number(entryPrice)

    db.prepare(`
      INSERT INTO orders
        (id, intent_id, symbol, side, quantity, filled_qty, entry_price, stop_loss, take_profit,
         fill_price, status, environment, strategy_id, regime, source_mode, created_at, updated_at, metadata)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'filled', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orderId, intentId, symbol.toUpperCase(), side, quantity, quantity,
      fillPrice, stopLoss, takeProfit, fillPrice,
      environment, strategyId, regime, sourceMode, now, now,
      JSON.stringify(metadata),
    )

    const fillId = newId('brf')
    db.prepare(`
      INSERT INTO fills (id, order_id, intent_id, symbol, side, qty, price, filled_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(fillId, orderId, intentId, symbol.toUpperCase(), side, quantity, fillPrice, now)

    logEvent(db, orderId, intentId, 'fully_filled', { fillPrice, qty: quantity })

    return res.status(201).json({
      intentId,
      providerOrderId:     orderId,
      providerEnvironment: environment,
      status:              'filled',
      fillPrice,
      fillQty:             quantity,
      acknowledgedAt:      now,
    })
  })

  // Look up an existing ack by intentId (used for idempotency check)
  router.get('/orders/by-intent/:intentId', (req: Request, res: Response) => {
    const db = getDb()
    const row = db.prepare('SELECT * FROM orders WHERE intent_id = ?').get(req.params['intentId']) as BridgeOrder | undefined
    if (!row) return res.status(404).json({ error: 'Not found' })
    return res.json(toAck(row, row.intent_id))
  })
}

function toAck(row: BridgeOrder, intentId: string) {
  return {
    intentId,
    providerOrderId:     row.id,
    providerEnvironment: row.environment,
    status:              row.status,
    fillPrice:           row.fill_price,
    fillQty:             row.filled_qty,
    acknowledgedAt:      row.updated_at,
  }
}

function logEvent(
  db: ReturnType<typeof getDb>,
  orderId: string,
  intentId: string,
  type: string,
  payload: unknown,
): void {
  db.prepare(`
    INSERT INTO events (id, order_id, intent_id, event_type, payload, occurred_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(newId('evt'), orderId, intentId, type, JSON.stringify(payload), new Date().toISOString())
}
