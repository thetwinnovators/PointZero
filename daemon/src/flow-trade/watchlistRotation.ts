import type Database from 'better-sqlite3'

const ROTATION_MIN_TRADES        = 15
const ROTATION_WIN_RATE_THRESHOLD = 0.33   // below 2:1 R/R breakeven
const MAX_DAILY_SWAPS             = 2

// Liquid bench candidates not on the default watchlist.
// Ordered roughly by liquidity — first available entry is picked first.
export const BENCH_POOL = [
  'V',    'MA',   'GS',   'PYPL', 'LLY',
  'CVX',  'WMT',  'COST', 'ADBE', 'NOW',
  'PANW', 'SBUX', 'GE',   'CAT',  'LMT',
  'DDOG', 'TTD',  'OKTA', 'ZS',   'ABNB',
  'RDDT', 'DKNG', 'HIMS', 'RIVN', 'RBLX',
  'F',    'GM',   'SE',   'ACHR', 'JOBY',
  'NET',  'SNAP', 'DASH', 'NKE',  'BAC',
  'ABBV', 'IONQ', 'LUNR', 'WFC',  'NIO',
  'SOUN', 'U',    'LYFT', 'CMG',  'SPOT',
  'WBD',  'BABA', 'TSM',  'QCOM', 'HUT',
]

export interface RotationResult {
  removed: string
  added:   string
  reason:  string
}

/**
 * Rotate the watchlist at EOD: deactivate the worst-performing symbols
 * (≥15 trades, win rate below 33%) and activate bench candidates in
 * their place. Pins are never rotated out.
 */
export function rotateWatchlist(db: Database.Database): RotationResult[] {
  // Per-symbol closed-trade win rate, worst first
  const perfs = db.prepare(`
    SELECT symbol,
      COUNT(*)                                                        AS trades,
      SUM(CASE WHEN pnl > 0 THEN 1 ELSE 0 END)                      AS wins
    FROM positions
    WHERE status NOT IN ('open') AND pnl IS NOT NULL
    GROUP BY symbol
    HAVING COUNT(*) >= ?
    ORDER BY
      CAST(SUM(CASE WHEN pnl > 0 THEN 1 ELSE 0 END) AS REAL) / COUNT(*) ASC
  `).all(ROTATION_MIN_TRADES) as Array<{ symbol: string; trades: number; wins: number }>

  const eligible = new Set(
    (db.prepare('SELECT symbol FROM watchlist WHERE active = 1 AND pinned = 0')
       .all() as { symbol: string }[]).map(s => s.symbol),
  )

  const toRemove = perfs
    .filter(p => (p.wins / p.trades) < ROTATION_WIN_RATE_THRESHOLD && eligible.has(p.symbol))
    .slice(0, MAX_DAILY_SWAPS)

  if (toRemove.length === 0) return []

  const currentlyActive = new Set(
    (db.prepare('SELECT symbol FROM watchlist WHERE active = 1')
       .all() as { symbol: string }[]).map(s => s.symbol),
  )
  const available = BENCH_POOL.filter(s => !currentlyActive.has(s))
  if (available.length === 0) return []

  // Prefer symbols with no prior trade history (fresh trial), then best win rate
  const priorWinRate = new Map<string, number>()
  for (const sym of available) {
    const row = db.prepare(`
      SELECT COUNT(*) AS t, SUM(CASE WHEN pnl > 0 THEN 1 ELSE 0 END) AS w
      FROM positions WHERE symbol = ? AND status NOT IN ('open') AND pnl IS NOT NULL
    `).get(sym) as { t: number; w: number } | undefined
    if (row && row.t > 0) priorWinRate.set(sym, row.w / row.t)
  }
  const ranked = [...available].sort((a, b) => {
    const aKnown = priorWinRate.has(a), bKnown = priorWinRate.has(b)
    if (!aKnown && bKnown)  return -1
    if (aKnown  && !bKnown) return  1
    return (priorWinRate.get(b) ?? 0) - (priorWinRate.get(a) ?? 0)
  })

  const results: RotationResult[] = []
  const now = new Date().toISOString()

  for (let i = 0; i < Math.min(toRemove.length, ranked.length); i++) {
    const { symbol, trades, wins } = toRemove[i]!
    const add    = ranked[i]!
    const winPct = ((wins / trades) * 100).toFixed(0)

    db.prepare('UPDATE watchlist SET active = 0 WHERE symbol = ?').run(symbol)
    db.prepare(`
      INSERT INTO watchlist (symbol, active, pinned, added_at)
      VALUES (?, 1, 0, ?)
      ON CONFLICT(symbol) DO UPDATE SET active = 1, added_at = ?
    `).run(add, now, now)

    const reason = `${wins}/${trades} wins (${winPct}%) below ${(ROTATION_WIN_RATE_THRESHOLD * 100).toFixed(0)}% threshold`
    console.log(`[watchlist] Rotated ${symbol} → ${add}: ${reason}`)
    results.push({ removed: symbol, added: add, reason })
  }

  return results
}
