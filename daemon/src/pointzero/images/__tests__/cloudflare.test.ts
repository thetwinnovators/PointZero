// Cloudflare Workers AI provider, with mocked HTTP: both answer shapes, the
// request body per model family, quota and auth errors, retries, timeouts.

import { describe, it, expect, vi } from 'vitest'
import { CloudflareWorkersAIProvider, CLOUDFLARE_DEFAULT_MODEL } from '../cloudflare.js'
import { ImageGenError, withRetry, sniffImage } from '../provider.js'

const ACCOUNT = 'a'.repeat(32)
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9])

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

function provider(fetchImpl: any, model?: string, timeoutMs?: number) {
  return new CloudflareWorkersAIProvider({ accountId: ACCOUNT, apiToken: 'tok_123', ...(model ? { model } : {}), fetchImpl, ...(timeoutMs ? { timeoutMs } : {}) })
}

describe('CloudflareWorkersAIProvider', () => {
  it('reads a base64 JSON answer (FLUX.1 schnell) and sends prompt, steps and seed only', async () => {
    const f = vi.fn(async () => json({ success: true, result: { image: JPEG.toString('base64') } }))
    const out = await provider(f).generate({ prompt: 'a red bicycle', width: 1024, height: 768, steps: 20, seed: 7, negativePrompt: 'blur' })
    expect(out.mimeType).toBe('image/jpeg')
    expect(out.bytes.equals(JPEG)).toBe(true)
    expect(out).toMatchObject({ model: CLOUDFLARE_DEFAULT_MODEL, seed: 7 })
    const [url, init] = f.mock.calls[0] as any
    expect(url).toBe(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/run/${CLOUDFLARE_DEFAULT_MODEL}`)
    expect(init.headers.authorization).toBe('Bearer tok_123')
    expect(JSON.parse(init.body)).toEqual({ prompt: 'a red bicycle', steps: 8, seed: 7 })
  })

  it('reads raw PNG bytes (SDXL Lightning) and sends its own field names', async () => {
    const f = vi.fn(async () => new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } }))
    const out = await provider(f, '@cf/bytedance/stable-diffusion-xl-lightning').generate({ prompt: 'p', negativePrompt: 'n', width: 1024, height: 576, seed: 3 })
    expect(out.mimeType).toBe('image/png')
    expect(JSON.parse((f.mock.calls[0] as any)[1].body)).toEqual({ prompt: 'p', negative_prompt: 'n', width: 1024, height: 576, num_steps: 8, seed: 3 })
  })

  it('sends multipart form data to FLUX.2 models', async () => {
    const f = vi.fn(async () => json({ result: { image: PNG.toString('base64') } }))
    await provider(f, '@cf/black-forest-labs/flux-2-klein-4b').generate({ prompt: 'p', width: 512, height: 512, seed: 1 })
    const init = (f.mock.calls[0] as any)[1]
    expect(init.body).toBeInstanceOf(FormData)
    expect(init.body.get('prompt')).toBe('p')
    expect(init.body.get('steps')).toBeNull()
    expect(init.headers['content-type']).toBeUndefined()
  })

  it('turns a 429, or a used-up daily allocation, into a quota error that suggests later or another provider', async () => {
    const e1 = await provider(async () => json({ errors: [{ message: 'slow down' }] }, 429, { 'retry-after': '30' })).generate({ prompt: 'p' }).catch((e) => e)
    expect(e1).toBeInstanceOf(ImageGenError)
    expect(e1.kind).toBe('quota')
    expect(e1.retryAfterS).toBe(30)
    expect(e1.message).toMatch(/Try again later.*another provider/)
    const e2 = await provider(async () => json({ errors: [{ message: 'you have used up your daily free allocation of 10,000 neurons' }] }, 400)).generate({ prompt: 'p' }).catch((e) => e)
    expect(e2.kind).toBe('quota')
  })

  it('names a refused token', async () => {
    const e = await provider(async () => json({ errors: [{ message: 'Authentication error' }] }, 403)).generate({ prompt: 'p' }).catch((x) => x)
    expect(e.kind).toBe('auth')
    expect(e.message).toMatch(/Workers AI permission/)
  })

  it('refuses an answer that is not an image', async () => {
    const e = await provider(async () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } })).generate({ prompt: 'p' }).catch((x) => x)
    expect(e.kind).toBe('transient')
  })

  it('needs an account ID, a token and a model ID that looks like one', async () => {
    const none = new CloudflareWorkersAIProvider({ accountId: '', apiToken: '' })
    expect((await none.generate({ prompt: 'p' }).catch((e) => e)).kind).toBe('not-configured')
    const bad = provider(vi.fn(), 'dall-e')
    expect((await bad.generate({ prompt: 'p' }).catch((e) => e)).message).toMatch(/not a Workers AI model ID/)
    expect((await none.testConnection()).ok).toBe(false)
  })

  it('times out a call that hangs', async () => {
    const hang = (_u: string, init: any) => new Promise<Response>((_r, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))))
    const e = await provider(hang, undefined, 30).generate({ prompt: 'p' }).catch((x) => x)
    expect(e.kind).toBe('transient')
    expect(e.message).toMatch(/did not answer/)
  })

  it('tests the connection without running a model', async () => {
    const f = vi.fn(async () => json({ success: true, result: [{ name: CLOUDFLARE_DEFAULT_MODEL }] }))
    const r = await provider(f).testConnection()
    expect(r.ok).toBe(true)
    expect(String((f.mock.calls[0] as any)[0])).toContain('/ai/models/search?')
    expect((await provider(async () => json({}, 403)).testConnection()).message).toMatch(/did not accept/)
    expect((await provider(async () => json({ result: [{ name: '@cf/x/other' }] })).testConnection()).ok).toBe(false)
  })
})

describe('withRetry', () => {
  it('retries transient errors with backoff and stops at quota errors', async () => {
    let n = 0
    const ok = await withRetry(async () => { if (++n < 3) throw new ImageGenError('transient', 'x'); return 'done' }, { baseDelayMs: 1 })
    expect(ok).toBe('done')
    expect(n).toBe(3)
    let q = 0
    await expect(withRetry(async () => { q++; throw new ImageGenError('quota', 'q') }, { baseDelayMs: 1 })).rejects.toMatchObject({ kind: 'quota' })
    expect(q).toBe(1)
  })

  it('stops when cancelled', async () => {
    const ctrl = new AbortController()
    ctrl.abort()
    await expect(withRetry(async () => 'x', { signal: ctrl.signal })).rejects.toMatchObject({ kind: 'cancelled' })
  })
})

describe('sniffImage', () => {
  it('knows PNG, JPEG and WebP, and nothing else', () => {
    expect(sniffImage(PNG)).toBe('image/png')
    expect(sniffImage(JPEG)).toBe('image/jpeg')
    expect(sniffImage(Buffer.from('RIFF0000WEBPxxxx'))).toBe('image/webp')
    expect(sniffImage(Buffer.from('<svg'))).toBeNull()
  })
})
