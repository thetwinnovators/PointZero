import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { generateImage, startVideoJob, pollVideoJob, SUPPORTS_CANCEL } from './huggingface.js'
import { HF_CONFIG } from '../hfConfig.js'

// URL.createObjectURL is not available in jsdom — mock it
beforeEach(() => {
  HF_CONFIG.token = 'hf_test_token'
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/fake')
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined)
})
afterEach(() => { vi.restoreAllMocks() })

describe('SUPPORTS_CANCEL', () => {
  it('is false — HF has no reliable cancel endpoint', () => {
    expect(SUPPORTS_CANCEL).toBe(false)
  })
})

describe('generateImage', () => {
  it('throws no_token error when HF_CONFIG.token is empty', async () => {
    HF_CONFIG.token = ''
    await expect(
      generateImage({ prompt: 'sunset', model: 'black-forest-labs/FLUX.1-schnell', width: 1024, height: 1024 })
    ).rejects.toMatchObject({ code: 'no_token' })
  })

  it('POSTs to the correct HF endpoint and returns a blob URL on success', async () => {
    const blob = new Blob(['fake-image-bytes'], { type: 'image/jpeg' })
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: { get: (key) => key.toLowerCase() === 'content-type' ? 'image/jpeg' : null },
      blob: async () => blob,
    })

    const result = await generateImage({
      prompt: 'a glowing city',
      model:  'black-forest-labs/FLUX.1-schnell',
      width:  1024,
      height: 1024,
    })

    expect(fetch).toHaveBeenCalledWith(
      'https://router.huggingface.co/hf-inference/models/black-forest-labs/FLUX.1-schnell',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'Authorization': 'Bearer hf_test_token',
        }),
      })
    )
    expect(result.resultUrl).toBe('blob:http://localhost/fake')
  })

  it('throws rate_limit on HTTP 429', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: false, status: 429, json: async () => ({}),
    })
    await expect(
      generateImage({ prompt: 'p', model: 'm', width: 512, height: 512 })
    ).rejects.toMatchObject({ code: 'rate_limit' })
  })

  it('throws auth error on HTTP 401', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: false, status: 401, json: async () => ({}),
    })
    await expect(
      generateImage({ prompt: 'p', model: 'm', width: 512, height: 512 })
    ).rejects.toMatchObject({ code: 'auth' })
  })

  it('retries 3 times on HTTP 503 then throws loading error', async () => {
    const mock503 = { ok: false, status: 503, json: async () => ({}) }
    vi.spyOn(global, 'fetch').mockResolvedValue(mock503)
    vi.useFakeTimers()

    let caughtError = null
    const promise = generateImage({ prompt: 'p', model: 'm', width: 512, height: 512 })
      .catch(err => { caughtError = err })

    await vi.runAllTimersAsync()
    await promise

    expect(caughtError).toMatchObject({ code: 'loading' })
    vi.useRealTimers()
  })
})

describe('startVideoJob', () => {
  it('throws no_token when token is empty', async () => {
    HF_CONFIG.token = ''
    await expect(
      startVideoJob({ prompt: 'waves', sourceImageUrl: null, model: 'Wan-AI/Wan2.1-I2V-14B-720P' })
    ).rejects.toMatchObject({ code: 'no_token' })
  })

  it('returns providerJobId when HF responds with an async job id', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true, status: 202,
      json: async () => ({ id: 'hf-async-job-abc123' }),
    })
    const result = await startVideoJob({
      prompt: 'ocean waves',
      sourceImageUrl: 'data:image/jpeg;base64,/9j/fake',
      model: 'Wan-AI/Wan2.1-I2V-14B-720P',
    })
    expect(result.providerJobId).toBe('hf-async-job-abc123')
    expect(result.immediateUrl).toBeUndefined()
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/models/Wan-AI/Wan2.1-I2V-14B-720P'),
      expect.objectContaining({
        headers: expect.objectContaining({
          'X-Wait-For-Model': 'false',
        }),
      })
    )
  })

  it('returns providerJobId: null and immediateUrl when model responds synchronously', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true, status: 200,
      json: async () => ({ url: 'https://cdn.hf.co/videos/sync.mp4' }),
    })
    const result = await startVideoJob({
      prompt: 'rippling water',
      sourceImageUrl: null,
      model: 'Wan-AI/Wan2.1-T2V-14B',
    })
    expect(result.providerJobId).toBeNull()
    expect(result.immediateUrl).toBe('https://cdn.hf.co/videos/sync.mp4')
  })
})

describe('pollVideoJob', () => {
  it('returns { status: "done", resultUrl } when succeeded', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        status: 'succeeded',
        outputs: [{ url: 'https://cdn.hf.co/videos/result.mp4' }],
      }),
    })
    const result = await pollVideoJob('hf-async-job-abc123')
    expect(result).toEqual({ status: 'done', resultUrl: 'https://cdn.hf.co/videos/result.mp4' })
  })

  it('returns { status: "generating" } while in progress', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true, json: async () => ({ status: 'in_progress' }),
    })
    const result = await pollVideoJob('job-xyz')
    expect(result.status).toBe('generating')
  })

  it('returns { status: "error", error } when failed', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true, json: async () => ({ status: 'failed', error: 'CUDA OOM' }),
    })
    const result = await pollVideoJob('job-xyz')
    expect(result.status).toBe('error')
    expect(result.error).toBe('CUDA OOM')
  })

  it('throws normalised error on non-ok HTTP response', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: false, status: 401, json: async () => ({}),
    })
    await expect(pollVideoJob('job-abc')).rejects.toMatchObject({ code: 'auth' })
  })
})
