// The Copilot audit log: append-only, per sprint, validated.
import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import Fastify from 'fastify'
import { SprintService } from '../../sprints/service.js'
import { CopilotAudit, registerCopilotRoutes } from '../audit.js'

let tmp: string
afterEach(() => rmSync(tmp, { recursive: true, force: true }))

describe('copilot audit', () => {
  it('records and lists per sprint, newest first, trimming arguments', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'pz-audit-'))
    const svc = new SprintService(join(tmp, 'pz.db'))
    const audit = new CopilotAudit(svc.db)
    audit.record({ sprintId: 's1', action: 'updateField', outcome: 'proposed', args: { field: 'title', value: 'x'.repeat(9000) } })
    audit.record({ sprintId: 's1', action: 'updateField', outcome: 'applied' })
    audit.record({ sprintId: 's2', action: 'setVerdict', outcome: 'refused', detail: 'The verdict is computed by PointZero.' })
    const s1 = audit.list({ sprintId: 's1' })
    expect(s1.map((e) => e['outcome'])).toEqual(['applied', 'proposed'])
    expect(JSON.stringify(s1[1]!['args']).length).toBeLessThan(4100)
    expect(audit.list().length).toBe(3)

    const app = Fastify()
    registerCopilotRoutes(app, audit, () => true)
    const bad = await app.inject({ method: 'POST', url: '/copilot/audit', payload: { action: 'x', outcome: 'exploded' } })
    expect(bad.statusCode).toBe(400)
    const ok = await app.inject({ method: 'POST', url: '/copilot/audit', payload: { sprintId: 's2', action: 'navigate', outcome: 'applied' } })
    expect(ok.statusCode).toBe(201)
    const got = (await app.inject({ method: 'GET', url: '/copilot/audit?sprintId=s2' })).json()
    expect(got.entries.map((e: any) => e.action)).toEqual(['navigate', 'setVerdict'])
    await app.close(); svc.close()
  })

  // 5c's Do it for me entries were refused here (only six outcomes were
  // allowed) and lost silently, because the app logs best-effort. Every
  // outcome the app sends has to be accepted.
  it('accepts every outcome the app sends', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'pz-audit-'))
    const svc = new SprintService(join(tmp, 'pz.db'))
    const app = Fastify()
    registerCopilotRoutes(app, new CopilotAudit(svc.db), () => true)
    const appRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..', 'src', 'pointzero')
    const files = (readdirSync(appRoot, { recursive: true }) as string[]).filter((f) => /\.(js|jsx)$/.test(f) && !f.includes('__tests__'))
    const literal = new Set<string>()
    for (const f of files) {
      const src = readFileSync(join(appRoot, f), 'utf8')
      for (const m of src.matchAll(/outcome: '([a-z-]+)'/g)) literal.add(m[1]!)
      // Positional calls, audit('clarify', 'clear'): these two were missed and lost (2026-12-04).
      for (const m of src.matchAll(/\baudit\(\s*'[\w.-]+',\s*'([a-z-]+)'/g)) literal.add(m[1]!)
    }
    expect(literal).toContain('clear')
    expect(literal).toContain('started')
    // Outcomes passed positionally (Do it for me, review, attachments) and session end states.
    const positional = ['requested', 'answered', 'cancelled', 'approved', 'skipped', 'done', 'paused', 'stop', 'resumed', 'queued', 'provisional',
      'completed', 'waiting', 'stopped', 'failed', 'undone', 'edited', 'replaced', 'rejected', 'flagged', 'signed-off', 'missing-anchor']
    expect(literal.size).toBeGreaterThan(5)
    for (const outcome of [...literal, ...positional]) {
      const r = await app.inject({ method: 'POST', url: '/copilot/audit', payload: { action: 'doit.step', outcome } })
      expect(r.statusCode, outcome).toBe(201)
    }
    await app.close(); svc.close()
  })
})
