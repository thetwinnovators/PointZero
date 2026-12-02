// Sprints are schema version 3 from PointZero's first release (sprints
// imported from the previous release are raised to 3 on import). Items the
// server returns at 3 must come back unchanged, whatever their status.

import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../api.js', () => ({
  listItems: vi.fn(async () => ({ items: [
    { id: 'a', title: 'A', problemStatement: 'p', status: 'partial', schemaVersion: 3 },
    { id: 'b', title: 'B', problemStatement: 'p', status: 'complete', schemaVersion: 3 },
  ] })),
  upsertItem: vi.fn(async () => ({})), migrateItems: vi.fn(async () => ({})), deleteItem: vi.fn(), getItem: vi.fn(), scoutIdeas: vi.fn(),
}))

beforeEach(() => { localStorage.clear(); localStorage.setItem('pz_sprints_imported', '1') })

describe('schema version', () => {
  it('a new project is the current version (12)', async () => {
    const { createItem, SCHEMA_VERSION } = await import('../storage.js')
    expect(SCHEMA_VERSION).toBe(12)
    expect(createItem('t', 'p').schemaVersion).toBe(SCHEMA_VERSION)
  })

  it('version 3 items load unchanged: no downgrade, and a partial run stays partial', async () => {
    const { loadItems } = await import('../storage.js')
    const items = await loadItems()
    expect(items.map((i) => [i.id, i.schemaVersion, i.status])).toEqual([['a', 3, 'partial'], ['b', 3, 'complete']])
  })
})
