/**
 * Level zone manager — aggregates all key price levels for a symbol,
 * merges any two levels within 0.05% of price into a single zone,
 * and provides zone proximity lookup for the signal confirmation filter.
 *
 * Levels sourced:
 *   PDH / PDL / PDC   — prior trading day (from LevelDataService)
 *   PMH / PML          — today's premarket high/low (from LevelDataService)
 *   VWAP               — intraday cumulative (from Scanner.vwapMap)
 *   ORH / ORL          — opening range high/low (from OrbDetectorRule)
 *   POC / VAH / VAL    — session volume profile (from volumeProfile.ts)
 *   Swing highs/lows   — structural extremes (computed from 1-min bars)
 */

import { swingHighs, swingLows } from './indicators.js'
import type { Bar } from './indicators.js'

export type LevelType =
  | 'pdh' | 'pdl' | 'pdc'
  | 'pmh' | 'pml'
  | 'vwap'
  | 'orh' | 'orl'
  | 'poc' | 'vah' | 'val'
  | 'swing_high' | 'swing_low'

export interface LevelZone {
  price:       number
  type:        LevelType
  label:       string
  mergedWith?: LevelType[]  // other level types merged into this zone
}

const LEVEL_LABEL: Record<LevelType, string> = {
  pdh:        'PDH',
  pdl:        'PDL',
  pdc:        'PDC',
  pmh:        'PMH',
  pml:        'PML',
  vwap:       'VWAP',
  orh:        'ORH',
  orl:        'ORL',
  poc:        'POC',
  vah:        'VAH',
  val:        'VAL',
  swing_high: 'Swing High',
  swing_low:  'Swing Low',
}

function makeLabel(type: LevelType, price: number): string {
  return `${LEVEL_LABEL[type]} $${price.toFixed(2)}`
}

/**
 * Build a sorted, merged list of level zones.
 * Zones within 0.05% of price are collapsed — the first-seen zone wins
 * on price, secondary types are recorded in `mergedWith`.
 */
export function buildZones(params: {
  pdh?:         number
  pdl?:         number
  pdc?:         number
  pmh?:         number
  pml?:         number
  vwap:         number
  orh?:         number
  orl?:         number
  poc?:         number
  vah?:         number
  val?:         number
  bars:         Bar[]
  currentPrice: number
}): LevelZone[] {
  const { pdh, pdl, pdc, pmh, pml, vwap, orh, orl, poc, vah, val, bars, currentPrice } = params

  const raw: Array<{ price: number; type: LevelType }> = []

  if (pdh && pdh > 0) raw.push({ price: pdh,  type: 'pdh' })
  if (pdl && pdl > 0) raw.push({ price: pdl,  type: 'pdl' })
  if (pdc && pdc > 0) raw.push({ price: pdc,  type: 'pdc' })
  if (pmh && pmh > 0) raw.push({ price: pmh,  type: 'pmh' })
  if (pml && pml > 0) raw.push({ price: pml,  type: 'pml' })
  if (vwap > 0)       raw.push({ price: vwap, type: 'vwap' })
  if (orh && orh > 0) raw.push({ price: orh,  type: 'orh' })
  if (orl && orl > 0) raw.push({ price: orl,  type: 'orl' })
  if (poc && poc > 0) raw.push({ price: poc,  type: 'poc' })
  if (vah && vah > 0) raw.push({ price: vah,  type: 'vah' })
  if (val && val > 0) raw.push({ price: val,  type: 'val' })

  // Structural swing levels from intraday bars
  if (bars.length >= 7) {
    for (const b of swingHighs(bars, 3)) raw.push({ price: b.high, type: 'swing_high' })
    for (const b of swingLows(bars, 3))  raw.push({ price: b.low,  type: 'swing_low' })
  }

  // Sort ascending by price
  raw.sort((a, b) => a.price - b.price)

  // Merge zones within 0.05% of current price
  const threshold = currentPrice * 0.0005
  const zones: LevelZone[] = []

  for (const level of raw) {
    const last = zones.at(-1)
    if (last && Math.abs(level.price - last.price) <= threshold) {
      last.mergedWith = [...(last.mergedWith ?? []), level.type]
    } else {
      zones.push({
        price:     level.price,
        type:      level.type,
        label:     makeLabel(level.type, level.price),
      })
    }
  }

  return zones
}

/**
 * Returns the nearest zone to `price` within `tolerancePct` (default 0.3%).
 * Checks all four candle extremes against zone price so wick sweeps count.
 */
export function nearestZone(
  price:        number,
  zones:        LevelZone[],
  tolerancePct  = 0.003,
): LevelZone | null {
  const tol  = price * tolerancePct
  let best:  LevelZone | null = null
  let bestD  = Infinity

  for (const z of zones) {
    const d = Math.abs(z.price - price)
    if (d <= tol && d < bestD) {
      best  = z
      bestD = d
    }
  }

  return best
}

/**
 * Returns the nearest zone to any extreme of a candle bar (high, low, close, open)
 * within `tolerancePct`. Wick touches on the pattern candle count as level interaction.
 */
export function nearestZoneForBar(
  bar:          Bar,
  zones:        LevelZone[],
  tolerancePct  = 0.003,
): LevelZone | null {
  const tol = bar.close * tolerancePct
  let best: LevelZone | null = null
  let bestD = Infinity

  for (const z of zones) {
    const extremes = [bar.high, bar.low, bar.close, bar.open]
    for (const e of extremes) {
      const d = Math.abs(z.price - e)
      if (d <= tol && d < bestD) {
        best  = z
        bestD = d
      }
    }
  }

  return best
}
