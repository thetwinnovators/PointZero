export class VwapCalc {
  private cumPV = 0
  private cumVol = 0

  update(price: number, volume: number): number {
    this.cumPV += price * volume
    this.cumVol += volume
    return this.cumVol === 0 ? price : this.cumPV / this.cumVol
  }

  get(): number {
    return this.cumVol === 0 ? 0 : this.cumPV / this.cumVol
  }

  reset(): void {
    this.cumPV = 0
    this.cumVol = 0
  }
}

export interface Bar {
  symbol: string
  open: number
  high: number
  low: number
  close: number
  volume: number
  timestamp: number // ms, floored to minute
}

export class BarAggregator {
  private readonly maxBars: number
  private readonly barSizeMs: number
  private completed = new Map<string, Bar[]>()
  private current = new Map<string, Bar>()

  // 60 completed bars: enough history that "20-bar averages" and swing
  // detection run on a real hour of tape, not the first 25 minutes.
  constructor(maxBars = 60, barSizeMs = 60_000) {
    this.maxBars = maxBars
    this.barSizeMs = barSizeMs
  }

  tick(symbol: string, price: number, volume: number, ts: number): void {
    const barTs = Math.floor(ts / this.barSizeMs) * this.barSizeMs
    const cur = this.current.get(symbol)

    if (!cur || cur.timestamp !== barTs) {
      if (cur) {
        const list = this.completed.get(symbol) ?? []
        list.push(cur)
        if (list.length > this.maxBars) list.shift()
        this.completed.set(symbol, list)
      }
      this.current.set(symbol, {
        symbol, open: price, high: price, low: price, close: price, volume, timestamp: barTs,
      })
    } else {
      cur.high = Math.max(cur.high, price)
      cur.low = Math.min(cur.low, price)
      cur.close = price
      cur.volume += volume
    }
  }

  getBars(symbol: string): Bar[] {
    return this.completed.get(symbol) ?? []
  }

  restore(symbol: string, bars: Bar[]): void {
    this.completed.set(symbol, bars.slice(-this.maxBars))
    this.current.delete(symbol)
  }

  reset(symbol?: string): void {
    if (symbol) {
      this.completed.delete(symbol)
      this.current.delete(symbol)
    } else {
      this.completed.clear()
      this.current.clear()
    }
  }
}

// ── Relative volume ───────────────────────────────────────────────────────────

/** Prior-bar window for the relative-volume baseline. */
export const REL_VOL_WINDOW = 20
/** Fewer prior bars than this → no baseline → no signal (return null). */
export const REL_VOL_MIN_PRIOR = 5

/**
 * Unified relative volume — THE one volume definition every rule shares:
 *
 *   rel_vol = lastBar.volume / SMA(volume of up to REL_VOL_WINDOW prior bars,
 *                                  EXCLUDING the trigger bar itself)
 *
 * Excluding the trigger bar matters: including it (old ORB behavior) dilutes
 * the average with the very spike being measured, and a single-prev-bar
 * baseline (old VWAP-family behavior) is noise. Fewer than REL_VOL_WINDOW
 * prior bars → use what exists; fewer than REL_VOL_MIN_PRIOR → null.
 * Returns null when no baseline can be computed (caller must not signal).
 */
export function relVol(bars: Bar[]): number | null {
  if (bars.length < REL_VOL_MIN_PRIOR + 1) return null
  const last  = bars.at(-1)!
  const prior = bars.slice(-(REL_VOL_WINDOW + 1), -1)
  const avg   = prior.reduce((s, b) => s + b.volume, 0) / prior.length
  if (avg <= 0) return null
  return last.volume / avg
}

// ── ATR & structural level helpers ────────────────────────────────────────────

/** Average True Range over the last `period` completed bars. */
export function atr(bars: Bar[], period = 14): number {
  if (bars.length < 2) return 0
  const slice = bars.slice(-(period + 1))
  let sum = 0, count = 0
  for (let i = 1; i < slice.length; i++) {
    const cur  = slice[i]!
    const prev = slice[i - 1]!
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low  - prev.close),
    )
    sum += tr
    count++
  }
  return count === 0 ? 0 : sum / count
}

/** Find swing high bars (local maximum within `wing` bars either side). */
export function swingHighs(bars: Bar[], wing = 3): Bar[] {
  const result: Bar[] = []
  for (let i = wing; i < bars.length - wing; i++) {
    const cur = bars[i]!
    const h   = cur.high
    let isPeak = true
    for (let j = i - wing; j <= i + wing; j++) {
      if (j !== i && bars[j]!.high >= h) { isPeak = false; break }
    }
    if (isPeak) result.push(cur)
  }
  return result
}

/** Find swing low bars (local minimum within `wing` bars either side). */
export function swingLows(bars: Bar[], wing = 3): Bar[] {
  const result: Bar[] = []
  for (let i = wing; i < bars.length - wing; i++) {
    const cur = bars[i]!
    const l   = cur.low
    let isTrough = true
    for (let j = i - wing; j <= i + wing; j++) {
      if (j !== i && bars[j]!.low <= l) { isTrough = false; break }
    }
    if (isTrough) result.push(cur)
  }
  return result
}

/** Lowest swing-high price strictly above `price`. Returns null if none found. */
export function nextResistance(bars: Bar[], price: number, wing = 3): number | null {
  const highs = swingHighs(bars, wing)
    .map(b => b.high)
    .filter(h => h > price)
  return highs.length > 0 ? Math.min(...highs) : null
}

/** Highest swing-low price strictly below `price`. Returns null if none found. */
export function nextSupport(bars: Bar[], price: number, wing = 3): number | null {
  const lows = swingLows(bars, wing)
    .map(b => b.low)
    .filter(l => l < price)
  return lows.length > 0 ? Math.max(...lows) : null
}
