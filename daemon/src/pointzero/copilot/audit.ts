// daemon/src/pointzero/copilot/audit.ts — the Copilot audit log (PRD §9.7,
// Copilot update DF-12).
//
// One row per Copilot action event: what was proposed, applied, discarded,
// undone or refused, on which sprint, with its arguments (trimmed). Local
// only, in the PointZero database. Append-only: nothing here updates or
// deletes a row.
//
//   POST /api/copilot/audit   { sprintId?, action, outcome, args?, detail? }
//   GET  /api/copilot/audit?sprintId=…&limit=…

import type Database from '../sqlite.js'
import type { FastifyInstance } from 'fastify'

// Actions (5a), Do it for me (5c), attachments and review (5d). An outcome
// not listed is refused, so a typo cannot pass as a new kind of event.
export const OUTCOMES = new Set([
  'proposed', 'applied', 'discarded', 'undone', 'refused', 'failed',
  'requested', 'answered', 'cancelled', 'approved', 'approved-all', 'skipped', 'done', 'paused', 'stop', 'resumed',
  'completed', 'stopped', 'waiting', 'missing-anchor', 'queued', 'provisional',
  'uploaded', 'permission', 'deleted', 'read', 'allowed-once', 'declined',
  'edited', 'replaced', 'rejected', 'flagged', 'stale', 'signed-off', 'reopened',
  'helpful', 'not-helpful', 'mismatch',
  // Do it for me: the clarify answers cleared, a replay of the steps started (2026-12-04).
  'clear', 'started',
  // Create project & continue: .0 stops after showing the outcomes, until you resume it (2026-12-18).
  'checkpoint',
  // Project audit: a comment you add (action 'comment', the text in detail; user, 2026-12-04).
  'commented',
])

export class CopilotAudit {
  constructor(private readonly db: Database.Database) {
    db.prepare(`CREATE TABLE IF NOT EXISTS copilot_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL,
      sprint_id TEXT,
      action TEXT NOT NULL,
      outcome TEXT NOT NULL,
      args_json TEXT,
      detail TEXT
    )`).run()
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_copilot_audit_sprint ON copilot_audit(sprint_id, id DESC)`).run()
  }

  record(e: { sprintId?: string | null; action: string; outcome: string; args?: unknown; detail?: string | null; at?: string }): number {
    const args = e.args === undefined ? null : JSON.stringify(e.args).slice(0, 4000)
    const r = this.db.prepare(`INSERT INTO copilot_audit (at, sprint_id, action, outcome, args_json, detail) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(e.at ?? new Date().toISOString(), e.sprintId ?? null, e.action.slice(0, 80), e.outcome, args, e.detail ? String(e.detail).slice(0, 1000) : null)
    return Number(r.lastInsertRowid)
  }

  list(o: { sprintId?: string; limit?: number } = {}): Array<Record<string, unknown>> {
    const limit = Math.max(1, Math.min(500, o.limit ?? 100))
    const rows = o.sprintId
      ? this.db.prepare(`SELECT * FROM copilot_audit WHERE sprint_id = ? ORDER BY id DESC LIMIT ?`).all(o.sprintId, limit)
      : this.db.prepare(`SELECT * FROM copilot_audit ORDER BY id DESC LIMIT ?`).all(limit)
    return (rows as Array<Record<string, any>>).map((r) => ({
      id: r['id'], at: r['at'], sprintId: r['sprint_id'], action: r['action'], outcome: r['outcome'],
      args: r['args_json'] ? safeParse(r['args_json']) : null, detail: r['detail'],
    }))
  }
}

function safeParse(s: string): unknown { try { return JSON.parse(s) } catch { return s } }

export function registerCopilotRoutes(app: FastifyInstance, audit: CopilotAudit, requireAuth: (req: any, reply: any) => boolean): void {
  app.post('/copilot/audit', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as Record<string, any>
    const action = String(b['action'] ?? '').trim()
    const outcome = String(b['outcome'] ?? '')
    if (!/^[\w.-]{1,80}$/.test(action)) return reply.code(400).send({ error: 'action required' })
    if (!OUTCOMES.has(outcome)) return reply.code(400).send({ error: `outcome must be one of ${[...OUTCOMES].join(', ')}` })
    const sprintId = typeof b['sprintId'] === 'string' ? b['sprintId'].slice(0, 80) : null
    return reply.code(201).send({ id: audit.record({ sprintId, action, outcome, args: b['args'], detail: typeof b['detail'] === 'string' ? b['detail'] : null }) })
  })

  app.get('/copilot/audit', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = (req.query ?? {}) as Record<string, string>
    return { entries: audit.list({ sprintId: q['sprintId'] || undefined, limit: Number(q['limit']) || undefined }) }
  })
}
