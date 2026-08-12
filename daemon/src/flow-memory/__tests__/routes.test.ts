// End-to-end over the real HTTP surface, so the acceptance criteria are
// checked the way the UI will actually meet them — not just at the service.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Fastify, { type FastifyInstance } from 'fastify'
import { MemoryService } from '../memoryService.js'
import { registerFlowMemoryRoutes } from '../routes.js'

const TOKEN = 'z'.repeat(64)
let app: FastifyInstance
let svc: MemoryService
let dir: string

const auth = { authorization: `Bearer ${TOKEN}` }
const call = (method: any, url: string, payload?: unknown) =>
  app.inject({ method, url, headers: auth, payload: payload as any })

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'flowmem-rt-'))
  svc = new MemoryService(join(dir, 'test.db'))
  app = Fastify()
  registerFlowMemoryRoutes(app, svc, (req: any, reply: any) => {
    if (req.headers.authorization !== `Bearer ${TOKEN}`) { reply.code(401).send({ error: 'unauthorised' }); return false }
    return true
  })
  await app.ready()
})
afterEach(async () => {
  await app.close()
  svc.close()
  rmSync(dir, { recursive: true, force: true })
})

const insight = {
  title: 'ORB favours high relative volume',
  content: 'Opening range breakouts perform better during high relative volume sessions.',
  category: 'pattern_performance',
  rationale: 'Explains why some ORB signals resolve well and others do not.',
  validation: { sampleSize: 42, winRate: 0.55, profitFactor: 1.6 },
}

describe('auth', () => {
  it('rejects an unauthenticated read', async () => {
    const r = await app.inject({ method: 'GET', url: '/flow-memory/memories' })
    expect(r.statusCode).toBe(401)
  })
})

describe('permission gate over HTTP', () => {
  it('files a suggestion instead of saving', async () => {
    const r = await call('POST', '/flow-memory/suggest', insight)
    expect(r.statusCode).toBe(200)
    expect(r.json().outcome).toBe('pending')

    const usable = await call('GET', '/flow-memory/usable')
    expect(usable.json().memories).toHaveLength(0)
  })

  it('previews the decision without recording anything', async () => {
    const p = await call('POST', '/flow-memory/preview', insight)
    expect(p.json().wouldAutosave).toBe(false)
    expect(p.json().confidence.level).toBe('validated')
    expect((await call('GET', '/flow-memory/suggestions')).json().suggestions).toHaveLength(0)
  })

  it('saves on approve and exposes it as usable', async () => {
    const id = (await call('POST', '/flow-memory/suggest', insight)).json().suggestion.id
    const a = await call('POST', `/flow-memory/suggestions/${id}/approve`, {})
    expect(a.statusCode).toBe(200)
    expect((await call('GET', '/flow-memory/usable')).json().memories).toHaveLength(1)
  })

  it('rejects without saving', async () => {
    const id = (await call('POST', '/flow-memory/suggest', insight)).json().suggestion.id
    await call('POST', `/flow-memory/suggestions/${id}/reject`, { reason: 'not useful' })
    expect((await call('GET', '/flow-memory/memories')).json().memories).toHaveLength(0)
  })

  it('refuses a durable rule built on too few samples', async () => {
    const r = await call('POST', '/flow-memory/suggest', { ...insight, validation: { sampleSize: 2 } })
    expect(r.statusCode).toBe(400)
    expect(r.json().error).toMatch(/too few/i)
  })
})

describe('autosave isolation over HTTP', () => {
  it('autosaves the enabled category and still asks for the others', async () => {
    await call('PATCH', '/flow-memory/settings', { mode: 'autosave_approved' })
    await call('POST', '/flow-memory/settings/autosave', { category: 'pattern_performance', enabled: true })

    expect((await call('POST', '/flow-memory/suggest', insight)).json().outcome).toBe('autosaved')
    expect((await call('POST', '/flow-memory/suggest', {
      title: 'No sizing up after a loss', content: 'Do not increase position size after a losing trade.',
      category: 'risk_rule', validation: { sampleSize: 30 },
    })).json().outcome).toBe('pending')
  })

  it('undoes an autosave through the API', async () => {
    await call('PATCH', '/flow-memory/settings', { mode: 'autosave_approved' })
    await call('POST', '/flow-memory/settings/autosave', { category: 'pattern_performance', enabled: true })
    const saved = (await call('POST', '/flow-memory/suggest', insight)).json()
    const u = await call('POST', `/flow-memory/memories/${saved.memory.id}/undo`, {})
    expect(u.json().undone).toBe(true)
    expect((await call('GET', '/flow-memory/usable')).json().memories).toHaveLength(0)
  })

  it('refuses autosave on an interpretive category', async () => {
    const r = await call('POST', '/flow-memory/settings/autosave', { category: 'market_context', enabled: true })
    expect(r.statusCode).toBe(400)
  })
})

describe('topics and trends over HTTP', () => {
  it('asks before adding a detected topic, and adds it on approval', async () => {
    for (const kind of ['search', 'question', 'symbol']) {
      await call('POST', '/flow-memory/signals', { subject: 'options flow', kind })
    }
    const trends = (await call('GET', '/flow-memory/trends')).json().trends
    expect(trends[0].subject).toBe('options flow')
    // Detection alone must not create anything.
    expect((await call('GET', '/flow-memory/topics')).json().topics).toHaveLength(0)

    await call('POST', '/flow-memory/topics', {
      name: 'options flow', category: 'strategy', source: 'trend_detected', permissionStatus: 'user_approved',
    })
    expect((await call('GET', '/flow-memory/topics')).json().topics).toHaveLength(1)
  })

  it('stops suggesting a declined subject', async () => {
    for (const kind of ['search', 'question', 'symbol']) {
      await call('POST', '/flow-memory/signals', { subject: 'options flow', kind })
    }
    await call('POST', '/flow-memory/trends/decline', { subject: 'options flow' })
    expect((await call('GET', '/flow-memory/trends')).json().trends).toHaveLength(0)
  })
})

describe('lifecycle and audit over HTTP', () => {
  const save = async () => (await call('POST', '/flow-memory/memories', insight)).json().memory

  it('removes deleted memory from the usable set', async () => {
    const m = await save()
    await call('POST', `/flow-memory/memories/${m.id}/delete`, {})
    expect((await call('GET', '/flow-memory/usable')).json().memories).toHaveLength(0)
  })

  it('pauses and restores', async () => {
    const m = await save()
    await call('POST', `/flow-memory/memories/${m.id}/pause`, {})
    expect((await call('GET', '/flow-memory/usable')).json().memories).toHaveLength(0)
    await call('POST', `/flow-memory/memories/${m.id}/restore`, {})
    expect((await call('GET', '/flow-memory/usable')).json().memories).toHaveLength(1)
  })

  it('records every action in the audit log', async () => {
    const m = await save()
    await call('POST', `/flow-memory/memories/${m.id}/pause`, {})
    await call('POST', `/flow-memory/memories/${m.id}/archive`, {})
    const actions = (await call('GET', '/flow-memory/audit')).json().events.map((e: any) => e.action)
    expect(actions).toEqual(expect.arrayContaining(['saved', 'paused', 'archived']))
  })

  it('exports every store and purges one domain only', async () => {
    await save()
    await call('POST', '/flow-memory/memories', {
      title: 'Prefer filings', content: 'Prioritise SEC filings.', category: 'source_preference',
    })
    expect((await call('GET', '/flow-memory/export')).json().memories).toHaveLength(2)
    await call('POST', '/flow-memory/purge', { domain: 'flow_trade' })
    expect((await call('GET', '/flow-memory/usable?domain=flow_trade')).json().memories).toHaveLength(0)
    expect((await call('GET', '/flow-memory/usable?domain=research')).json().memories).toHaveLength(1)
  })

  it('rejects a purge for an unknown domain', async () => {
    expect((await call('POST', '/flow-memory/purge', { domain: 'everything' })).statusCode).toBe(400)
  })
})
