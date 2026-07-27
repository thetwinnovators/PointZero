import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { volumeProfile } from '../volumeProfile.js'
import type { Bar } from '../indicators.js'

let ts = 1_700_000_000_000
const bar = (px: number, vol: number): Bar => ({
  symbol: 'TEST', open: px, high: px + 0.05, low: px - 0.05, close: px,
  volume: vol, timestamp: (ts += 60_000),
})

describe('volumeProfile — POC and value area from session bars', () => {
  it('returns null below the minimum bar count (a profile of 10 bars is noise)', () => {
    assert.equal(volumeProfile(Array.from({ length: 29 }, () => bar(100, 1000))), null)
  })

  it('POC lands where the volume actually traded', () => {
    // 40 bars around $100 at heavy volume, 20 bars around $102 at light volume.
    const bars = [
      ...Array.from({ length: 40 }, () => bar(100, 5000)),
      ...Array.from({ length: 20 }, () => bar(102, 500)),
    ]
    const p = volumeProfile(bars)
    assert.ok(p, 'profile should exist')
    assert.ok(Math.abs(p!.poc - 100) < 0.3, `POC near $100 (got ${p!.poc})`)
  })

  it('value area brackets the POC and sits inside the session range', () => {
    const bars = [
      ...Array.from({ length: 30 }, () => bar(99.5, 3000)),
      ...Array.from({ length: 30 }, () => bar(100, 6000)),
      ...Array.from({ length: 30 }, () => bar(100.5, 3000)),
      ...Array.from({ length: 10 }, () => bar(103, 200)),   // thin tail
    ]
    const p = volumeProfile(bars)!
    assert.ok(p.val < p.poc && p.poc < p.vah, `VAL ${p.val} < POC ${p.poc} < VAH ${p.vah}`)
    assert.ok(p.vah < 103, `70% value area excludes the thin $103 tail (VAH ${p.vah})`)
  })

  it('flat tape (no range) returns null instead of fake levels', () => {
    const flat: Bar[] = Array.from({ length: 40 }, () => ({
      symbol: 'TEST', open: 100, high: 100, low: 100, close: 100,
      volume: 1000, timestamp: (ts += 60_000),
    }))
    assert.equal(volumeProfile(flat), null)
  })
})
