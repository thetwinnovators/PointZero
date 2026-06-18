import type { Router } from 'express'
import { getDb } from '../db.js'

export function healthRoutes(router: Router): void {
  router.get('/health', (_req, res) => {
    let dbOk = false
    try {
      const db = getDb()
      db.prepare('SELECT 1').get()
      dbOk = true
    } catch { /* db not ready */ }

    const liveEnabled = process.env['LIVE_ENABLED'] === 'true'

    res.json({
      healthy:     dbOk,
      environment: liveEnabled ? 'live' : 'sim',
      provider:    'tickblaze-bridge',
      version:     '1.0.0',
      dbOk,
      liveEnabled,
      checkedAt:   new Date().toISOString(),
    })
  })
}
