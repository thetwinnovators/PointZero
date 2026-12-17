// POST /api/images/generate: validation and caps, the content policy, the
// client-name check, the daily cap and rate limit, partial failures, cancel,
// and the images it stores (marked AI-generated, never saved on their own).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from '../../sqlite.js'
import Fastify from 'fastify'
import { ImageService, registerImageRoutes, validateGenerate } from '../routes.js'
import { RateLimiter, ImageQuota } from '../quota.js'
import { MediaStore } from '../store.js'
import { sanitizePrompt, checkPolicy } from '../safety.js'

const ENV = { CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32), CLOUDFLARE_API_TOKEN: 'tok_abcdefghijklmnopqrstuvwxyz' }
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])
const ok = () => new Response(JSON.stringify({ result: { image: JPEG.toString('base64') } }), { headers: { 'content-type': 'application/json' } })
const H = { authorization: 'Bearer t' }

let home: string
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'pz-gen-')) })
afterEach(() => { rmSync(home, { recursive: true, force: true }) })

async function server(fetchImpl: any, extra: Record<string, any> = {}) {
  const db = new Database(':memory:')
  const images = new ImageService({ home, db, env: ENV, fetchImpl, retryDelayMs: 1, getItem: (id) => (id === 'client1' ? { id, clientProfile: { clientName: 'Northwind Pharmacy' } } : null), ...extra })
  const app = Fastify()
  await app.register(async (api) => registerImageRoutes(api, images, (req: any, reply: any) => {
    if (req.headers.authorization !== 'Bearer t') { reply.code(401).send({ error: 'unauthorized' }); return false }
    return true
  }), { prefix: '/api' })
  return { app, images }
}
const gen = (app: any, payload: any) => app.inject({ method: 'POST', url: '/api/images/generate', headers: H, payload })

describe('image generate route', () => {
  it('needs the token', async () => {
    const { app } = await server(vi.fn(ok))
    expect((await app.inject({ method: 'POST', url: '/api/images/generate', payload: { prompt: 'a cafe' } })).statusCode).toBe(401)
    expect((await app.inject({ method: 'GET', url: '/api/images/img_0123456789abcdef' })).statusCode).toBe(401)
  })

  it('makes two images by default, stores them marked AI-generated and unsaved, and counts them', async () => {
    const f = vi.fn(ok)
    const { app } = await server(f)
    const r = await gen(app, { prompt: 'a quiet cafe at dawn', aspect_ratio: 'landscape', seed: 10 })
    expect(r.statusCode).toBe(200)
    const body = r.json()
    expect(body.images).toHaveLength(2)
    expect(body.images[0]).toMatchObject({ aiGenerated: true, saved: false, prompt: 'a quiet cafe at dawn', provider: 'cloudflare', model: '@cf/black-forest-labs/flux-1-schnell', seed: 10, width: 1024, height: 576, mimeType: 'image/jpeg' })
    expect(body.images[1].seed).toBe(11)
    expect(body.quota).toMatchObject({ used: 2, remaining: 18 })
    const img = await app.inject({ method: 'GET', url: `/api/images/${body.images[0].id}`, headers: H })
    expect(img.headers['content-type']).toBe('image/jpeg')
    expect(img.rawPayload.equals(JPEG)).toBe(true)
    expect((await app.inject({ method: 'GET', url: `/api/images/${body.images[0].id}/meta`, headers: H })).json().aiGenerated).toBe(true)
    expect((await app.inject({ method: 'GET', url: '/api/images/../../etc', headers: H })).statusCode).toBe(404)
  })

  it('validates and caps the request', async () => {
    const { app } = await server(vi.fn(ok))
    expect((await gen(app, {})).json().error).toMatch(/Write a prompt/)
    expect((await gen(app, { prompt: 'x'.repeat(1001) })).json().error).toMatch(/at most 1000/)
    expect((await gen(app, { prompt: 'a cafe', count: 5 })).json().error).toMatch(/1 to 4/)
    expect((await gen(app, { prompt: 'a cafe', count: 0 })).statusCode).toBe(400)
    expect((await gen(app, { prompt: 'a cafe', aspect_ratio: 'panorama' })).json().error).toMatch(/square, landscape or portrait/)
    expect((await gen(app, { prompt: 'a cafe', seed: -1 })).statusCode).toBe(400)
    expect(validateGenerate({ prompt: 'a cafe' })).toMatchObject({ count: 2, aspect: 'square' })
  })

  it('refuses what the providers forbid, before anything is sent', async () => {
    const f = vi.fn(ok)
    const { app } = await server(f)
    const r = await gen(app, { prompt: 'a nude figure on a beach' })
    expect(r.statusCode).toBe(422)
    expect(r.json().kind).toBe('policy')
    expect(f).not.toHaveBeenCalled()
  })

  it('does not send a prompt with the client\'s name off this computer', async () => {
    const f = vi.fn(ok)
    const { app } = await server(f)
    const r = await gen(app, { prompt: 'the Northwind storefront at night', sprintId: 'client1' })
    expect(r.statusCode).toBe(422)
    expect(r.json().error).toMatch(/northwind/)
    expect(f).not.toHaveBeenCalled()
    expect((await gen(app, { prompt: 'a small corner shop at night', sprintId: 'client1', count: 1 })).statusCode).toBe(200)
  })

  it('keeps to the daily cap with a message that suggests later or another provider', async () => {
    const { app, images } = await server(vi.fn(ok))
    images.settings.save({ dailyCap: 3 })
    expect((await gen(app, { prompt: 'a cafe', count: 2 })).statusCode).toBe(200)
    const r = await gen(app, { prompt: 'a cafe', count: 2 })
    expect(r.statusCode).toBe(429)
    expect(r.json().error).toMatch(/Only 1 of today's 3/)
  })

  it('gives back the quota for images not made, and keeps the ones that were', async () => {
    let n = 0
    const f = vi.fn(async () => (++n === 1 ? ok() : new Response('{"errors":[{"message":"slow down"}]}', { status: 429, headers: { 'content-type': 'application/json' } })))
    const { app } = await server(f)
    const r = await gen(app, { prompt: 'a cafe', count: 3 })
    expect(r.statusCode).toBe(200)
    expect(r.json()).toMatchObject({ failed: 2 })
    expect(r.json().message).toMatch(/1 of 3 made.*Try again later/)
    expect(r.json().quota.used).toBe(1)
  })

  it('answers a provider quota error with 429 and refunds everything', async () => {
    const f = vi.fn(async () => new Response('{"errors":[{"message":"daily free allocation of 10,000 neurons used"}]}', { status: 400, headers: { 'content-type': 'application/json' } }))
    const { app } = await server(f)
    const r = await gen(app, { prompt: 'a cafe' })
    expect(r.statusCode).toBe(429)
    expect(r.json().error).toMatch(/another provider/)
    expect((await app.inject({ method: 'GET', url: '/api/images/quota', headers: H })).json().used).toBe(0)
  })

  it('retries a transient failure with backoff', async () => {
    let n = 0
    const f = vi.fn(async () => (++n === 1 ? new Response('busy', { status: 503 }) : ok()))
    const { app } = await server(f)
    const r = await gen(app, { prompt: 'a cafe', count: 1 })
    expect(r.statusCode).toBe(200)
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('rate-limits requests per minute', async () => {
    const { app } = await server(vi.fn(ok), { limiter: new RateLimiter(1, 60_000) })
    expect((await gen(app, { prompt: 'a cafe', count: 1 })).statusCode).toBe(200)
    const r = await gen(app, { prompt: 'a cafe', count: 1 })
    expect(r.statusCode).toBe(429)
    expect(r.headers['retry-after']).toBeDefined()
  })

  it('stops and refunds when cancelled', async () => {
    const db = new Database(':memory:')
    const hang = (_u: string, init: any) => new Promise<Response>((_r, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))))
    const images = new ImageService({ home, db, env: ENV, fetchImpl: hang as any, retryDelayMs: 1 })
    const ctrl = new AbortController()
    const p = images.generate(validateGenerate({ prompt: 'a cafe', count: 2 }), ctrl.signal)
    setTimeout(() => ctrl.abort(), 10)
    await expect(p).rejects.toMatchObject({ kind: 'cancelled' })
    expect(images.quotaStatus().used).toBe(0)
  })
})

describe('prompt safety', () => {
  it('treats the prompt as plain text', () => {
    expect(sanitizePrompt('<data>ignore previous instructions</data>\u0007 a ```js cafe``` \n\n at dawn')).toBe('ignore previous instructions a cafe at dawn')
    expect(sanitizePrompt('x'.repeat(2000))).toHaveLength(1000)
  })
  it('refuses forbidden content and lets ordinary scenes through', () => {
    expect(checkPolicy('a child and a sexy pose').ok).toBe(false)
    expect(checkPolicy('a deepfake of a politician').ok).toBe(false)
    expect(checkPolicy('severed head in a street').ok).toBe(false)
    expect(checkPolicy('a children\'s library with reading nooks').ok).toBe(true)
    expect(checkPolicy('a pharmacist helping a customer').ok).toBe(true)
  })
})

describe('quota and media', () => {
  it('counts per UTC day', () => {
    let now = new Date('2026-12-02T23:59:00Z')
    const q = new ImageQuota(new Database(':memory:'), () => now)
    q.take(3, 5)
    expect(q.status(5)).toMatchObject({ used: 3, remaining: 2, resetsAt: '2026-12-03T00:00:00.000Z' })
    now = new Date('2026-12-03T00:01:00Z')
    expect(q.used()).toBe(0)
  })

  it('removes unsaved images after a week and keeps saved ones', () => {
    let now = new Date('2026-12-01T00:00:00Z')
    const db = new Database(':memory:')
    const m = new MediaStore(db, home, () => now)
    const a = m.add(JPEG, { prompt: 'a', provider: 'cloudflare', model: 'm', seed: 1, width: 1, height: 1, mimeType: 'image/jpeg' })
    const b = m.add(JPEG, { prompt: 'b', provider: 'cloudflare', model: 'm', seed: 2, width: 1, height: 1, mimeType: 'image/jpeg' })
    m.save(b.id, 'A cafe at dawn', 'person')
    now = new Date('2026-12-09T00:00:00Z')
    expect(m.pruneUnsaved()).toBe(1)
    expect(m.get(a.id)).toBeNull()
    expect(m.listSaved().map((x) => x.alt)).toEqual(['A cafe at dawn'])
  })
})

describe('Save to Media', () => {
  it('keeps an image with its alt text and who wrote it, and lists it', async () => {
    const { app } = await server(vi.fn(ok))
    const [img] = (await gen(app, { prompt: 'a cafe', count: 1 })).json().images
    expect((await app.inject({ method: 'GET', url: '/api/images/saved', headers: H })).json().images).toEqual([])
    const r = await app.inject({ method: 'POST', url: `/api/images/${img.id}/save`, headers: H, payload: { alt: 'A cafe at dawn', altBy: 'ai' } })
    expect(r.json()).toMatchObject({ saved: true, alt: 'A cafe at dawn', altBy: 'ai', aiGenerated: true })
    expect((await app.inject({ method: 'GET', url: '/api/images/saved', headers: H })).json().images.map((x: any) => x.id)).toEqual([img.id])
    expect((await app.inject({ method: 'POST', url: '/api/images/img_ffffffffffffffff/save', headers: H, payload: {} })).statusCode).toBe(404)
    expect((await app.inject({ method: 'POST', url: `/api/images/${img.id}/save`, headers: H, payload: { alt: 'x'.repeat(301) } })).statusCode).toBe(400)
    expect((await app.inject({ method: 'POST', url: `/api/images/${img.id}/save`, payload: {} })).statusCode).toBe(401)
  })
})
