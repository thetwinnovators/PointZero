// pointzero-allow-retired-names
//   Tests for the one-time browser-storage key migration.

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { migrateStorageKeys, KEY_MAP, STORAGE_MIGRATED_KEY } from '../storageMigration.js'

beforeEach(() => { localStorage.clear(); vi.spyOn(console, 'info').mockImplementation(() => {}) })

describe('migrateStorageKeys', () => {
  it('copies every old key to its new name and keeps the old one', () => {
    for (const [i, from] of Object.keys(KEY_MAP).entries()) localStorage.setItem(from, `v${i}`)
    const r = migrateStorageKeys()
    expect(r.copied).toHaveLength(Object.keys(KEY_MAP).length)
    for (const [i, [from, to]] of Object.entries(KEY_MAP).entries()) {
      expect(localStorage.getItem(to)).toBe(`v${i}`)
      expect(localStorage.getItem(from)).toBe(`v${i}`)   // old data is not deleted
    }
  })

  it('copies prefixed keys (waitlists, prototypes)', () => {
    localStorage.setItem('fm_waitlist_plot-tracker', '["a@b.c"]')
    localStorage.setItem('fm_proto_plot-tracker', '{"rows":3}')
    migrateStorageKeys()
    expect(localStorage.getItem('pz_waitlist_plot-tracker')).toBe('["a@b.c"]')
    expect(localStorage.getItem('pz_proto_plot-tracker')).toBe('{"rows":3}')
  })

  it('never overwrites a value PointZero already has', () => {
    localStorage.setItem('fm_vf_build_kits', '{"old":1}')
    localStorage.setItem('pz_launch_kits', '{"new":1}')
    const r = migrateStorageKeys()
    expect(localStorage.getItem('pz_launch_kits')).toBe('{"new":1}')
    expect(r.skipped).toBe(1)
  })

  it('runs once: a second call does nothing', () => {
    localStorage.setItem('fm_vf_items', '[1]')
    expect(migrateStorageKeys()).not.toBeNull()
    localStorage.setItem('flowagent.ollama.model', 'later')
    expect(migrateStorageKeys()).toBeNull()
    expect(localStorage.getItem('pz_ollama_model')).toBeNull()
    expect(localStorage.getItem(STORAGE_MIGRATED_KEY)).toBeTruthy()
  })

  it('does not throw when storage is unavailable', () => {
    const broken = { getItem: () => { throw new Error('denied') } }
    expect(migrateStorageKeys(broken)).toBeNull()
  })
})
