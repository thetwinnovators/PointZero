import type { Router, Request, Response } from 'express'
import { getDb } from '../db.js'
import type { BridgeFill } from '../models/TickblazeBridgeModels.js'

export function fillRoutes(router: Router): void {
  router.get('/fills', (req: Request, res: Response) => {
    const db    = getDb()
    const since = req.query['since'] as string | undefined

    const rows = since
      ? db.prepare('SELECT * FROM fills WHERE filled_at >= ? ORDER BY filled_at ASC').all(since) as BridgeFill[]
      : db.prepare('SELECT * FROM fills ORDER BY filled_at ASC LIMIT 500').all() as BridgeFill[]

    return res.json(rows.map((r) => ({
      fillId:          r.id,
      intentId:        r.intent_id,
      providerOrderId: r.order_id,
      symbol:          r.symbol,
      side:            r.side,
      qty:             r.qty,
      price:           r.price,
      realizedPnl:     r.realized_pnl ?? undefined,
      filledAt:        r.filled_at,
    })))
  })
}
