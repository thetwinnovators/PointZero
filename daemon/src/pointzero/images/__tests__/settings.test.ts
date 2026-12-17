// Image generation settings: kept by the server, env vars as a fallback, the
// token never in what the browser gets, and every route behind the token.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from '../../sqlite.js'
import Fastify from 'fastify'
import { ImageSettings, cleanUrl, maskId, isLoopback } from '../settings.js'
import { ImageService, registerImageRoutes } from '../routes.js'

const ACCOUNT = '0123456789abcdef0123456789abcdef'
const TOKEN = 'cf_token_abcdefghijklmnopqrstuvwxyz'
let home: string
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'pz-img-')) })
afterEach(() => { rmSync(home, { recursive: true, force: true }) })

describe('ImageSettings', () => {
  it('defaults to Cloudflare and FLUX.1 schnell, not configured', () => {
    const v = new ImageSettings(home, {}).view()
    expect(v).toMatchObject({ provider: 'cloudflare', model: '@cf/black-forest-labs/flux-1-schnell', configured: false, local: false, dailyCap: 20 })
  })

  it('takes credentials from the environment, and a saved value wins', () => {
    const s = new ImageSettings(home, { CLOUDFLARE_ACCOUNT_ID: ACCOUNT, CLOUDFLARE_API_TOKEN: TOKEN })
    expect(s.resolve().cloudflare).toEqual({ accountId: ACCOUNT, apiToken: TOKEN })
    expect(s.view().cloudflare.fromEnv).toEqual({ accountId: true, apiToken: true })
    s.save({ cloudflare: { apiToken: 'saved_token_abcdefghijklmnop' } })
    expect(s.resolve().cloudflare.apiToken).toBe('saved_token_abcdefghijklmnop')
    expect(s.view().cloudflare.fromEnv.apiToken).toBe(false)
    s.save({ cloudflare: { apiToken: '' } })
    expect(s.resolve().cloudflare.apiToken).toBe(TOKEN)
  })

  it('never shows the token, and masks the account ID', () => {
    const s = new ImageSettings(home, {})
    s.save({ cloudflare: { accountId: ACCOUNT, apiToken: TOKEN } })
    const text = JSON.stringify(s.view())
    expect(text).not.toContain(TOKEN)
    expect(text).not.toContain(ACCOUNT)
    expect(s.view()).toMatchObject({ configured: true, cloudflare: { hasToken: true, accountId: '0123…cdef' } })
    expect(JSON.parse(readFileSync(join(home, 'images.json'), 'utf8')).cloudflare.apiToken).toBe(TOKEN)
  })

  it('refuses malformed values with a sentence that says what is expected', () => {
    const s = new ImageSettings(home, {})
    expect(() => s.save({ provider: 'midjourney' })).toThrow(/Choose/)
    expect(() => s.save({ cloudflare: { accountId: 'nope' } })).toThrow(/32 letters/)
    expect(() => s.save({ cloudflare: { apiToken: 'short' } })).toThrow(/Cloudflare API token/)
    expect(() => s.save({ model: 'two words' })).toThrow(/one word/)
    expect(() => s.save({ dailyCap: 0 })).toThrow(/1 to 200/)
    expect(() => s.save({ dailyCap: 1.5 })).toThrow(/whole number/)
  })

  it('keeps a model per provider', () => {
    const s = new ImageSettings(home, {})
    s.save({ model: '@cf/bytedance/stable-diffusion-xl-lightning' })
    expect(s.view().models.cloudflare).toBe('@cf/bytedance/stable-diffusion-xl-lightning')
  })
})

describe('helpers', () => {
  it('cleans a ComfyUI address and refuses credentials or other schemes', () => {
    expect(cleanUrl('http://127.0.0.1:8188/')).toBe('http://127.0.0.1:8188')
    expect(cleanUrl('')).toBe('')
    expect(() => cleanUrl('file:///etc')).toThrow(/http/)
    expect(() => cleanUrl('http://u:p@host')).toThrow(/password/)
    expect(isLoopback('http://localhost:8188')).toBe(true)
    expect(isLoopback('http://10.0.0.5:8188')).toBe(false)
    expect(maskId('')).toBe('')
  })
})

describe('image routes', () => {
  async function server() {
    const db = new Database(':memory:')
    const app = Fastify()
    const images = new ImageService({ home, db, env: {} })
    await app.register(async (api) => registerImageRoutes(api, images, (req: any, reply: any) => {
      if (req.headers.authorization !== 'Bearer t') { reply.code(401).send({ error: 'unauthorized' }); return false }
      return true
    }), { prefix: '/api' })
    return app
  }

  it('needs the token on every route', async () => {
    const app = await server()
    for (const [method, url] of [['GET', '/api/images/settings'], ['PUT', '/api/images/settings'], ['POST', '/api/images/test'], ['GET', '/api/images/quota']] as const) {
      expect((await app.inject({ method, url })).statusCode).toBe(401)
    }
  })

  it('saves settings, answers 400 with the reason, and reports the quota', async () => {
    const app = await server()
    const h = { authorization: 'Bearer t' }
    const bad = await app.inject({ method: 'PUT', url: '/api/images/settings', headers: h, payload: { dailyCap: 999 } })
    expect(bad.statusCode).toBe(400)
    expect(bad.json().error).toMatch(/1 to 200/)
    const ok = await app.inject({ method: 'PUT', url: '/api/images/settings', headers: h, payload: { dailyCap: 5 } })
    expect(ok.json().dailyCap).toBe(5)
    expect((await app.inject({ method: 'GET', url: '/api/images/quota', headers: h })).json()).toMatchObject({ used: 0, cap: 5, remaining: 5 })
    const test = await app.inject({ method: 'POST', url: '/api/images/test', headers: h })
    expect(test.json()).toMatchObject({ ok: false })
  })
})
