import type { Bar } from './indicators.js'

interface AlpacaBarRaw { t: string; v: number }

/** Caches real SIP volume from Alpaca's data API and overlays it onto
 *  IEX-derived bars before they reach the strategy rules. */
export class SipVolumeCache {
  // symbol → barTimestampMs → sipVolume
  private readonly volumes = new Map<string, Map<number, number>>()

  ingest(symbol: string, alpacaBars: AlpacaBarRaw[]): void {
    const m = new Map<number, number>()
    for (const b of alpacaBars) {
      m.set(new Date(b.t).getTime(), b.v)
    }
    this.volumes.set(symbol.toUpperCase(), m)
  }

  /** Return a new bar array with IEX volume replaced by SIP volume where available. */
  overlay(symbol: string, bars: Bar[]): Bar[] {
    const m = this.volumes.get(symbol.toUpperCase())
    if (!m) return bars
    return bars.map((b) => {
      const sipVol = m.get(b.timestamp)
      return sipVol !== undefined ? { ...b, volume: sipVol } : b
    })
  }
}
