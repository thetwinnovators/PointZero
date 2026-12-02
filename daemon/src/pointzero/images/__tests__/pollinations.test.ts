// Pollinations (experimental), with mocked HTTP: the request URL, the
// optional token, raw bytes, limits and Test connection.

import { describe, it, expect, vi } from 'vitest'
import { PollinationsProvider, POLLINATIONS_DEFAULT_MODEL } from '../pollinations.js'

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9])
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('PollinationsProvider', () => {
  it('asks for the prompt as a private, unbranded image of the right size and reads the bytes', async () => {
    const f = vi.fn(async () => new Response(JPEG, { headers: { 'content-type': 'image/jpeg' } }))
    const p = new PollinationsProvider({ fetchImpl: f as any })
    expect(p.local).toBe(false)
    const out = await p.generate({ prompt: 'a shop / at night?', width: 1024, height: 576, seed: 5 })
    expect(out).toMatchObject({ mimeType: 'image/jpeg', model: POLLINATIONS_DEFAULT_MODEL, seed: 5 })
    const [url, init] = f.mock.calls[0] as any
    const u = new URL(url)
    expect(u.origin + u.pathname).toBe('https://image.pollinations.ai/prompt/a%20shop%20%2F%20at%20night%3F')
    expect(Object.fromEntries(u.searchParams)).toEqual({ width: '1024', height: '576', seed: '5', model: 'flux', nologo: 'true', private: 'true' })
    expect(init.headers.authorization).toBeUndefined()
  })

  it('sends the token only when one is set', async () => {
    const f = vi.fn(async () => new Response(JPEG))
    await new PollinationsProvider({ token: 'pk_abc12345', fetchImpl: f as any }).generate({ prompt: 'x' })
    expect((f.mock.calls[0] as any)[1].headers.authorization).toBe('Bearer pk_abc12345')
  })

  it('turns 429 and 402 into a friendly limit message, and refuses an answer that is not an image', async () => {
    const limited = vi.fn(async () => new Response('slow down', { status: 429, headers: { 'retry-after': '30' } }))
    await expect(new PollinationsProvider({ fetchImpl: limited as any }).generate({ prompt: 'x' })).rejects.toMatchObject({ kind: 'quota', retryAfterS: 30 })
    const pay = vi.fn(async () => new Response('payment required', { status: 402 }))
    await expect(new PollinationsProvider({ fetchImpl: pay as any }).generate({ prompt: 'x' })).rejects.toMatchObject({ kind: 'quota' })
    const html = vi.fn(async () => new Response('<html>busy</html>', { headers: { 'content-type': 'text/html' } }))
    await expect(new PollinationsProvider({ fetchImpl: html as any }).generate({ prompt: 'x' })).rejects.toMatchObject({ kind: 'transient' })
  })

  it('Test connection lists the models without sending a prompt', async () => {
    const f = vi.fn(async () => json([{ name: 'flux' }, { name: 'turbo' }]))
    expect(await new PollinationsProvider({ fetchImpl: f as any }).testConnection()).toMatchObject({ ok: true, message: expect.stringMatching(/experimental/) })
    expect((f.mock.calls[0] as any)[0]).toBe('https://image.pollinations.ai/models')
    expect(await new PollinationsProvider({ model: 'nope', fetchImpl: f as any }).testConnection()).toMatchObject({ ok: false })
  })
})
