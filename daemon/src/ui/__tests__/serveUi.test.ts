// daemon/src/ui/__tests__/serveUi.test.ts
//
// Two behaviours matter and they pull against each other: a client-side route
// must fall back to index.html, and an API path must NOT — a 404 that returns
// the app shell turns a missing endpoint into a blank screen with no error.

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Fastify, { type FastifyInstance } from 'fastify'
import { registerUi } from '../serveUi.js'

let app: FastifyInstance
let dist: string

beforeAll(async () => {
  dist = mkdtempSync(join(tmpdir(), 'flowagent-dist-'))
  mkdirSync(join(dist, 'assets'), { recursive: true })
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>FlowAgent</title>')
  writeFileSync(join(dist, 'assets', 'app.js'), 'console.log(1)')
  app = Fastify()
  app.get('/health', async () => ({ ok: true }))
  await registerUi(app, { dist })
  await app.ready()
})

afterAll(async () => { await app.close() })

describe('serving the built app', () => {
  it('serves index.html at the root', async () => {
    const r = await app.inject({ method: 'GET', url: '/' })
    expect(r.statusCode).toBe(200)
    expect(r.body).toContain('FlowAgent')
  })

  it('serves a built asset', async () => {
    const r = await app.inject({ method: 'GET', url: '/assets/app.js' })
    expect(r.statusCode).toBe(200)
  })

  it('falls back to index.html for a client-side route', async () => {
    const r = await app.inject({ method: 'GET', url: '/poschi/reports' })
    expect(r.statusCode).toBe(200)
    expect(r.body).toContain('FlowAgent')
  })

  // The important one. A missing API route that returns the app shell is a
  // silent failure: the caller gets 200 and HTML where it expected JSON.
  it('does not serve the app shell for an unknown API path', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/does-not-exist' })
    expect(r.statusCode).toBe(404)
    expect(r.body).not.toContain('FlowAgent')
  })

  it('leaves existing daemon routes alone', async () => {
    const r = await app.inject({ method: 'GET', url: '/health' })
    expect(r.statusCode).toBe(200)
    expect(JSON.parse(r.body)).toEqual({ ok: true })
  })
})

describe('when the app has not been built', () => {
  it('explains rather than 404ing into a blank window', async () => {
    const empty = Fastify()
    await registerUi(empty, { dist: join(tmpdir(), 'flowagent-nonexistent-dist') })
    await empty.ready()
    const r = await empty.inject({ method: 'GET', url: '/' })
    expect(r.statusCode).toBe(503)
    expect(r.body).toMatch(/npm run build/)
    await empty.close()
  })
})
