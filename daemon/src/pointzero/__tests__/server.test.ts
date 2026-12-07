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
    ollamaUrl: 'http://127.0.0.1:9', searxngUrl: 'http://127.0.0.1:9', ideaScoutSchedule: false, legacyDbPath: false,
  }))
  await app.ready()
})

afterAll(async () => {
  await app.close()
  rmSync(tmp, { recursive: true, force: true })
})

describe('PointZero server', () => {
  it('hands the client its token', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/info', headers: H })
    expect(r.statusCode).toBe(200)
    expect(r.json()).toMatchObject({ port: 5180, token, app: 'pointzero' })
  })

  it('refuses any Host that is not loopback (DNS rebinding)', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/info', headers: { host: 'evil.example:5180' } })
    expect(r.statusCode).toBe(421)
  })

  it('requires the token on venture routes', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/sprints', headers: H })
    expect(r.statusCode).toBe(401)
  })

  it('round-trips an item, buildKit included', async () => {
    const item = { id: 'vf_t1', title: 'T', problemStatement: 'P', status: 'draft', buildKit: { generatedAt: 'x', documents: ['d'], tasksCreated: 0, artifacts: { onePager: { markdown: '# hi' } } } }
    const put = await app.inject({ method: 'PUT', url: '/api/sprints/vf_t1', headers: auth(), payload: item })
    expect(put.statusCode).toBe(200)
    const got = await app.inject({ method: 'GET', url: '/api/sprints/vf_t1', headers: auth() })
    expect(got.json().buildKit).toEqual(item.buildKit)
  })

  it('serves the scout route from the venture routes module', async () => {
    // Ollama is pointed at a closed port, so the run fails, but the route
    // exists, is authenticated and reaches IdeaScout.
    const unauth = await app.inject({ method: 'POST', url: '/api/sprints/scout', headers: H, payload: {} })
    expect(unauth.statusCode).toBe(401)
    const r = await app.inject({ method: 'POST', url: '/api/sprints/scout', headers: auth(), payload: {} })
    expect(r.statusCode).toBe(200)
    expect(['saved', 'no-candidates', 'insufficient-evidence', 'llm-failed']).toContain(r.json().state)
  })

  it('serves the app with 200 on PointZero routes', async () => {
    for (const url of ['/', '/ideas', '/settings', '/help', '/review', '/compare', '/sprints/vf_x', '/sprints/vf_x/print/prd']) {
      const r = await app.inject({ method: 'GET', url, headers: H })
      expect(r.statusCode, url).toBe(200)
      expect(r.body).toContain('<title>PointZero</title>')
    }
  })

  it('serves built assets', async () => {
    const r = await app.inject({ method: 'GET', url: '/assets/app.js', headers: H })
    expect(r.statusCode).toBe(200)
  })

  it('serves assets from a rebuild made while it is running', async () => {
    writeFileSync(join(tmp, 'dist', 'assets', 'rebuilt-abc123.js'), 'console.log(2)')
    const r = await app.inject({ method: 'GET', url: '/assets/rebuilt-abc123.js', headers: H })
    expect(r.statusCode).toBe(200)
    const missing = await app.inject({ method: 'GET', url: '/assets/never-built.js', headers: H })
    expect(missing.statusCode).toBe(404)
  })

  it('reports an unreachable Ollama as 502 with a reason, not a hang', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/ollama/api/tags', headers: H })
    expect(r.statusCode).toBe(502)
    expect(r.json().error).toMatch(/unreachable/)
  })
})

describe('proxy target is pinned', () => {
  it('rejects paths that would resolve to another host', async () => {
    for (const url of ['/api/ollama//evil.example/x', '/api/ollama/\\\\evil.example/x', '/api/ollama/http://evil.example/x']) {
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

describe('web research routes', () => {
  it('the browser has no SearXNG passthrough any more (RS-2)', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/searxng/search?q=x&format=json', headers: H })
    expect(r.statusCode).toBe(404)
  })

  it('require the token', async () => {
    for (const [method, url] of [['GET', '/api/research/settings'], ['POST', '/api/research/test'], ['POST', '/api/research/search'], ['POST', '/api/sprints/vf_t1/research']] as const) {
      const r = await app.inject({ method, url, headers: H, payload: {} })
      expect(r.statusCode, url).toBe(401)
    }
  })

  it('preferences are kept by the server, need the token, and store only known values (user, 2026-12-07)', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/preferences', headers: H })).statusCode).toBe(401)
    const put = await app.inject({ method: 'PUT', url: '/api/preferences', headers: auth(), payload: { copilotTrust: 'risky', other: 'x' } })
    expect(put.json()).toEqual({ copilotTrust: 'risky' })
    await app.inject({ method: 'PUT', url: '/api/preferences', headers: auth(), payload: { copilotTrust: 'anything' } })
    expect((await app.inject({ method: 'GET', url: '/api/preferences', headers: auth() })).json()).toEqual({ copilotTrust: 'risky' })
  })

  it('settings validate the URL', async () => {
    const bad = await app.inject({ method: 'PUT', url: '/api/research/settings', headers: auth(), payload: { searxngUrl: 'file:///etc/passwd' } })
    expect(bad.statusCode).toBe(400)
    const good = await app.inject({ method: 'GET', url: '/api/research/settings', headers: auth() })
    expect(good.json()).toMatchObject({ freshMonths: 24, agingMonths: 60 })
  })

  it('a run is refused on a sprint that has not opted in', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/sprints/vf_t1/research', headers: auth(), payload: { pillars: ['Viability'] } })
    expect(r.statusCode).toBe(409)
    expect(r.json().error).toMatch(/Web research is off/)
  })

  it('an unreachable service is reported by Test connection, not thrown', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/research/test', headers: auth() })
    expect(r.statusCode).toBe(200)
    expect(r.json().health).toMatchObject({ ok: false, reachable: false })
  })
})

describe('the one model setting (F-2)', () => {
  it('requires the token', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/model', headers: H })).statusCode).toBe(401)
    expect((await app.inject({ method: 'PUT', url: '/api/model', headers: H, payload: { model: 'x:1b' } })).statusCode).toBe(401)
  })

  it('keeps the model chosen in Settings, refuses a bad name, and clears back to the default', async () => {
    const before = (await app.inject({ method: 'GET', url: '/api/model', headers: auth() })).json()
    expect(before.saved).toBeNull()
    expect(before.model).toBe(before.fallback)
    const put = await app.inject({ method: 'PUT', url: '/api/model', headers: auth(), payload: { model: 'qwen3:8b' } })
    expect(put.json()).toMatchObject({ model: 'qwen3:8b', saved: 'qwen3:8b' })
    const bad = await app.inject({ method: 'PUT', url: '/api/model', headers: auth(), payload: { model: 'two words' } })
    expect(bad.statusCode).toBe(400)
    const cleared = await app.inject({ method: 'PUT', url: '/api/model', headers: auth(), payload: { model: '' } })
    expect(cleared.json()).toMatchObject({ saved: null, model: before.fallback })
  })
})

describe('isAppRoute', () => {
  it('matches only the PointZero routes', () => {
    expect(isAppRoute('/sprints/abc/print/sprint')).toBe(true)
    expect(isAppRoute('/sprints/abc/print/other')).toBe(false)
  })
})
