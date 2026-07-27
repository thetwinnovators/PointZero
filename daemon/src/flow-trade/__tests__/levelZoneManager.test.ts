import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { buildZones, nearestZone } from '../levelZoneManager.js'

describe('levelZoneManager — premarket and volume-profile levels join the zone set', () => {
  it('PMH/PML and POC/VAH/VAL become zones alongside the classic levels', () => {
    const zones = buildZones({
      pdh: 105, pdl: 95, pdc: 100,
      pmh: 103.5, pml: 96.5,
      vwap: 100.8,
      poc: 100.2, vah: 101.9, val: 98.6,
      bars: [], currentPrice: 100,
    })
    const types = zones.flatMap((z) => [z.type, ...(z.mergedWith ?? [])])
    for (const t of ['pdh', 'pdl', 'pdc', 'pmh', 'pml', 'vwap', 'poc', 'vah', 'val']) {
      assert.ok(types.includes(t as any), `${t} missing from zones`)
    }
  })

  it('a premarket high within tolerance is found as the nearest zone', () => {
    const zones = buildZones({ pmh: 103.5, vwap: 100, bars: [], currentPrice: 103.4 })
    const z = nearestZone(103.4, zones)
    assert.equal(z?.type, 'pmh')
    assert.ok(z?.label.startsWith('PMH'))
  })

  it('levels within 0.05% still merge into one zone (POC onto PDC)', () => {
    const zones = buildZones({ pdc: 100, poc: 100.02, vwap: 110, bars: [], currentPrice: 100 })
    const pdcZone = zones.find((z) => z.type === 'pdc')
    assert.ok(pdcZone?.mergedWith?.includes('poc'), 'poc should merge into the pdc zone')
  })
})
