// /api/backups through the real server: auth on every route, Back up now,
// the list, the check, and a restore only with an explicit confirmation.

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createPointZeroServer } from '../../server.js'

let tmp: string
let app: Awaited<ReturnType<typeof createPointZeroServer>>['app']
let token: string
const H = { host: 'localhost:5180' }
const auth = () => ({ ...H, authorization: `Bearer ${token}` })

beforeAll(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'pz-backup-routes-'))
  ;({ app, token } = await createPointZeroServer({
    port: 5180, home: join(tmp, 'home'), dbPath: join(tmp, 'home', 'pointzero.db'), dist: join(tmp, 'none'),
    ollamaUrl: 'http://127.0.0.1:9', searxngUrl: 'http://127.0.0.1:9', ideaScoutSchedule: false, backupSchedule: false, legacyDbPath: false,
  }))
  await app.ready()
})
afterAll(async () => { await app.close(); rmSync(tmp, { recursive: true, force: true }) })

const sprint = (id: string, title: string) => app.inject({ method: 'PUT', url: `/api/sprints/${id}`, headers: auth(), payload: { id, title, problemStatement: 'p', status: 'partial' } })

describe('/api/backups', () => {
  it('needs the token on every route', async () => {
    for (const [method, url] of [['GET', '/api/backups'], ['POST', '/api/backups'], ['GET', '/api/backups/x/check'], ['POST', '/api/backups/x/restore']] as const) {
      const r = await app.inject({ method, url, headers: H, payload: method === 'POST' ? { confirm: true } : undefined })
      expect(r.statusCode, url).toBe(401)
    }
  })

  it('Back up now, the list, the check, and a confirmed restore', async () => {
    expect((await sprint('vf_r1', 'Before')).statusCode).toBeLessThan(300)
    const empty = (await app.inject({ method: 'GET', url: '/api/backups', headers: auth() })).json()
    expect(empty).toMatchObject({ keep: 7, lastBackupAt: null, backups: [] })
    expect(empty.folder).toBe(join(tmp, 'home', 'backups'))

    const made = await app.inject({ method: 'POST', url: '/api/backups', headers: auth() })
    expect(made.statusCode).toBe(201)
    const b = made.json()
    expect(b).toMatchObject({ kind: 'manual', projects: 1 })

    const list = (await app.inject({ method: 'GET', url: '/api/backups', headers: auth() })).json()
    expect(list.lastBackupAt).toBe(b.createdAt)
    expect(list.backups.map((x: any) => x.id)).toEqual([b.id])

    const check = await app.inject({ method: 'GET', url: `/api/backups/${b.id}/check`, headers: auth() })
    expect(check.json()).toMatchObject({ ok: true, projects: 1 })
    expect((await app.inject({ method: 'GET', url: '/api/backups/nope/check', headers: auth() })).statusCode).toBe(404)

    await sprint('vf_r2', 'After')
    const unconfirmed = await app.inject({ method: 'POST', url: `/api/backups/${b.id}/restore`, headers: auth(), payload: {} })
    expect(unconfirmed.statusCode).toBe(400)
    expect((await app.inject({ method: 'GET', url: '/api/sprints/vf_r2', headers: auth() })).statusCode).toBe(200)

    const restored = await app.inject({ method: 'POST', url: `/api/backups/${b.id}/restore`, headers: auth(), payload: { confirm: true } })
    expect(restored.statusCode).toBe(200)
    expect(restored.json()).toMatchObject({ restoredFrom: { id: b.id }, safetyBackup: { kind: 'before-restore', projects: 2 } })
    // The server answers from the restored data at once.
    expect((await app.inject({ method: 'GET', url: '/api/sprints/vf_r2', headers: auth() })).statusCode).toBe(404)
    expect((await app.inject({ method: 'GET', url: '/api/sprints/vf_r1', headers: auth() })).statusCode).toBe(200)

    const unknown = await app.inject({ method: 'POST', url: '/api/backups/20261204-090000-000-manual/restore', headers: auth(), payload: { confirm: true } })
    expect(unknown.statusCode).toBe(404)
  })
})
