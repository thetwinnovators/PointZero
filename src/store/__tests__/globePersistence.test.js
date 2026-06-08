import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

// Each test loads a FRESH copy of the store module so module-level state
// (memoryState, the one-time migration guard) is isolated. Fake timers stop the
// debounced localStorage write + disk push that persist() schedules, so tests
// stay deterministic and never hit the network — assertions read the synchronous
// in-memory state via getState().
beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  vi.resetModules()
})

afterEach(() => {
  vi.useRealTimers()
})

function load() {
  return import('../useStore.js')
}

describe('Flow Globe — synced persistence mutators', () => {
  it('normalizes the home airport to an upper-case IATA code', async () => {
    const s = await load()
    s.setGlobeHomeAirport('lhr')
    expect(s.getState().globeHomeAirport).toBe('LHR')
    s.setGlobeHomeAirport('  jfkx ')
    expect(s.getState().globeHomeAirport).toBe('JFKX')
    s.setGlobeHomeAirport('')
    expect(s.getState().globeHomeAirport).toBe('')
  })

  it('adds places and de-dupes by id and by coordinates', async () => {
    const s = await load()
    s.addGlobePlace({ id: 1, name: 'Paris', lat: 48.85, lng: 2.35 })
    s.addGlobePlace({ id: 1, name: 'dup id', lat: 10, lng: 10 })          // same id → ignored
    s.addGlobePlace({ id: 2, name: 'dup coords', lat: 48.85, lng: 2.35 }) // same coords → ignored
    s.addGlobePlace({ id: 3, name: 'Tokyo', lat: 35.68, lng: 139.69 })
    expect(s.getState().globePlaces.map((p) => p.name)).toEqual(['Paris', 'Tokyo'])
  })

  it('removes a place by id', async () => {
    const s = await load()
    s.setGlobePlaces([{ id: 1, name: 'A', lat: 1, lng: 1 }, { id: 2, name: 'B', lat: 2, lng: 2 }])
    s.removeGlobePlace(1)
    expect(s.getState().globePlaces.map((p) => p.id)).toEqual([2])
  })

  it('keeps one saved route per origin/dest pair, newest first', async () => {
    const s = await load()
    s.addGlobeSavedRoute({ id: 'a', origin: 'JFK', dest: 'LHR', tripType: 'roundtrip' })
    s.addGlobeSavedRoute({ id: 'b', origin: 'JFK', dest: 'LHR', tripType: 'oneway' }) // replaces the pair
    s.addGlobeSavedRoute({ id: 'c', origin: 'SFO', dest: 'NRT', tripType: 'roundtrip' })
    const routes = s.getState().globeSavedRoutes
    expect(routes).toHaveLength(2)
    expect(routes[0].id).toBe('c') // newest first
    expect(routes.find((r) => r.origin === 'JFK').tripType).toBe('oneway')
  })

  it('removes a saved route by id', async () => {
    const s = await load()
    s.setGlobeSavedRoutes([{ id: 'a', origin: 'JFK', dest: 'LHR' }])
    s.removeGlobeSavedRoute('a')
    expect(s.getState().globeSavedRoutes).toEqual([])
  })

  it('adds, patches, and removes price watches', async () => {
    const s = await load()
    s.addGlobePriceWatch({ id: 'w1', origin: 'JFK', dest: 'LHR', targetPrice: 400 })
    s.addGlobePriceWatch({ id: 'w2', origin: 'SFO', dest: 'NRT', targetPrice: 600 })
    expect(s.getState().globePriceWatches.map((w) => w.id)).toEqual(['w2', 'w1']) // newest first
    s.patchGlobePriceWatch('w1', { currentPrice: 350, triggered: true })
    expect(s.getState().globePriceWatches.find((w) => w.id === 'w1'))
      .toMatchObject({ targetPrice: 400, currentPrice: 350, triggered: true })
    s.removeGlobePriceWatch('w2')
    expect(s.getState().globePriceWatches.map((w) => w.id)).toEqual(['w1'])
  })
})

describe('Flow Globe — legacy localStorage migration (no data loss)', () => {
  it('migrates legacy keys into the synced store when slices are empty', async () => {
    localStorage.setItem('flowagent_home_airport', 'LHR')
    localStorage.setItem('flowagent_my_places', JSON.stringify([{ id: 1, name: 'Paris', lat: 48.85, lng: 2.35 }]))
    localStorage.setItem('flowagent_saved_routes', JSON.stringify([{ id: 'a', origin: 'JFK', dest: 'LHR' }]))
    localStorage.setItem('flowagent_price_watches', JSON.stringify([{ id: 'w1', origin: 'JFK', dest: 'LHR', targetPrice: 400 }]))

    const s = await load()
    s.migrateGlobeLegacyData()

    expect(s.getState().globeHomeAirport).toBe('LHR')
    expect(s.getState().globePlaces).toHaveLength(1)
    expect(s.getState().globeSavedRoutes).toHaveLength(1)
    expect(s.getState().globePriceWatches).toHaveLength(1)
  })

  it('never clobbers a slice that already has data', async () => {
    localStorage.setItem('flowagent_my_places', JSON.stringify([{ id: 99, name: 'Legacy', lat: 1, lng: 1 }]))

    const s = await load()
    s.setGlobePlaces([{ id: 1, name: 'Existing', lat: 2, lng: 2 }])
    s.migrateGlobeLegacyData()

    expect(s.getState().globePlaces.map((p) => p.name)).toEqual(['Existing'])
  })

  it('runs only once (guard prevents re-migration)', async () => {
    const s = await load()
    s.migrateGlobeLegacyData() // first call — store empty, no legacy data → no-op
    // Add a legacy key after the guard has tripped; a second call must not import it.
    localStorage.setItem('flowagent_my_places', JSON.stringify([{ id: 1, name: 'Late', lat: 1, lng: 1 }]))
    s.migrateGlobeLegacyData()
    expect(s.getState().globePlaces).toEqual([])
  })
})

describe('Flow Globe — disk pull never wipes local-only slices', () => {
  // Regression: a stale ~/.flowagent/state.json (written before the globe slices
  // existed, or while pushes were failing the old 10 MB body cap) was pulled on
  // mount and REPLACED memoryState via `{ ...EMPTY, ...disk }`, resetting the
  // globe places/home airport to their empty defaults. The pull must merge over
  // the CURRENT state so keys the disk lacks keep their local value.
  it('keeps globe slices when the pulled disk snapshot lacks them', async () => {
    vi.doMock('../../lib/sync/fileSync.js', () => ({
      pullFromDisk: vi.fn().mockResolvedValue({
        exists: true,
        lastModified: 999999,
        data: { saves: { s1: { id: 's1' } }, userTopics: { t1: { id: 't1' } }, documents: {} },
      }),
      pushToDisk: vi.fn().mockResolvedValue({ ok: true, lastModified: 999999 }),
    }))
    try {
      const s = await load()
      s.setGlobeHomeAirport('ATL')
      s.setGlobePlaces([{ id: 1, name: 'Tampa', lat: 27.9, lng: -82.4 }])

      await s.pullSyncedState() // disk is "newer" by mtime → triggers the replace path

      // local-only globe slices survive (the bug reset these to '' and []) …
      expect(s.getState().globeHomeAirport).toBe('ATL')
      expect(s.getState().globePlaces.map((p) => p.name)).toEqual(['Tampa'])
      // … and keys the disk DOES carry are still adopted (merge, not ignore)
      expect(s.getState().saves).toHaveProperty('s1')
    } finally {
      vi.doUnmock('../../lib/sync/fileSync.js')
    }
  })
})
