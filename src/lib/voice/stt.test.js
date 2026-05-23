import { describe, it, expect, vi, beforeEach } from 'vitest'

describe('transcribeBlob mode routing', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.resetModules()
  })

  it('uses /api/stt/asr for accurate mode', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ text: 'hello' }),
    })
    vi.stubGlobal('fetch', fetchMock)
    const { transcribeBlob } = await import('./stt.js')
    const blob = new Blob(['audio'], { type: 'audio/webm' })
    await transcribeBlob(blob, { mode: 'accurate' })
    expect(fetchMock.mock.calls[0][0]).toContain('/api/stt/asr')
    expect(fetchMock.mock.calls[0][0]).not.toContain('stt-fast')
  })

  it('uses /api/stt-fast/asr for interactive mode', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ text: 'hey' }),
    })
    vi.stubGlobal('fetch', fetchMock)
    const { transcribeBlob } = await import('./stt.js')
    const blob = new Blob(['audio'], { type: 'audio/webm' })
    await transcribeBlob(blob, { mode: 'interactive' })
    expect(fetchMock.mock.calls[0][0]).toContain('/api/stt-fast/asr')
  })
})
