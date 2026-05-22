import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// ── Higgsfield ────────────────────────────────────────────────────────────────

describe('higgsfield provider', () => {
  const creds = { keyId: 'kid', keySecret: 'ksec' }

  beforeEach(() => { vi.restoreAllMocks() })
  afterEach(() => { vi.useRealTimers() })

  it('generateImage sends correct auth header', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ request_id: 'req1' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'completed', images: [{ url: 'https://img.test/1.jpg' }] }) })
    vi.stubGlobal('fetch', fetchMock)
    const { generateImage } = await import('../providers/higgsfield.js')
    const promise = generateImage(creds, { prompt: 'a cat', model: 'soul/standard', aspectRatio: '1:1' })
    await vi.runAllTimersAsync()
    const result = await promise
    expect(result.resultUrl).toBe('https://img.test/1.jpg')
    const initArg = fetchMock.mock.calls[0]?.[1] as RequestInit
    expect((initArg.headers as Record<string, string>)['Authorization']).toBe('Key kid:ksec')
  })

  it('generateImage throws auth error on 403', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403, json: async () => ({}) }))
    const { generateImage } = await import('../providers/higgsfield.js')
    await expect(generateImage(creds, { prompt: 'x', model: 'soul', aspectRatio: '1:1' }))
      .rejects.toMatchObject({ code: 'auth' })
  })

  it('startVideoJob returns providerJobId', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ request_id: 'vid1' }) }))
    const { startVideoJob } = await import('../providers/higgsfield.js')
    const result = await startVideoJob(creds, { prompt: 'waves', sourceImageUrl: 'https://src.test/img.jpg', model: 'dop/lite' })
    expect(result.providerJobId).toBe('vid1')
  })

  it('pollVideoJob returns generating for in_progress status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'in_progress' }) }))
    const { pollVideoJob } = await import('../providers/higgsfield.js')
    const result = await pollVideoJob(creds, 'req1')
    expect(result.status).toBe('generating')
  })

  it('pollVideoJob returns done with resultUrl on completed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'completed', video: { url: 'https://vid.test/1.mp4' } }) }))
    const { pollVideoJob } = await import('../providers/higgsfield.js')
    const result = await pollVideoJob(creds, 'req1')
    expect(result.status).toBe('done')
    expect(result.resultUrl).toBe('https://vid.test/1.mp4')
  })

  it('pollVideoJob returns error on failed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'failed', error: 'oops' }) }))
    const { pollVideoJob } = await import('../providers/higgsfield.js')
    const result = await pollVideoJob(creds, 'req1')
    expect(result.status).toBe('error')
    expect(result.error).toBe('oops')
  })
})

// ── Fal.ai ────────────────────────────────────────────────────────────────────

describe('falai provider', () => {
  const creds = { key: 'fal-abc-123' }

  beforeEach(() => { vi.restoreAllMocks() })
  afterEach(() => { vi.useRealTimers() })

  it('generateImage sends correct auth header and returns resultUrl', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true, json: async () => ({ images: [{ url: 'https://fal.test/out.jpg' }] })
    }))
    const { generateImage } = await import('../providers/falai.js')
    const result = await generateImage(creds, { prompt: 'a cat', model: 'fal-ai/flux/schnell', imageSize: 'square_hd' })
    expect(result.resultUrl).toBe('https://fal.test/out.jpg')
    const [url, opts] = (globalThis.fetch as any).mock.calls[0]
    expect(url).toContain('fal.run/fal-ai/flux/schnell')
    expect((opts.headers as Record<string,string>)['Authorization']).toBe('Key fal-abc-123')
  })

  it('generateImage throws auth error on 401', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({}) }))
    const { generateImage } = await import('../providers/falai.js')
    await expect(generateImage(creds, { prompt: 'x', model: 'fal-ai/flux/schnell', imageSize: 'square_hd' }))
      .rejects.toMatchObject({ code: 'auth' })
  })

  it('startVideoJob posts to queue and returns providerJobId', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ request_id: 'fal-vid-1' }) }))
    const { startVideoJob } = await import('../providers/falai.js')
    const result = await startVideoJob(creds, { prompt: 'waves', model: 'fal-ai/kling-video/v3/standard/text-to-video' })
    expect(result.providerJobId).toBe('fal-vid-1')
    const [url] = (globalThis.fetch as any).mock.calls[0]
    expect(url).toContain('queue.fal.run')
  })

  it('pollVideoJob returns generating for IN_QUEUE', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'IN_QUEUE' }) }))
    const { pollVideoJob } = await import('../providers/falai.js')
    const result = await pollVideoJob(creds, 'req1', 'fal-ai/kling-video/v3/standard/text-to-video')
    expect(result.status).toBe('generating')
  })

  it('pollVideoJob returns generating for IN_PROGRESS', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'IN_PROGRESS' }) }))
    const { pollVideoJob } = await import('../providers/falai.js')
    const result = await pollVideoJob(creds, 'req1', 'fal-ai/kling-video/v3/standard/text-to-video')
    expect(result.status).toBe('generating')
  })

  it('pollVideoJob fetches result URL on COMPLETED', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'COMPLETED' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ video: { url: 'https://fal.test/vid.mp4' } }) })
    vi.stubGlobal('fetch', fetchMock)
    const { pollVideoJob } = await import('../providers/falai.js')
    const result = await pollVideoJob(creds, 'req1', 'fal-ai/kling-video/v3/standard/text-to-video')
    expect(result.status).toBe('done')
    expect(result.resultUrl).toBe('https://fal.test/vid.mp4')
  })

  it('pollVideoJob returns error on FAILED', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'FAILED', error: 'bad' }) }))
    const { pollVideoJob } = await import('../providers/falai.js')
    const result = await pollVideoJob(creds, 'req1', 'fal-ai/kling-video/v3/standard/text-to-video')
    expect(result.status).toBe('error')
    expect(result.error).toBe('bad')
  })
})
