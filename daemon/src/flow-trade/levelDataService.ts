/**
 * Fetches and caches per-symbol session-prep data (doc §2 — the day's map):
 *
 *   PDH / PDL / PDC  — prior-day levels from Alpaca snapshots (prevDailyBar)
 *   PMH / PML        — today's premarket high/low from extended-hours minute
 *                      bars (04:00–09:30 ET, identified by minutesSinceOpenET
 *                      < 0 so DST never skews the window)
 *   avg daily volume — mean volume of the last 20 completed trading days,
 *                      the baseline for the thin-tape guard
 *
 * Call refresh() once at session open (and again on dailyReset). Each block
 * fails independently — a missing feed degrades one input, never the scan.
 * Getters return null when nothing is loaded; consumers degrade gracefully.
 */

import { minutesSinceOpenET } from './strategyLoop.js'

export interface PriorDayLevels {
  pdh: number  // Prior Day High
  pdl: number  // Prior Day Low
  pdc: number  // Prior Day Close
}

export interface PremarketLevels {
  pmh: number  // Premarket High (04:00–09:30 ET today)
  pml: number  // Premarket Low
}

type AlpacaFetch = (path: string, opts?: { base?: string }) => Promise<any>

const DATA_BASE = 'https://data.alpaca.markets'

export class LevelDataService {
  private readonly levels    = new Map<string, PriorDayLevels>()
  private readonly premarket = new Map<string, PremarketLevels>()
  private readonly avgVol    = new Map<string, number>()

  getLevels(symbol: string): PriorDayLevels | null {
    return this.levels.get(symbol) ?? null
  }

  getPremarket(symbol: string): PremarketLevels | null {
    return this.premarket.get(symbol) ?? null
  }

  /** Mean daily volume over the last 20 completed sessions, or null. */
  getAvgDailyVol(symbol: string): number | null {
    return this.avgVol.get(symbol) ?? null
  }

  async refresh(symbols: string[], alpacaFetch: AlpacaFetch): Promise<void> {
    if (symbols.length === 0) return
    await this.refreshPriorDay(symbols, alpacaFetch)
    await this.refreshPremarket(symbols, alpacaFetch)
    await this.refreshAvgVolume(symbols, alpacaFetch)
  }

  private async refreshPriorDay(symbols: string[], alpacaFetch: AlpacaFetch): Promise<void> {
    try {
      const qs   = `symbols=${symbols.join(',')}&feed=iex`
      const data = await alpacaFetch(`/v2/stocks/snapshots?${qs}`, { base: DATA_BASE })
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

  private async refreshPremarket(symbols: string[], alpacaFetch: AlpacaFetch): Promise<void> {
    try {
      // Today 00:00Z→now covers every possible premarket minute; bars are
      // filtered to −330 ≤ minutesSinceOpenET < 0 (04:00–09:30 ET).
      const start = new Date().toISOString().slice(0, 10) + 'T00:00:00Z'
      let pageToken: string | null = null
      let pages = 0
      const agg = new Map<string, PremarketLevels>()
      do {
        const qs: string = `symbols=${symbols.join(',')}&timeframe=1Min&start=${start}&limit=10000&feed=iex`
          + (pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : '')
        const data: any = await alpacaFetch(`/v2/stocks/bars?${qs}`, { base: DATA_BASE })
        for (const [sym, bars] of Object.entries(data?.bars ?? {})) {
          for (const b of (bars as any[]) ?? []) {
            const m = minutesSinceOpenET(b.t)
            if (m < -330 || m >= 0) continue
            const cur = agg.get(sym)
            if (!cur) agg.set(sym, { pmh: b.h, pml: b.l })
            else { if (b.h > cur.pmh) cur.pmh = b.h; if (b.l < cur.pml) cur.pml = b.l }
          }
        }
        pageToken = data?.next_page_token ?? null
        pages++
      } while (pageToken && pages < 6)
      for (const [sym, lv] of agg) this.premarket.set(sym, lv)
      console.log(`[level-data] premarket H/L loaded for ${agg.size}/${symbols.length} symbols`)
    } catch (e) {
      console.warn(`[level-data] premarket bars fetch failed: ${e}`)
    }
  }

  private async refreshAvgVolume(symbols: string[], alpacaFetch: AlpacaFetch): Promise<void> {
    try {
      // ~45 calendar days back guarantees ≥ 20 completed trading days.
      const start = new Date(Date.now() - 45 * 86_400_000).toISOString().slice(0, 10)
      const qs    = `symbols=${symbols.join(',')}&timeframe=1Day&start=${start}&limit=10000&feed=iex`
      const data  = await alpacaFetch(`/v2/stocks/bars?${qs}`, { base: DATA_BASE })
      const today = new Date().toISOString().slice(0, 10)
      let loaded  = 0
      for (const [sym, bars] of Object.entries(data?.bars ?? {})) {
        const completed = ((bars as any[]) ?? [])
          .filter((b) => typeof b?.t === 'string' && b.t.slice(0, 10) !== today && b.v > 0)
          .slice(-20)
        if (completed.length >= 10) {
          const avg = completed.reduce((s, b) => s + b.v, 0) / completed.length
          this.avgVol.set(sym, avg)
          loaded++
        }
      }
      console.log(`[level-data] 20-day avg volume loaded for ${loaded}/${symbols.length} symbols`)
    } catch (e) {
      console.warn(`[level-data] daily bars fetch failed: ${e}`)
    }
  }

  clear(): void {
    this.levels.clear()
    this.premarket.clear()
    this.avgVol.clear()
  }
}
