// daemon/src/knowledge/__tests__/routes.test.ts
// HTTP-level checks: real Fastify + registerKnowledgeRoutes + bearer auth
// against an in-memory service (app.inject — no sockets, no ~/.flowagent).
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Fastify, { FastifyInstance } from 'fastify'
import { KnowledgeService } from '../knowledgeService.js'
import { registerKnowledgeRoutes } from '../routes.js'

const TOKEN = 't'.repeat(64)
const H = { authorization: `Bearer ${TOKEN}` }

const sampleDoc = {
  id: 'doc_http1', title: 'HTTP check', sourceType: 'pasted', folderId: 'f_http1',
  tags: ['a'], topics: ['t1'], wordCount: 3, excerpt: 'one two three',
  createdAt: '2026-07-18T00:00:00.000Z', updatedAt: '2026-07-18T00:00:00.000Z',
  content: { id: 'doc_http1', plainText: 'one two three', raw: null, normalizedMarkdown: '# hi' },
}

describe('knowledge routes (Fastify inject)', () => {
  let app: FastifyInstance
  let svc: KnowledgeService

  beforeEach(async () => {
    svc = new KnowledgeService(':memory:')
    app = Fastify({ logger: false })
    const requireAuth = (req: any, reply: any): boolean => {
      if (req.headers.authorization !== `Bearer ${TOKEN}`) {
        reply.code(401).send({ error: 'unauthorized' })
        return false
      }
      return true
    }
    registerKnowledgeRoutes(app, svc, requireAuth)
    await app.ready()
  })

  afterEach(async () => {
    await app.close()
    svc.close()
  })

  it('every endpoint requires auth', async () => {
    for (const [method, url] of [
      ['GET', '/knowledge/documents'], ['POST', '/knowledge/documents'],
      ['GET', '/knowledge/documents/x'], ['PUT', '/knowledge/documents/x'], ['DELETE', '/knowledge/documents/x'],
      ['GET', '/knowledge/folders'], ['POST', '/knowledge/folders'],
      ['PUT', '/knowledge/folders/x'], ['DELETE', '/knowledge/folders/x'],
      ['POST', '/knowledge/migrate'], ['GET', '/knowledge/status'],
    ] as const) {
      const r = await app.inject({ method, url, ...(method === 'GET' || method === 'DELETE' ? {} : { payload: {} }) })
      expect(r.statusCode, `${method} ${url}`).toBe(401)
    }
  })

  it('migrate → status → light list → full get round-trip', async () => {
    const mig = await app.inject({
      method: 'POST', url: '/knowledge/migrate', headers: H,
      payload: {
        documents: [sampleDoc],
        folders: [{ id: 'f_http1', name: 'HTTP folder', createdAt: '2026-07-01T00:00:00Z' }],
      },
    })
    expect(mig.statusCode).toBe(200)
    expect(mig.json().migrated).toEqual({ documents: 1, folders: 1 })

    const status = await app.inject({ method: 'GET', url: '/knowledge/status', headers: H })
    expect(status.json().documents).toBe(1)
    expect(status.json().folders).toBe(1)
    expect(status.json().migratedAt).toBeTruthy()
    const stamp = status.json().migratedAt

    // Idempotent re-migrate: same counts, migrated_at unchanged.
    await app.inject({ method: 'POST', url: '/knowledge/migrate', headers: H, payload: { documents: [sampleDoc], folders: [] } })
    const status2 = await app.inject({ method: 'GET', url: '/knowledge/status', headers: H })
    expect(status2.json().documents).toBe(1)
    expect(status2.json().migratedAt).toBe(stamp)

    const light = await app.inject({ method: 'GET', url: '/knowledge/documents?light=1', headers: H })
    const lightDoc = light.json().documents[0]
    expect(lightDoc.content).toBeUndefined()
    expect(lightDoc.wordCount).toBe(3)
    expect(lightDoc.topics).toEqual(['t1'])

    const full = await app.inject({ method: 'GET', url: '/knowledge/documents/doc_http1', headers: H })
    expect(full.json().content.normalizedMarkdown).toBe('# hi')
  })

  it('empty migrate does NOT stamp migratedAt', async () => {
    const r = await app.inject({ method: 'POST', url: '/knowledge/migrate', headers: H, payload: { documents: [], folders: [] } })
    expect(r.json().migrated).toEqual({ documents: 0, folders: 0 })
    const status = await app.inject({ method: 'GET', url: '/knowledge/status', headers: H })
    expect(status.json().migratedAt).toBeNull()
  })

  it('migrate validates arrays', async () => {
    const r = await app.inject({ method: 'POST', url: '/knowledge/migrate', headers: H, payload: { documents: 'nope' } })
    expect(r.statusCode).toBe(400)
  })

  it('meta-only PUT preserves the content body; path id wins over body id', async () => {
    await app.inject({ method: 'POST', url: '/knowledge/documents', headers: H, payload: sampleDoc })
    const metaOnly: any = { ...sampleDoc, id: 'ignored_body_id', title: 'Renamed via PUT' }
    delete metaOnly.content
    const put = await app.inject({ method: 'PUT', url: '/knowledge/documents/doc_http1', headers: H, payload: metaOnly })
    expect(put.json().id).toBe('doc_http1')
    expect(put.json().title).toBe('Renamed via PUT')
    expect(put.json().content?.plainText).toBe('one two three')
  })

  it('POST without id → 400', async () => {
    const r = await app.inject({ method: 'POST', url: '/knowledge/documents', headers: H, payload: { title: 'no id' } })
    expect(r.statusCode).toBe(400)
  })

  it('deleting a folder unlinks its documents', async () => {
    await app.inject({ method: 'POST', url: '/knowledge/folders', headers: H, payload: { id: 'f_http1', name: 'F' } })
    await app.inject({ method: 'POST', url: '/knowledge/documents', headers: H, payload: sampleDoc })
    const del = await app.inject({ method: 'DELETE', url: '/knowledge/folders/f_http1', headers: H })
    expect(del.statusCode).toBe(204)
    const doc = await app.inject({ method: 'GET', url: '/knowledge/documents/doc_http1', headers: H })
    expect(doc.json().folderId).toBeNull()
  })

  it('DELETE/GET on missing ids → 404', async () => {
    expect((await app.inject({ method: 'GET', url: '/knowledge/documents/none', headers: H })).statusCode).toBe(404)
    expect((await app.inject({ method: 'DELETE', url: '/knowledge/documents/none', headers: H })).statusCode).toBe(404)
    expect((await app.inject({ method: 'DELETE', url: '/knowledge/folders/none', headers: H })).statusCode).toBe(404)
  })
})
