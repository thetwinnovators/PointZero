// daemon/src/pointzero/preferences.ts — the person's preferences, kept by this
// server so they follow them to every browser and paired device (user,
// 2026-12-07: "save the user's preference"). Registered under /api.
//
//   GET /preferences   { copilotTrust }
//   PUT /preferences   save the known keys; anything else is ignored
//
// Only known keys with known values are stored: a preference is never a place
// for free text.

import type { FastifyInstance } from 'fastify'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

type Guard = (req: any, reply: any) => boolean

const ALLOWED: Record<string, ReadonlySet<string>> = {
  copilotTrust: new Set(['auto', 'strict', 'gates', 'risky']),
}

export function readPreferences(home: string): Record<string, string> {
  const file = join(home, 'preferences.json')
  if (!existsSync(file)) return {}
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    return Object.fromEntries(Object.entries(raw).filter(([k, v]) => typeof v === 'string' && ALLOWED[k]?.has(v))) as Record<string, string>
  } catch { return {} }
}

export function registerPreferenceRoutes(app: FastifyInstance, d: { home: string }, requireAuth: Guard): void {
  const file = join(d.home, 'preferences.json')
  app.get('/preferences', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return readPreferences(d.home)
  })
  app.put('/preferences', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as Record<string, unknown>
    const next = { ...readPreferences(d.home) }
    for (const [k, v] of Object.entries(b)) if (typeof v === 'string' && ALLOWED[k]?.has(v)) next[k] = v
    writeFileSync(file, JSON.stringify(next, null, 2), 'utf8')
    return next
  })
}
