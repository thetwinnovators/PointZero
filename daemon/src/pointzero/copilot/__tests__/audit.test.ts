// The Copilot audit log: append-only, per sprint, validated.
import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
})
