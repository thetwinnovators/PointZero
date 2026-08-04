/**
 * Watchlist swap proposals — advisory only.
 *
 * The market-data feed caps the watchlist at 30 symbols, so every symbol
 * occupies a seat that another could use. This module decides when a seat is
 * being WASTED and which challenger deserves it. It proposes; it never
 * applies. Applying a swap is a separate, explicit human approval, because an
 * automatic watchlist rewrite could silently drop a symbol the operator is
 * deliberately watching.
 *
 * Deliberately conservative on the eviction side — the cost of wrongly
 * evicting (losing a symbol that was about to set up) is higher than the cost
 * of keeping a quiet one. An incumbent is only challenged when it has produced
 * NOTHING over a long window AND is trading below its own volume pace.
 */

export const SWAP_RULE = {
  /** Window over which an incumbent must have produced nothing. */
  lookbackDays:     14,
  /** Grace period after being added — a new symbol is never evicted. */
  minTenureDays:    7,
  /** Incumbent must be below its own 20-day volume pace to count as dormant. */
  maxDormantRelVol: 0.8,
  /** Never fire-hose the operator with proposals. */
  maxProposals:     3,
} as const

export interface WatchRow {
  symbol:   string
  added_at: string
  pinned:   number
}

export interface TapeRow {
  relVol:      number | null
  changePct:   number | null
  recommended: boolean
  reason:      string
}

export interface SwapProposal {
  remove: { symbol: string; reason: string; signals: number; shadows: number; relVol: number | null; changePct: number | null }
  add:    { symbol: string; reason: string; relVol: number | null; changePct: number | null }
}

export function proposeSwaps(params: {
  watch:      readonly WatchRow[]
  candidates: readonly string[]
  /** Symbols with an open position — never evictable (the exit manager needs their ticks). */
  held:       ReadonlySet<string>
  signals:    ReadonlyMap<string, number>
  shadows:    ReadonlyMap<string, number>
  scan:       Readonly<Record<string, TapeRow | undefined>>
  nowMs:      number
  rule?:      typeof SWAP_RULE
}): SwapProposal[] {
  const { watch, candidates, held, signals, shadows, scan, nowMs } = params
  const rule = params.rule ?? SWAP_RULE
  if (watch.length === 0) return []

  const onWatch = new Set(watch.map((w) => w.symbol))

  const dormant = watch
    .filter((w) => !w.pinned && !held.has(w.symbol))
    .filter((w) => {
      const added = Date.parse(w.added_at)
      return Number.isFinite(added) && nowMs - added >= rule.minTenureDays * 86_400_000
    })
    .map((w) => ({
      symbol:    w.symbol,
      signals:   signals.get(w.symbol) ?? 0,
      shadows:   shadows.get(w.symbol) ?? 0,
      relVol:    scan[w.symbol]?.relVol ?? null,
      changePct: scan[w.symbol]?.changePct ?? null,
    }))
    // No signals, no shadow trades, and quiet on the tape. All three, or the
    // seat keeps its occupant — a symbol with an unresolvable scan (relVol
    // null) is never evicted on missing data.
    .filter((d) => d.signals === 0 && d.shadows === 0 && d.relVol != null && d.relVol < rule.maxDormantRelVol)
    .sort((a, b) => (a.relVol ?? 9) - (b.relVol ?? 9))

  const incoming = candidates
    .filter((s) => !onWatch.has(s))
    .map((s) => ({ symbol: s, ...(scan[s] ?? { relVol: null, changePct: null, recommended: false, reason: '' }) }))
    .filter((c) => c.recommended)
    .sort((a, b) => (b.relVol ?? 0) - (a.relVol ?? 0))

  const out: SwapProposal[] = []
  const pairs = Math.min(dormant.length, incoming.length, rule.maxProposals)
  for (let i = 0; i < pairs; i++) {
    const o = dormant[i]!, n = incoming[i]!
    out.push({
      remove: {
        symbol:    o.symbol,
        reason:    `no signals and no shadow trades in ${rule.lookbackDays} days · ${o.relVol!.toFixed(1)}× volume pace today`,
        signals:   o.signals,
        shadows:   o.shadows,
        relVol:    o.relVol,
        changePct: o.changePct,
      },
      add: { symbol: n.symbol, reason: n.reason, relVol: n.relVol, changePct: n.changePct },
    })
  }
  return out
}
