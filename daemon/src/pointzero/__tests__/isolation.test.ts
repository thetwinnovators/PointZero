// pointzero-allow-retired-names
//   Isolation tests: they name the previous product's routes and pages in
//   order to prove PointZero does not serve them.

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createPointZeroServer, isAppRoute } from '../server.js'

let tmp: string
let app: Awaited<ReturnType<typeof createPointZeroServer>>['app']
let token: string
const H = { host: 'localhost:5180' }

beforeAll(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'pz-isolation-'))
  const dist = join(tmp, 'dist')
  mkdirSync(dist, { recursive: true })
  writeFileSync(join(dist, 'pointzero.html'), '<!doctype html><title>PointZero</title><div id="root"></div>')
  ;({ app, token } = await createPointZeroServer({ port: 5180, home: join(tmp, 'home'), dbPath: join(tmp, 'pz.db'), dist, legacyDbPath: false, ideaScoutSchedule: false }))
  await app.ready()
})
afterAll(async () => { await app.close(); rmSync(tmp, { recursive: true, force: true }) })

describe('PointZero serves none of the previous product', () => {
  it('registers none of its daemon routes', async () => {
    for (const url of ['/flow-trade/status', '/os/tasks', '/flowtask/tasks', '/venture-intel/problems', '/system/health', '/jobs', '/workflows',
      '/venture-flow/items', '/api/daemon/info', '/api/daemon-proxy/venture-flow/items', '/api/daemon-proxy/flowtask/tasks']) {
      const r = await app.inject({ method: 'GET', url, headers: { ...H, authorization: `Bearer ${token}` } })
      expect(r.statusCode, url).toBe(404)
    }
  })

  it('answers its pages with 404 (the app renders its not-found page)', async () => {
    for (const url of ['/money-flow', '/flow-trade', '/chat', '/memory', '/system', '/documents', '/flowtask', '/venture-flow', '/venture-flow/vf_x']) {
      const r = await app.inject({ method: 'GET', url, headers: H })
      expect(r.statusCode, url).toBe(404)
      expect(r.body).toContain('<div id="root">')
    }
    expect(isAppRoute('/venture-flow')).toBe(false)
  })
})
