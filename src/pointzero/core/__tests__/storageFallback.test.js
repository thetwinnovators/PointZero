// Storage with the background service down: every call to the daemon fails,
// and the subsystem must keep working from browser storage.

import { describe, it, expect, vi, beforeEach } from 'vitest'

// api.js marks "the server is not answering" with `unreachable` (as opposed
// to a refusal, which carries only its HTTP status). The mocks are hoisted so
// every fresh import of storage.js (vi.resetModules) shares them.
const { api, refused, down } = vi.hoisted(() => {
  const unreachable = () => Object.assign(new Error('daemon unreachable'), { unreachable: true })
  const refused = (status, msg) => Object.assign(new Error(msg), { status })
  const down = () => Promise.reject(unreachable())
  const api = {
    listItems: vi.fn(down), getItem: vi.fn(down), upsertItem: vi.fn(down),
    deleteItem: vi.fn(down), migrateItems: vi.fn(down), scoutIdeas: vi.fn(down),
  }
  return { api, refused, down }
})
vi.mock('../api.js', () => api)

const KEY = 'pz_sprints'
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? '[]')

describe('storage with the daemon down', () => {
  let storage
  beforeEach(async () => {
    localStorage.clear()
    vi.resetModules()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    storage = await import('../storage.js')
  })

  it('saveItem writes to browser storage instead of throwing', async () => {
    const item = storage.createItem('Title', 'A statement')
    await expect(storage.saveItem(item)).resolves.toBeUndefined()
    expect(stored()).toEqual([expect.objectContaining({ id: item.id, title: 'Title', status: 'draft' })])
  })

  it('saveItem merges into an existing row rather than duplicating it', async () => {
    const item = storage.createItem('Title', 'A statement')
    await storage.saveItem(item)
    await storage.saveItem({ ...item, status: 'complete', compositeScore: 61 })
    expect(stored()).toHaveLength(1)
    expect(stored()[0]).toMatchObject({ status: 'complete', compositeScore: 61, title: 'Title' })
  })

  it('loadItems returns what browser storage holds; a v1 item is upgraded to the current schema', async () => {
    localStorage.setItem(KEY, JSON.stringify([
      { id: 'a', title: 'v2 item', schemaVersion: 2, status: 'complete' },
      { id: 'b', title: 'v1 item', markdownOutput: '# old', ideaScore: 7 },
    ]))
    const items = await storage.loadItems()
    expect(items.map((i) => [i.id, i.status, i.schemaVersion])).toEqual([['a', 'complete', 2], ['b', 'legacy', storage.SCHEMA_VERSION]])
  })

  it('a failed migration does not set the migrated flag, so it retries later', async () => {
    localStorage.setItem(KEY, JSON.stringify([{ id: 'a', title: 'x', schemaVersion: 2 }]))
    await storage.loadItems()
    expect(localStorage.getItem('pz_sprints_imported')).toBeNull()
    expect(stored()).toHaveLength(1) // nothing was cleared
  })

  it('deleteItem removes the row from browser storage', async () => {
    const a = storage.createItem('A', 's'); const b = storage.createItem('B', 's')
    await storage.saveItem(a); await storage.saveItem(b)
    await storage.deleteItem(a.id)
    expect(stored().map((i) => i.id)).toEqual([b.id])
  })

  it('corrupt browser storage reads as empty instead of crashing', async () => {
    localStorage.setItem(KEY, '{not json')
    await expect(storage.loadItems()).resolves.toEqual([])
  })
})

// ── The server answers again ─────────────────────────────────────────────────

// storage.js's own copy of the toast store (fresh after vi.resetModules).
let toasts
const toastTitles = () => { let list = []; toasts.subscribeToasts((l) => { list = l })(); return list.map((t) => t.title) }
const iso = (min) => new Date(Date.UTC(2026, 11, 1, 10, min)).toISOString()

describe('saves made while the server was down', () => {
  let storage
  let server   // id → item, as the server holds them
  beforeEach(async () => {
    localStorage.clear()
    localStorage.setItem('pz_sprints_imported', '1')   // the first import happened long ago
    vi.resetModules()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'info').mockImplementation(() => {})
    server = new Map()
    api.listItems.mockReset().mockImplementation(async ({ limit }) => ({ items: [...server.values()].slice(0, limit) }))
    api.getItem.mockReset().mockImplementation(async (id) => { if (!server.has(id)) throw refused(404, 'not found'); return server.get(id) })
    api.upsertItem.mockReset().mockImplementation(async (it) => { const kept = { ...it, updatedAt: iso(59) }; server.set(it.id, kept); return kept })
    api.deleteItem.mockReset().mockImplementation(async (id) => { server.delete(id) })
    api.migrateItems.mockReset().mockImplementation(down)
    storage = await import('../storage.js')
    toasts = await import('../../ui/toastStore.js')
  })
  const serverDown = () => { for (const f of [api.listItems, api.getItem, api.upsertItem, api.deleteItem]) f.mockImplementation(down) }
  const serverUp = (fn) => { api.listItems.mockImplementation(async ({ limit }) => ({ items: [...server.values()].slice(0, limit) })); fn?.() }

  it('a save made offline after the first import is sent when the server answers, then cleared', async () => {
    server.set('p1', { id: 'p1', title: 'Before', problemStatement: 's', updatedAt: iso(0) })
    const upsert = api.upsertItem.getMockImplementation()
    serverDown()
    await storage.saveItem({ id: 'p1', title: 'Edited offline', problemStatement: 's', updatedAt: iso(5) })
    expect(stored().map((x) => x.title)).toEqual(['Edited offline'])

    serverUp(() => { api.upsertItem.mockImplementation(upsert); api.getItem.mockImplementation(async (id) => server.get(id) ?? Promise.reject(refused(404, 'not found'))) })
    const items = await storage.loadItems()
    expect(server.get('p1').title).toBe('Edited offline')
    expect(items.find((x) => x.id === 'p1').title).toBe('Edited offline')
    expect(stored()).toEqual([])
  })

  it('a project created offline is sent and appears in the list', async () => {
    localStorage.setItem(KEY, JSON.stringify([{ id: 'new', title: 'Made offline', problemStatement: 's', updatedAt: iso(3) }]))
    const items = await storage.loadItems()
    expect(api.upsertItem).toHaveBeenCalledWith(expect.objectContaining({ id: 'new' }))
    expect(items.map((x) => x.id)).toContain('new')
    expect(stored()).toEqual([])
  })

  it('an offline copy older than the server copy is dropped, not sent over it', async () => {
    server.set('p1', { id: 'p1', title: 'Newer on the server', problemStatement: 's', updatedAt: iso(30) })
    localStorage.setItem(KEY, JSON.stringify([{ id: 'p1', title: 'Old offline', problemStatement: 's', updatedAt: iso(10) }]))
    await storage.loadItems()
    expect(api.upsertItem).not.toHaveBeenCalled()
    expect(server.get('p1').title).toBe('Newer on the server')
    expect(stored()).toEqual([])
  })

  it('a pending save for a project past the first page of the list is compared with its server copy', async () => {
    for (let i = 0; i < 100; i++) server.set(`f${i}`, { id: `f${i}`, title: `f${i}`, problemStatement: 's', updatedAt: iso(0) })
    server.set('old', { id: 'old', title: 'Old', problemStatement: 's', updatedAt: iso(0) })
    localStorage.setItem(KEY, JSON.stringify([{ id: 'old', title: 'Old, edited offline', problemStatement: 's', updatedAt: iso(20) }]))
    await storage.loadItems()
    expect(api.getItem).toHaveBeenCalledWith('old')
    expect(server.get('old').title).toBe('Old, edited offline')
  })

  it('a pending save the server refuses is kept aside and reported, and does not block the rest', async () => {
    api.upsertItem.mockImplementation(async (it) => {
      if (it.id === 'bad') throw refused(400, 'problemStatement required')
      server.set(it.id, it); return it
    })
    localStorage.setItem(KEY, JSON.stringify([
      { id: 'bad', title: 'Bad', updatedAt: iso(1) },
      { id: 'good', title: 'Good', problemStatement: 's', updatedAt: iso(2) },
    ]))
    await storage.loadItems()
    expect(server.has('good')).toBe(true)
    expect(stored()).toEqual([])
    const rejected = JSON.parse(localStorage.getItem('pz_sprints_rejected'))
    expect(rejected).toEqual([expect.objectContaining({ item: expect.objectContaining({ id: 'bad' }), error: 'problemStatement required' })])
    expect(toastTitles()).toContain('A change made offline was refused')
  })

  it('when the server goes away again mid-way, the unsent saves stay for next time', async () => {
    api.upsertItem.mockImplementation(down)
    localStorage.setItem(KEY, JSON.stringify([{ id: 'a', title: 'A', problemStatement: 's', updatedAt: iso(1) }]))
    await storage.loadItems()
    expect(stored().map((x) => x.id)).toEqual(['a'])
  })

  it('a refused save is thrown to the caller and not put in browser storage', async () => {
    api.upsertItem.mockImplementation(async () => { throw refused(400, 'title required') })
    await expect(storage.saveItem({ id: 'x', title: '', problemStatement: 's' })).rejects.toMatchObject({ status: 400, message: 'title required' })
    expect(stored()).toEqual([])
  })

  it('a save that reaches the server removes an older offline copy of the same project', async () => {
    localStorage.setItem(KEY, JSON.stringify([{ id: 'p1', title: 'Offline', problemStatement: 's', updatedAt: iso(1) }]))
    await storage.saveItem({ id: 'p1', title: 'Online', problemStatement: 's', updatedAt: iso(2) })
    expect(stored()).toEqual([])
  })

  it('stashItem keeps a copy synchronously; it is sent on the next load if the request did not land', async () => {
    server.set('p1', { id: 'p1', title: 'Saved', problemStatement: 's', updatedAt: iso(0) })
    storage.stashItem({ id: 'p1', title: 'Typed before closing', problemStatement: 's', updatedAt: iso(9) })
    expect(stored().map((x) => x.title)).toEqual(['Typed before closing'])
    await storage.loadItems()
    expect(server.get('p1').title).toBe('Typed before closing')
  })

  it('dropping offline rows past the cap is reported, not silent', async () => {
    serverDown()
    localStorage.setItem(KEY, JSON.stringify(Array.from({ length: 100 }, (_, i) => ({ id: `r${i}`, title: `R${i}` }))))
    await storage.saveItem({ id: 'r100', title: 'R100', problemStatement: 's' })
    expect(stored()).toHaveLength(100)
    expect(stored()[0].id).toBe('r1')
    expect(toastTitles()).toContain('Older offline changes were dropped')
  })

  it('a refused delete is thrown; a delete with the server down still clears the browser copy', async () => {
    api.deleteItem.mockImplementation(async () => { throw refused(500, 'disk full') })
    await expect(storage.deleteItem('x')).rejects.toThrow('disk full')
    serverDown()
    localStorage.setItem(KEY, JSON.stringify([{ id: 'x', title: 'X' }]))
    await storage.deleteItem('x')
    expect(stored()).toEqual([])
  })
})

describe('loadItem (one project by id)', () => {
  let storage
  beforeEach(async () => {
    localStorage.clear()
    vi.resetModules()
    api.getItem.mockReset()
    storage = await import('../storage.js')
  })

  it('reads it from the server', async () => {
    api.getItem.mockResolvedValue({ id: 'p', title: 'P', schemaVersion: 16 })
    await expect(storage.loadItem('p')).resolves.toMatchObject({ id: 'p', title: 'P' })
  })

  it('is null when the server has no such project', async () => {
    api.getItem.mockRejectedValue(refused(404, 'not found'))
    await expect(storage.loadItem('p')).resolves.toBeNull()
  })

  it('falls back to the browser copy when the server is not answering', async () => {
    api.getItem.mockImplementation(down)
    localStorage.setItem(KEY, JSON.stringify([{ id: 'p', title: 'Local', schemaVersion: 16 }]))
    await expect(storage.loadItem('p')).resolves.toMatchObject({ title: 'Local' })
  })
})

// ── api.js: telling "not answering" from "refused" ───────────────────────────

describe('api errors', () => {
  let real
  beforeEach(async () => {
    vi.resetModules()
    real = await vi.importActual('../api.js')
  })
  const respond = (status, body, type = 'application/json') => new Response(body, { status, headers: { 'content-type': type } })
  const withFetch = (sprints) => vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).includes('/api/info') ? respond(200, '{"token":"t"}') : sprints())))

  it('a failed connection is unreachable', async () => {
    withFetch(() => { throw new TypeError('Failed to fetch') })
    await expect(real.upsertItem({ id: 'a' })).rejects.toMatchObject({ unreachable: true })
  })

  it('a refusal with the server\'s reason is not unreachable', async () => {
    withFetch(() => respond(400, '{"error":"title required"}'))
    const err = await real.upsertItem({ id: 'a' }).catch((e) => e)
    expect(err).toMatchObject({ status: 400, message: 'title required' })
    expect(err.unreachable).toBeUndefined()
  })

  it('the dev proxy\'s bare 500 (server down behind it) and a 502–504 are unreachable', async () => {
    withFetch(() => respond(500, '', 'text/plain'))
    await expect(real.upsertItem({ id: 'a' })).rejects.toMatchObject({ unreachable: true })
    withFetch(() => respond(503, ''))
    await expect(real.upsertItem({ id: 'a' })).rejects.toMatchObject({ unreachable: true })
  })

  it('a server error that explains itself is a refusal', async () => {
    withFetch(() => respond(500, '{"error":"database is locked"}'))
    const err = await real.upsertItem({ id: 'a' }).catch((e) => e)
    expect(err.unreachable).toBeUndefined()
  })
})
