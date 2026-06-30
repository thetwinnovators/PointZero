/**
 * Fetches and caches prior-day levels (PDH/PDL/PDC) for watchlist symbols
 * via Alpaca's snapshots endpoint (`prevDailyBar` field).
 *
 * Call refresh() once at session open (and again on dailyReset).
 * getLevels() returns null when no data has been loaded for that symbol —
 * the confirmation filter degrades gracefully (level criterion unscorable).
 */

export interface PriorDayLevels {
  pdh: number  // Prior Day High
  pdl: number  // Prior Day Low
  pdc: number  // Prior Day Close
}

type AlpacaFetch = (path: string, opts?: { base?: string }) => Promise<any>

export class LevelDataService {
  private readonly levels = new Map<string, PriorDayLevels>()

  getLevels(symbol: string): PriorDayLevels | null {
    return this.levels.get(symbol) ?? null
  }

  async refresh(symbols: string[], alpacaFetch: AlpacaFetch): Promise<void> {
    if (symbols.length === 0) return
    try {
      const qs   = `symbols=${symbols.join(',')}&feed=iex`
      const data = await alpacaFetch(
        `/v2/stocks/snapshots?${qs}`,
        { base: 'https://data.alpaca.markets' },
      )
      let loaded = 0
      for (const [sym, snap] of Object.entries(data ?? {})) {
        const s    = snap as any
        const prev = s?.prevDailyBar
        if (prev?.h > 0 && prev?.l > 0 && prev?.c > 0) {
          this.levels.set(sym, { pdh: prev.h, pdl: prev.l, pdc: prev.c })
          loaded++
        }
      }
      console.log(`[level-data] prior-day levels loaded for ${loaded}/${symbols.length} symbols`)
    } catch (e) {
      console.warn(`[level-data] snapshot fetch failed: ${e}`)
    }
  }

  clear(): void {
    this.levels.clear()
  }
}
