// Opt-in Tailscale access (tailnet.ts): off by default; when on, only this
// computer and Tailscale peers are answered, and another device gets the
// token only with the pairing code.

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createPointZeroServer } from '../server.js'
import { isTailnetAddress, isLoopbackAddress, tailnetHostFrom, loadOrCreatePairingCode, PairingGuard } from '../tailnet.js'

const TS = '100.105.223.61'

describe('addresses', () => {
  it('Tailscale is 100.64.0.0/10, also IPv4-mapped; nothing else', () => {
    for (const ip of ['100.64.0.1', '100.105.223.61', '100.127.255.255', '::ffff:100.100.1.2']) expect(isTailnetAddress(ip), ip).toBe(true)
    for (const ip of ['100.63.255.255', '100.128.0.1', '192.168.1.124', '10.0.0.1', '127.0.0.1', '', 'evil', '100.64.0.300']) expect(isTailnetAddress(ip), ip).toBe(false)
    for (const ip of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) expect(isLoopbackAddress(ip), ip).toBe(true)
    expect(isLoopbackAddress('192.168.1.124')).toBe(false)
  })

  it('the setting must be a Tailscale address; unset means off', () => {
    expect(tailnetHostFrom(undefined)).toBeNull()
    expect(tailnetHostFrom('  ')).toBeNull()
    expect(tailnetHostFrom(TS)).toBe(TS)
    for (const bad of ['0.0.0.0', '192.168.1.124', 'localhost', '::']) expect(() => tailnetHostFrom(bad), bad).toThrow(/Tailscale/)
  })

  it('the pairing code is made once and kept; ten wrong codes lock pairing', () => {
    const home = mkdtempSync(join(tmpdir(), 'pz-pair-'))
    const code = loadOrCreatePairingCode(home)
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{12}$/)
    expect(loadOrCreatePairingCode(home)).toBe(code)
    expect(JSON.parse(readFileSync(join(home, 'pairing.json'), 'utf8')).code).toBe(code)
    const g = new PairingGuard(code)
    expect(g.check(code.toLowerCase())).toBe(true)
    for (let i = 0; i < 10; i++) expect(g.check('WRONG')).toBe(false)
    expect(g.locked).toBe(true)
    expect(g.check(code)).toBe(false)
    rmSync(home, { recursive: true, force: true })
  })
})

describe('the server with Tailscale access on', () => {
  let tmp: string
  let app: Awaited<ReturnType<typeof createPointZeroServer>>['app']
  let token: string
  let code: string
  const peer = { remoteAddress: TS }
  const H = { host: `${TS}:5190` }

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'pz-tailnet-'))
    const dist = join(tmp, 'dist')
    mkdirSync(dist, { recursive: true })
    writeFileSync(join(dist, 'pointzero.html'), '<!doctype html><title>PointZero</title>')
    const s = await createPointZeroServer({
      port: 5190, home: join(tmp, 'home'), dbPath: join(tmp, 'pz.db'), dist, tailnetHost: TS,
      ollamaUrl: 'http://127.0.0.1:9', searxngUrl: 'http://127.0.0.1:9', ideaScoutSchedule: false, legacyDbPath: false,
    })
    ;({ app, token } = s)
    code = s.pairingCode!
    await app.ready()
  })
  afterAll(async () => { await app.close(); rmSync(tmp, { recursive: true, force: true }) })

  it('a Tailscale device without the code gets no token', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/info', headers: H, ...peer })
    expect(r.statusCode).toBe(403)
    expect(r.json()).toMatchObject({ pairing: true, error: expect.stringMatching(/not paired/) })
    expect(r.body).not.toContain(token)
  })

  it('with the code it gets the token and a device cookie for the model proxy', async () => {
    const r = await app.inject({ method: 'GET', url: `/api/info?pair=${code}`, headers: H, ...peer })
    expect(r.statusCode).toBe(200)
    expect(r.json().token).toBe(token)
    const cookie = String(r.headers['set-cookie'])
    expect(cookie).toMatch(/^pz_device=[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Strict/)
    const unpaired = await app.inject({ method: 'GET', url: '/api/ollama/api/tags', headers: H, ...peer })
    expect(unpaired.statusCode).toBe(401)
    const paired = await app.inject({ method: 'GET', url: '/api/ollama/api/tags', headers: { ...H, cookie: cookie.split(';')[0]! }, ...peer })
    expect(paired.statusCode).not.toBe(401)                                       // through to Ollama (not running here)
  })

  it('data still needs the token', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/sprints', headers: H, ...peer })).statusCode).toBe(401)
    expect((await app.inject({ method: 'GET', url: '/api/sprints', headers: { ...H, authorization: `Bearer ${token}` }, ...peer })).statusCode).toBe(200)
  })

  it('anything not on Tailscale is refused, whatever Host it sends', async () => {
    const r = await app.inject({ method: 'GET', url: `/api/info?pair=${code}`, headers: H, remoteAddress: '192.168.1.50' })
    expect(r.statusCode).toBe(403)
    expect(r.body).not.toContain(token)
    expect((await app.inject({ method: 'GET', url: '/api/info', headers: { host: 'evil.example:5190' }, ...peer })).statusCode).toBe(421)
  })

  it('this computer works as before, with no code', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/info', headers: { host: 'localhost:5190' } })
    expect(r.json().token).toBe(token)
  })
})

describe('the server with Tailscale access off (the default)', () => {
  it('answers no Tailscale host name and makes no pairing code', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pz-notailnet-'))
    const s = await createPointZeroServer({
      port: 5191, home: join(tmp, 'home'), dbPath: join(tmp, 'pz.db'), dist: join(tmp, 'none'), tailnetHost: null,
      ollamaUrl: 'http://127.0.0.1:9', searxngUrl: 'http://127.0.0.1:9', ideaScoutSchedule: false, legacyDbPath: false,
    })
    await s.app.ready()
    expect(s.tailnet).toBeNull()
    expect(s.pairingCode).toBeNull()
    expect((await s.app.inject({ method: 'GET', url: '/api/info', headers: { host: `${TS}:5191` }, remoteAddress: TS })).statusCode).toBe(421)
    await s.app.close()
    rmSync(tmp, { recursive: true, force: true })
  })
})
