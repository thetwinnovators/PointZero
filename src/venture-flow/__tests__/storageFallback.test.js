// Storage with the background service down: every call to the daemon fails,
// and the subsystem must keep working from browser storage.

import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../ventureFlowApi.js', () => {
  const down = () => Promise.reject(new Error('daemon unreachable'))
  return {
    listItems: vi.fn(down), getItem: vi.fn(down), upsertItem: vi.fn(down),
    deleteItem: vi.fn(down), migrateItems: vi.fn(down), scoutIdeas: vi.fn(down),
  }
})

const KEY = 'fm_vf_items'
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? '[]')

describe('ventureFlowStorage with the daemon down', () => {
  let storage
  beforeEach(async () => {
    localStorage.clear()
    vi.resetModules()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    storage = await import('../ventureFlowStorage.js')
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

  it('loadItems returns what browser storage holds, migrated to schema v2', async () => {
    localStorage.setItem(KEY, JSON.stringify([
      { id: 'a', title: 'v2 item', schemaVersion: 2, status: 'complete' },
      { id: 'b', title: 'v1 item', markdownOutput: '# old', ideaScore: 7 },
    ]))
    const items = await storage.loadItems()
    expect(items.map((i) => [i.id, i.status, i.schemaVersion])).toEqual([['a', 'complete', 2], ['b', 'legacy', 2]])
  })

  it('a failed migration does not set the migrated flag, so it retries later', async () => {
    localStorage.setItem(KEY, JSON.stringify([{ id: 'a', title: 'x', schemaVersion: 2 }]))
    await storage.loadItems()
    expect(localStorage.getItem('fm_vf_migrated')).toBeNull()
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
