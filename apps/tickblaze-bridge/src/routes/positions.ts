import type { Router, Request, Response } from 'express'
import { getDb } from '../db.js'

export function positionRoutes(router: Router): void {
  router.get('/positions', (_req: Request, res: Response) => {
    const db   = getDb()
    const rows = db.prepare(
      "SELECT * FROM orders WHERE status IN ('open','partially_filled') ORDER BY created_at DESC",
    ).all() as any[]

    const positions = rows.map((r) => ({
      providerPositionId: r.id,
      symbol:             r.symbol,
      side:               r.side === 'buy' ? 'long' : 'short',
      size:               r.quantity - (r.quantity - r.filled_qty),
      avgEntry:           r.fill_price ?? r.entry_price,
      lastReconciledAt:   new Date().toISOString(),
    }))

    return res.json(positions)
  })
}
