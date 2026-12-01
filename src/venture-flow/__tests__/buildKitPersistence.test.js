// Launch Kit persistence (PRD FR-14): kits reach the daemon instead of living
// only in one browser's localStorage.

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { KIT_STORAGE_KEY, loadKitState, saveKitState, hydrateKitState, rescueLocalKits } from '../buildKitStore.js'

const kit = (n) => ({ generatedAt: '2026-11-01T00:00:00.000Z', documents: [`doc_${n}`], tasksCreated: n, artifacts: { onePager: { docId: `doc_${n}` } } })

beforeEach(() => localStorage.clear())

describe('rescueLocalKits', () => {
  it('copies a local-only kit onto its item, and only that one', async () => {
    saveKitState('a', kit(1))
    const items = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C', buildKit: kit(9) }]
    localStorage.setItem(KIT_STORAGE_KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(KIT_STORAGE_KEY)), c: kit(2) }))
    const save = vi.fn(async () => {})
    const rescued = await rescueLocalKits(items, save)
    expect(rescued).toEqual(['a'])
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][0]).toMatchObject({ id: 'a', title: 'A', buildKit: { tasksCreated: 1 } })
    expect(items[0].buildKit.tasksCreated).toBe(1)
    expect(items[2].buildKit.tasksCreated).toBe(9) // a server kit is never overwritten by the local one
  })

  it('a failed save leaves the kit local, to be retried on the next load', async () => {
    saveKitState('a', kit(1))
    const items = [{ id: 'a' }]
    expect(await rescueLocalKits(items, async () => { throw new Error('down') })).toEqual([])
    expect(items[0].buildKit).toBeUndefined()
    expect(loadKitState('a').tasksCreated).toBe(1)
  })

  it('is a no-op when there is nothing local', async () => {
    const save = vi.fn()
    expect(await rescueLocalKits([{ id: 'a' }], save)).toEqual([])
    expect(save).not.toHaveBeenCalled()
  })
})

describe('hydrateKitState', () => {
  it('seeds the cache from the saved kit when this browser has none', () => {
    expect(hydrateKitState({ id: 'a', buildKit: kit(3) }).tasksCreated).toBe(3)
    expect(loadKitState('a').tasksCreated).toBe(3)
    // later merges start from the saved kit, not from empty
    const next = saveKitState('a', { artifacts: { landingPage: { docId: 'doc_x' } } })
    expect(Object.keys(next.artifacts).sort()).toEqual(['landingPage', 'onePager'])
  })

  it('never overwrites a local kit', () => {
    saveKitState('a', kit(1))
    expect(hydrateKitState({ id: 'a', buildKit: kit(3) }).tasksCreated).toBe(1)
  })

  it('returns null with neither a local nor a saved kit', () => {
    expect(hydrateKitState({ id: 'a' })).toBeNull()
    expect(hydrateKitState(null)).toBeNull()
  })
})

describe('loadItems rescues local kits when the daemon answers', () => {
  it('upserts the item with its kit', async () => {
    vi.resetModules()
    const upsertItem = vi.fn(async () => ({}))
    vi.doMock('../ventureFlowApi.js', () => ({
      listItems: vi.fn(async () => ({ items: [{ id: 'a', title: 'A', schemaVersion: 2, status: 'complete' }] })),
      upsertItem, migrateItems: vi.fn(async () => ({})), deleteItem: vi.fn(), getItem: vi.fn(), scoutIdeas: vi.fn(),
    }))
    vi.spyOn(console, 'info').mockImplementation(() => {})
    localStorage.setItem('fm_vf_migrated', '1')
    saveKitState('a', kit(4))
    const { loadItems } = await import('../ventureFlowStorage.js')
    const items = await loadItems()
    expect(upsertItem).toHaveBeenCalledWith(expect.objectContaining({ id: 'a', buildKit: expect.objectContaining({ tasksCreated: 4 }) }))
    expect(items[0].buildKit.tasksCreated).toBe(4)
    vi.doUnmock('../ventureFlowApi.js')
  })
})
