// The PointZero server: only venture routes, the scout route included, auth
// on every data route, loopback-only, and a 404 status for any page that is
// not a PointZero route.

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createPointZeroServer, isAppRoute } from '../server.js'

let tmp: string
let app: Awaited<ReturnType<typeof createPointZeroServer>>['app']
let token: string
const H = { host: 'localhost:5180' }
const auth = () => ({ ...H, authorization: `Bearer ${token}` })

beforeAll(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'pz-server-'))
  const dist = join(tmp, 'dist')
  mkdirSync(join(dist, 'assets'), { recursive: true })
  writeFileSync(join(dist, 'pointzero.html'), '<!doctype html><title>PointZero</title><div id="root"></div>')
  writeFileSync(join(dist, 'assets', 'app.js'), 'console.log(1)')
  ;({ app, token } = await createPointZeroServer({
    port: 5180, home: join(tmp, 'home'), dbPath: join(tmp, 'pz.db'), dist,
    ollamaUrl: 'http://127.0.0.1:9', searxngUrl: 'http://127.0.0.1:9', ideaScoutSchedule: false,
  }))
  await app.ready()
})

afterAll(async () => {
  await app.close()
  rmSync(tmp, { recursive: true, force: true })
})

describe('PointZero server', () => {
  it('hands the client its token', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/daemon/info', headers: H })
    expect(r.statusCode).toBe(200)
    expect(r.json()).toMatchObject({ port: 5180, token, app: 'pointzero' })
  })

  it('refuses any Host that is not loopback (DNS rebinding)', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/daemon/info', headers: { host: 'evil.example:5180' } })
    expect(r.statusCode).toBe(421)
  })

  it('requires the token on venture routes', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/daemon-proxy/venture-flow/items', headers: H })
    expect(r.statusCode).toBe(401)
  })

  it('round-trips an item, buildKit included', async () => {
    const item = { id: 'vf_t1', title: 'T', problemStatement: 'P', status: 'draft', buildKit: { generatedAt: 'x', documents: ['d'], tasksCreated: 0, artifacts: { onePager: { markdown: '# hi' } } } }
    const put = await app.inject({ method: 'PUT', url: '/api/daemon-proxy/venture-flow/items/vf_t1', headers: auth(), payload: item })
    expect(put.statusCode).toBe(200)
    const got = await app.inject({ method: 'GET', url: '/api/daemon-proxy/venture-flow/items/vf_t1', headers: auth() })
    expect(got.json().buildKit).toEqual(item.buildKit)
  })

  it('serves the scout route from the venture routes module', async () => {
    // Ollama is pointed at a closed port, so the run fails, but the route
    // exists, is authenticated and reaches IdeaScout.
    const unauth = await app.inject({ method: 'POST', url: '/api/daemon-proxy/venture-flow/scout', headers: H, payload: {} })
    expect(unauth.statusCode).toBe(401)
    const r = await app.inject({ method: 'POST', url: '/api/daemon-proxy/venture-flow/scout', headers: auth(), payload: {} })
    expect(r.statusCode).toBe(200)
    expect(['saved', 'no-candidates', 'insufficient-evidence', 'llm-failed']).toContain(r.json().state)
  })

  it('does not register FlowAgent daemon routes', async () => {
    for (const url of ['/flow-trade/status', '/os/tasks', '/flowtask/tasks', '/venture-intel/problems', '/system/health', '/jobs', '/workflows', '/api/daemon-proxy/flowtask/tasks', '/api/daemon-proxy/venture-intel/problems']) {
      const r = await app.inject({ method: 'GET', url, headers: auth() })
      expect(r.statusCode, url).toBe(404)
    }
  })

  it('serves the app with 200 on PointZero routes', async () => {
    for (const url of ['/', '/venture-flow', '/venture-flow/vf_x', '/venture-flow/vf_x/print/prd']) {
      const r = await app.inject({ method: 'GET', url, headers: H })
      expect(r.statusCode, url).toBe(200)
      expect(r.body).toContain('<title>PointZero</title>')
    }
  })

  it('answers hidden FlowAgent pages with 404 (the app renders its not-found page)', async () => {
    for (const url of ['/money-flow', '/flow-trade', '/chat', '/memory', '/system', '/documents', '/flowtask']) {
      const r = await app.inject({ method: 'GET', url, headers: H })
      expect(r.statusCode, url).toBe(404)
      expect(r.body).toContain('<div id="root">')
    }
  })

  it('serves built assets', async () => {
    const r = await app.inject({ method: 'GET', url: '/assets/app.js', headers: H })
    expect(r.statusCode).toBe(200)
  })

  it('reports an unreachable Ollama as 502 with a reason, not a hang', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/ollama/api/tags', headers: H })
    expect(r.statusCode).toBe(502)
    expect(r.json().error).toMatch(/unreachable/)
  })
})

describe('proxy target is pinned', () => {
  it('rejects paths that would resolve to another host', async () => {
    for (const url of ['/api/ollama//evil.example/x', '/api/ollama/\\\\evil.example/x', '/api/searxng//evil.example/search', '/api/ollama/http://evil.example/x']) {
      const r = await app.inject({ method: 'GET', url, headers: H })
      expect(r.statusCode, url).toBe(400)
    }
  })

  it('rejects cross-origin callers', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/ollama/api/chat', headers: { ...H, origin: 'https://evil.example' }, payload: {} })
    expect(r.statusCode).toBe(403)
  })

  it('still forwards same-origin and origin-less requests (502 here: nothing listens upstream)', async () => {
    for (const headers of [H, { ...H, origin: 'http://localhost:5180' }]) {
      const r = await app.inject({ method: 'GET', url: '/api/ollama/api/tags', headers })
      expect(r.statusCode).toBe(502)
    }
  })
})

describe('isAppRoute', () => {
  it('matches only the PointZero routes', () => {
    expect(isAppRoute('/venture-flow/abc/print/sprint')).toBe(true)
    expect(isAppRoute('/venture-flow/abc/print/other')).toBe(false)
    expect(isAppRoute('/venture-scope')).toBe(false)
  })
})
