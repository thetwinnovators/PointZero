import type { Bar } from './indicators.js'

interface BarRaw { t: string; v: number }

/** Caches SIP volume from the Massive aggs endpoint and overlays it onto
 *  scanner bars before they reach the strategy rules. */
export class SipVolumeCache {
  // symbol → barTimestampMs → sipVolume
  private readonly volumes = new Map<string, Map<number, number>>()

  ingest(symbol: string, bars: BarRaw[]): void {
    const m = new Map<number, number>()
    for (const b of bars) {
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
