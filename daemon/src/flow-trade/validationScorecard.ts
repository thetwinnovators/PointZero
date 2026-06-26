import type Database from 'better-sqlite3'
import type { SetupType, Regime, AutopilotTier, SymbolBucket } from './types.js'
import { symbolBucket } from './autopilotEligibility.js'

export interface ScorecardEntry {
  strategy:      SetupType
  symbol_bucket: SymbolBucket
  regime:        Regime
  version:       string
  sample_size:   number
  wins:          number
  losses:        number
  total_pnl:     number
  gross_wins:    number
  gross_losses:  number
  max_drawdown:  number
  status:        AutopilotTier
  updated_at:    string
  // Computed by SQL
  expectancy:    number
  profit_factor: number
}

export interface CompletedTrade {
  strategy:   SetupType
  symbol:     string
  regime:     Regime
  pnl:        number
  quantity:   number
  entryPrice: number
  stopLevel:  number
}

// Thresholds — mirrors autopilotEligibility.ts
const LTD  = { minSample: 20, minExpectancy: 0.10, maxDDPct: 0.15 }
const FULL  = { minSample: 50, minExpectancy: 0.15, maxDDPct: 0.12, minPF: 1.3 }

// Auto-disable: once a bucket has enough data and profit factor stays this low,
// the strategy is demonstrably losing in that bucket — pause it automatically
// so it stops draining the paper account while the other buckets build their track record.
const AUTO_DISABLE = { minSample: 10, maxPF: 0.70 }

// Modeled round-trip slippage. Alpaca paper fills are commission-free but
// real fills slip; the local sim fills at the exact entry price. Haircutting
// recorded P&L by a conservative 2¢/share round trip keeps the validation
// scorecard — the gate for autopilot promotion — honest about execution cost,
// per the v4 spec's "net expectancy after modeled fees and slippage".
const SLIPPAGE_PER_SHARE_ROUNDTRIP = 0.02

const WITH_COMPUTED = `
  CASE WHEN sample_size > 0 THEN total_pnl * 1.0 / sample_size ELSE 0 END AS expectancy,
  CASE WHEN gross_losses > 0 THEN gross_wins * 1.0 / gross_losses ELSE gross_wins END AS profit_factor
`

/**
 * SQLite-backed validation scorecard for per-strategy-symbol_bucket-regime combinations.
 *
 * Scorecard entries are promoted from shadow → limited → full automatically
 * as sample size and performance metrics improve.  Status can also be manually
 * set to 'disabled' to suppress auto-placement for a bad bucket.
 */
export class ValidationScorecard {
  constructor(private readonly db: Database.Database) {}

  /** Record a completed trade and refresh the tier status. */
  record(trade: CompletedTrade): void {
    const bucket    = symbolBucket(trade.symbol)
    // Net of modeled round-trip slippage so expectancy/PF reflect fill cost.
    const slippage  = Math.max(0, trade.quantity) * SLIPPAGE_PER_SHARE_ROUNDTRIP
    const netPnl    = Math.round((trade.pnl - slippage) * 100) / 100
    const isWin     = netPnl > 0
    const grossWin  = isWin         ? netPnl            : 0
    const grossLoss = !isWin        ? Math.abs(netPnl)  : 0
    // Use the stop distance as a proxy for max adverse excursion
    const mae       = Math.abs(trade.entryPrice - trade.stopLevel)

    this.db.prepare(`
      INSERT INTO scorecard (strategy, symbol_bucket, regime, version,
        sample_size, wins, losses, total_pnl, gross_wins, gross_losses, max_drawdown, updated_at)
      VALUES (?, ?, ?, 'v4',
        1, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(strategy, symbol_bucket, regime, version) DO UPDATE SET
        sample_size  = sample_size + 1,
        wins         = wins         + excluded.wins,
        losses       = losses       + excluded.losses,
        total_pnl    = total_pnl    + excluded.total_pnl,
        gross_wins   = gross_wins   + excluded.gross_wins,
        gross_losses = gross_losses + excluded.gross_losses,
        max_drawdown = MAX(max_drawdown, excluded.max_drawdown),
        updated_at   = excluded.updated_at
    `).run(
      trade.strategy, bucket, trade.regime,
      isWin ? 1 : 0, !isWin ? 1 : 0,
      netPnl, grossWin, grossLoss, mae,
      new Date().toISOString(),
    )

    this.refreshStatus(trade.strategy, bucket, trade.regime)
  }

  private refreshStatus(strategy: SetupType, bucket: SymbolBucket, regime: Regime): void {
    const entry = this.getEntry(strategy, bucket, regime)
    if (!entry || entry.status === 'disabled') return

    const ddPct = entry.gross_losses > 0 ? entry.max_drawdown / entry.gross_losses : 0

    // Auto-disable before promotion check: enough data + clearly unprofitable PF.
    if (entry.sample_size >= AUTO_DISABLE.minSample && entry.profit_factor < AUTO_DISABLE.maxPF) {
      this.db.prepare(
        `UPDATE scorecard SET status = 'disabled' WHERE strategy = ? AND symbol_bucket = ? AND regime = ? AND version = 'v4'`,
      ).run(strategy, bucket, regime)
      console.warn(
        `[scorecard] Auto-disabled ${strategy}/${bucket}/${regime} —` +
        ` PF ${entry.profit_factor.toFixed(2)} < ${AUTO_DISABLE.maxPF} after ${entry.sample_size} trades`,
      )
      return
    }

    let status: AutopilotTier = 'shadow'

    if (
      entry.sample_size   >= FULL.minSample &&
      entry.expectancy    >= FULL.minExpectancy &&
      ddPct               <= FULL.maxDDPct &&
      entry.profit_factor >= FULL.minPF
    ) {
      status = 'full'
    } else if (
      entry.sample_size >= LTD.minSample &&
      entry.expectancy  >= LTD.minExpectancy &&
      ddPct             <= LTD.maxDDPct
    ) {
      status = 'limited'
    }

    this.db.prepare(
      `UPDATE scorecard SET status = ? WHERE strategy = ? AND symbol_bucket = ? AND regime = ? AND version = 'v4'`,
    ).run(status, strategy, bucket, regime)
  }

  /** Re-run the promotion/auto-disable check on every existing entry.
   *  Call once at startup so historical data takes effect without waiting
   *  for the next trade on each bucket. */
  recomputeAllStatuses(): void {
    const entries = this.getAllEntries()
    for (const e of entries) {
      if (e.status !== 'disabled') {
        this.refreshStatus(e.strategy, e.symbol_bucket as SymbolBucket, e.regime)
      }
    }
  }

  getEntry(strategy: SetupType, bucket: SymbolBucket, regime: Regime): ScorecardEntry | null {
    return (this.db.prepare(
      `SELECT *, ${WITH_COMPUTED} FROM scorecard WHERE strategy = ? AND symbol_bucket = ? AND regime = ? AND version = 'v4'`,
    ).get(strategy, bucket, regime) as ScorecardEntry | undefined) ?? null
  }

  getEntryForSymbol(strategy: SetupType, symbol: string, regime: Regime): ScorecardEntry | null {
    return this.getEntry(strategy, symbolBucket(symbol), regime)
  }

  getAllEntries(): ScorecardEntry[] {
    return this.db.prepare(
      `SELECT *, ${WITH_COMPUTED} FROM scorecard WHERE version = 'v4' ORDER BY strategy, symbol_bucket, regime`,
    ).all() as ScorecardEntry[]
  }

  /** Manual override — set a bucket to a specific status. */
  setStatus(strategy: SetupType, bucket: SymbolBucket, regime: Regime, status: AutopilotTier): void {
    this.db.prepare(
      `UPDATE scorecard SET status = ? WHERE strategy = ? AND symbol_bucket = ? AND regime = ? AND version = 'v4'`,
    ).run(status, strategy, bucket, regime)
  }
}
