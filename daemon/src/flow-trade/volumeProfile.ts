/**
 * Volume profile approximation from 1-minute session bars.
 *
 * True volume profiles are built from tick data; this is the honest bar-level
 * version: each bar's volume is assigned to the price bin of its typical
 * price (H+L+C)/3 across ~50 bins spanning the session range.
 *
 *   POC — point of control: the bin where the most volume traded.
 *   VAH / VAL — value area high/low: the edges of the smallest contiguous
 *   bin run around the POC holding ≥ 70% of session volume (classic rule),
 *   grown one bin at a time toward whichever side holds more volume.
 *
 * These are day-trading key levels (doc §2/§3): price tends to react at the
 * value-area edges and gravitate to the POC. They feed the level-zone set
 * used by confirmation criterion 1 — never a trade trigger by themselves.
 */

import type { Bar } from './indicators.js'

export interface VolumeProfileLevels {
  poc: number
  vah: number
  val: number
}

const VALUE_AREA_FRACTION = 0.70
const DEFAULT_BINS        = 50
/** Below this many bars a "profile" is mostly noise — return null instead. */
const MIN_BARS            = 30

export function volumeProfile(bars: Bar[], bins = DEFAULT_BINS): VolumeProfileLevels | null {
  if (bars.length < MIN_BARS) return null
  let hi = -Infinity, lo = Infinity, total = 0
  for (const b of bars) {
    if (b.high > hi) hi = b.high
    if (b.low  < lo) lo = b.low
    total += b.volume
  }
  if (!(hi > lo) || total <= 0) return null

  const binW = (hi - lo) / bins
  const vol  = new Array<number>(bins).fill(0)
  for (const b of bars) {
    const typical = (b.high + b.low + b.close) / 3
    const idx = Math.min(bins - 1, Math.max(0, Math.floor((typical - lo) / binW)))
    vol[idx] = (vol[idx] ?? 0) + b.volume
  }

  let pocIdx = 0
  for (let i = 1; i < bins; i++) if ((vol[i] ?? 0) > (vol[pocIdx] ?? 0)) pocIdx = i

  // Grow the value area around the POC toward the heavier neighbour.
  let covered = vol[pocIdx] ?? 0
  let loIdx = pocIdx, hiIdx = pocIdx
  const target = total * VALUE_AREA_FRACTION
  while (covered < target && (loIdx > 0 || hiIdx < bins - 1)) {
    const below = loIdx > 0        ? (vol[loIdx - 1] ?? 0) : -1
    const above = hiIdx < bins - 1 ? (vol[hiIdx + 1] ?? 0) : -1
    if (above >= below) { hiIdx++; covered += vol[hiIdx] ?? 0 }
    else                { loIdx--; covered += vol[loIdx] ?? 0 }
  }

  const round = (v: number) => Math.round(v * 10000) / 10000
  return {
    poc: round(lo + (pocIdx + 0.5) * binW),
    vah: round(lo + (hiIdx + 1) * binW),
    val: round(lo + loIdx * binW),
  }
}
