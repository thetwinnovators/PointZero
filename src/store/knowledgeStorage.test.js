// src/store/knowledgeStorage.test.js
// Fallback behavior of the knowledge daemon client. The critical contract:
// a daemon that is offline OR an old build without /knowledge/* (404) behaves
// identically — silent fallback, NO fm_knowledge_migrated flag, retry later.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

const MIGRATED_KEY = 'fm_knowledge_migrated'

function okJson(body, status = 200) {
  return Promise.resolve({
    ok: true,
    status,
    headers: { get: () => 'application/json' },
    json: () => Promise.resolve(body),
  })
}

function httpError(status) {
  return Promise.resolve({
    ok: false,
    status,
    headers: { get: () => 'application/json' },
    json: () => Promise.resolve({ error: 'nope' }),
  })
}

// Routes /api/daemon/info to a token and everything else through `handler`.
function routeFetch(handler) {
  mockFetch.mockImplementation((url, opts = {}) => {
    if (String(url).includes('/api/daemon/info')) return okJson({ port: 1234, token: 'tok' })
    return handler(String(url), opts)
  })
}

async function freshModule() {
  vi.resetModules()
  return import('./knowledgeStorage.js')
}

beforeEach(() => {
  mockFetch.mockReset()
  localStorage.clear()
})

describe('migrateIfNeeded — fallback safety', () => {
  const docs = [{ id: 'doc_1', title: 'T', content: { id: 'doc_1', plainText: 'body' } }]
  const folders = [{ id: 'folder_1', name: 'F', createdAt: '2026-01-01T00:00:00Z' }]

  it('404 (old daemon build) behaves like offline: no migrated flag, no /migrate POST', async () => {
    routeFetch(() => httpError(404))
    const ks = await freshModule()
    const res = await ks.migrateIfNeeded(docs, folders)
    expect(res.migrated).toBe(false)
    expect(localStorage.getItem(MIGRATED_KEY)).toBeNull()
    const migrateCalls = mockFetch.mock.calls.filter(([u]) => String(u).includes('/knowledge/migrate'))
    expect(migrateCalls.length).toBe(0)
  })

  it('network failure: no migrated flag, retries next launch', async () => {
    mockFetch.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')))
    const ks = await freshModule()
    const res = await ks.migrateIfNeeded(docs, folders)
    expect(res.migrated).toBe(false)
    expect(localStorage.getItem(MIGRATED_KEY)).toBeNull()
  })

  it('success path: status says not migrated → POSTs /migrate and sets the flag', async () => {
    routeFetch((url, opts) => {
      if (url.includes('/knowledge/status'))  return okJson({ documents: 0, folders: 0, migratedAt: null })
      if (url.includes('/knowledge/migrate')) {
        expect(opts.method).toBe('POST')
        const body = JSON.parse(opts.body)
        expect(body.documents.length).toBe(1)
        expect(body.documents[0].content.plainText).toBe('body') // bodies migrate too
        expect(body.folders.length).toBe(1)
        return okJson({ migrated: { documents: 1, folders: 1 } })
      }
      return httpError(404)
    })
    const ks = await freshModule()
    const res = await ks.migrateIfNeeded(docs, folders)
    expect(res.migrated).toBe(true)
    expect(res.counts).toEqual({ documents: 1, folders: 1 })
    expect(localStorage.getItem(MIGRATED_KEY)).toBe('1')
  })

  it('daemon already migrated (another browser did it): sets flag WITHOUT posting', async () => {
    routeFetch((url) => {
      if (url.includes('/knowledge/status')) return okJson({ documents: 5, folders: 2, migratedAt: '2026-07-01T00:00:00Z' })
      return httpError(404)
    })
    const ks = await freshModule()
    const res = await ks.migrateIfNeeded(docs, folders)
    expect(res.migrated).toBe(true)
    expect(res.alreadyMigrated).toBe(true)
    expect(localStorage.getItem(MIGRATED_KEY)).toBe('1')
    const migrateCalls = mockFetch.mock.calls.filter(([u]) => String(u).includes('/knowledge/migrate'))
    expect(migrateCalls.length).toBe(0)
  })

  it('empty local library: sets the flag without any daemon traffic', async () => {
    const ks = await freshModule()
    const res = await ks.migrateIfNeeded([], [])
    expect(res.migrated).toBe(true)
    expect(res.empty).toBe(true)
    expect(localStorage.getItem(MIGRATED_KEY)).toBe('1')
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('flag already set: skips entirely', async () => {
    localStorage.setItem(MIGRATED_KEY, '1')
    const ks = await freshModule()
    const res = await ks.migrateIfNeeded(docs, folders)
    expect(res.skipped).toBe(true)
    expect(mockFetch).not.toHaveBeenCalled()
  })
})

describe('reads degrade to null', () => {
  it('fetchAll returns null on 404 (old build) and on network failure', async () => {
    routeFetch(() => httpError(404))
    let ks = await freshModule()
    expect(await ks.fetchAll()).toBeNull()

    mockFetch.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')))
    ks = await freshModule()
    expect(await ks.fetchAll()).toBeNull()
  })

  it('fetchAll returns light documents + folders on success', async () => {
    routeFetch((url) => {
      if (url.includes('/knowledge/documents')) {
        expect(url).toContain('light=1')
        return okJson({ documents: [{ id: 'd1', title: 'T', wordCount: 9 }] })
      }
      if (url.includes('/knowledge/folders')) return okJson({ folders: [{ id: 'f1', name: 'F' }] })
      return httpError(404)
    })
    const ks = await freshModule()
    const all = await ks.fetchAll()
    expect(all.documents[0]).toEqual({ id: 'd1', title: 'T', wordCount: 9 })
    expect(all.folders[0].id).toBe('f1')
  })

  it('fetchDocument returns the full doc, null when missing/unavailable', async () => {
    routeFetch((url) => {
      if (url.includes('/knowledge/documents/d1')) return okJson({ id: 'd1', content: { plainText: 'body' } })
      return httpError(404)
    })
    const ks = await freshModule()
    expect((await ks.fetchDocument('d1')).content.plainText).toBe('body')
    expect(await ks.fetchDocument('missing')).toBeNull()
  })
})

describe('writes: silent when unavailable, loud on real errors', () => {
  it('saveDocument resolves { ok: false, unavailable: true } on 404/offline', async () => {
    routeFetch(() => httpError(404))
    let ks = await freshModule()
    expect(await ks.saveDocument({ id: 'd1', title: 'T' })).toEqual({ ok: false, unavailable: true })

    mockFetch.mockImplementation(() => Promise.reject(new TypeError('offline')))
    ks = await freshModule()
    expect(await ks.saveDocument({ id: 'd1', title: 'T' })).toEqual({ ok: false, unavailable: true })
  })

  it('saveDocument THROWS on a 500 from a live daemon', async () => {
    routeFetch(() => httpError(500))
    const ks = await freshModule()
    await expect(ks.saveDocument({ id: 'd1', title: 'T' })).rejects.toThrow(/HTTP 500/)
  })

  it('deleteDocument treats 404 as a quiet no-op', async () => {
    routeFetch(() => httpError(404))
    const ks = await freshModule()
    expect(await ks.deleteDocument('gone')).toEqual({ ok: false, unavailable: true })
  })

  it('saveDocument PUTs the merged doc and returns the daemon copy', async () => {
    routeFetch((url, opts) => {
      if (url.includes('/knowledge/documents/d1') && opts.method === 'PUT') {
        return okJson({ id: 'd1', title: 'From daemon' })
      }
      return httpError(404)
    })
    const ks = await freshModule()
    const res = await ks.saveDocument({ id: 'd1', title: 'T', content: { plainText: 'b' } })
    expect(res.ok).toBe(true)
    expect(res.doc.title).toBe('From daemon')
  })

  it('retries once with a fresh token on 401, then treats persistent 401 as unavailable', async () => {
    let calls = 0
    routeFetch(() => { calls += 1; return httpError(401) })
    const ks = await freshModule()
    const res = await ks.saveFolder({ id: 'f1', name: 'F' })
    expect(res).toEqual({ ok: false, unavailable: true })
    expect(calls).toBe(2) // original + one retry after token refresh
  })
})
