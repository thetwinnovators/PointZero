import { describe, it, expect, beforeEach, vi } from 'vitest'
import { shareItem } from '../sharedSync.js'

describe('shareItem', () => {
  beforeEach(() => { localStorage.clear(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('POSTs the share record to /push and returns ok', async () => {
    vi.stubEnv('VITE_SHARE_WORKER_URL', 'https://w.example')
    vi.stubEnv('VITE_SHARE_SECRET', 'sekret')
    localStorage.setItem('flowagent.share.username', 'jeno')
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, written: 1 }) })
    vi.stubGlobal('fetch', fetchMock)

    const res = await shareItem({ id: 'doc_7', title: 'X' }, 'documents', 'bro')

    expect(res.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://w.example/push')
    expect(init.method).toBe('POST')
    const body = JSON.parse(init.body)
    expect(body.records.documents[0].id).toBe('doc_7__bro')
    expect(body.records.documents[0].recipient).toBe('bro')
    expect(init.headers['x-instance']).toBe('jeno')
  })

  it('returns ok:false when the worker URL is not configured', async () => {
    vi.stubEnv('VITE_SHARE_WORKER_URL', '')   // hermetic: ignore any .env.local value
    vi.stubEnv('VITE_SHARE_SECRET', '')
    const res = await shareItem({ id: 'doc_7' }, 'documents', 'bro')
    expect(res.ok).toBe(false)
  })
})
