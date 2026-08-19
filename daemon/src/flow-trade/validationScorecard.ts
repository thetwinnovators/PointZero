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
  // v5 R-multiple tracking
  total_r:       number
  gross_win_r:   number
  gross_loss_r:  number
  peak_r:        number
  max_dd_r:      number
  // Computed by SQL
  expectancy:    number
  profit_factor: number
  expectancy_r:  number
  profit_factor_r: number
}

export interface CompletedTrade {
  strategy:   SetupType
  symbol:     string
  regime:     Regime
  /** TOTAL net trade P&L including any partial-scale leg. */
  pnl:        number
  /** Share count at open (initial quantity) — R denominator and slippage basis. */
  quantity:   number
  entryPrice: number
  stopLevel:  number
}

// v4 dollar thresholds — mirrors autopilotEligibility.ts
const LTD  = { minSample: 20, minExpectancy: 0.10, maxDDPct: 0.15 }
const FULL = { minSample: 50, minExpectancy: 0.15, maxDDPct: 0.12, minPF: 1.3 }

// v5 R-multiple thresholds. Expectancy is in R per trade; drawdown is the max
// peak-to-trough drop of the cumulative-R curve — dimensionally consistent,
// unlike v4's per-share-distance ÷ cumulative-dollars ratio.
/** Trades the drawdown gate looks back over. Long enough that one bad run
 *  still counts, short enough that a lane can trade its way clear. */
export const DD_WINDOW = 50
/** Logged trades required before the window replaces the all-time figure.
 *  Below this the window would understate drawdown on thin evidence. */
export const MIN_WINDOW_TRADES = 20

/**
 * Standard deviation of a single trade's R, measured across 1,175 closed
 * shadow trades on this install (mean 0.052R, sd 1.594R). Re-derive it if the
 * strategy mix or sizing changes materially — every sample-size calculation
 * below is downstream of this number.
 */
export const SYSTEM_R_SD = 1.594
/** Trades across ALL lanes before the aggregate edge is treated as established
 *  (~84% confidence at the measured signal-to-noise). */
export const AGGREGATE_MIN_SAMPLE = 900
/** And the confidence the aggregate must show, in standard errors. */
export const AGGREGATE_MIN_T = 1.0
/** Trades in one lane before a losing record can take its tier away. Low,
 *  because disproving a lane is much cheaper than proving one. */
export const LANE_DISQUALIFY_MIN_SAMPLE = 8
/** Standard errors below zero that count as losing rather than unlucky. */
export const LANE_DISQUALIFY_K = 1.0

// maxDDR raised from 5 to 14. Bootstrapping 20,000 windows from this engine's
// own realised R distribution: over 50 trades the MEDIAN drawdown is 10.06R and
// a 5R ceiling is breached in 96% of windows. A bar that rejects 96% of normal
// behaviour carries no information — it is a wall, not a filter. 14R is the
// 75th percentile, so it flags the worst quarter of windows: genuine outliers.
const LTD_V5  = { minSample: 20, minExpectancyR: 0.05, maxDDR: 14 }
const FULL_V5 = { minSample: 50, minExpectancyR: 0.10, maxDDR: 11, minPF: 1.3 }

// Auto-disable: once a bucket has enough data and profit factor stays this low,
// the strategy is demonstrably losing in that bucket — pause it automatically
// so it stops draining the paper account while the other buckets build their track record.
const AUTO_DISABLE = { minSample: 10, maxPF: 0.70 }

// Modeled round-trip slippage. Alpaca paper fills are commission-free but
// real fills slip; the local sim fills at the exact entry price. Haircutting
// recorded P&L by a conservative 2¢/share round trip keeps the validation
// scorecard — the gate for autopilot promotion — honest about execution cost.
const SLIPPAGE_PER_SHARE_ROUNDTRIP = 0.02

const WITH_COMPUTED = `
  CASE WHEN sample_size > 0 THEN total_pnl * 1.0 / sample_size ELSE 0 END AS expectancy,
  CASE WHEN gross_losses > 0 THEN gross_wins * 1.0 / gross_losses ELSE gross_wins END AS profit_factor,
  CASE WHEN sample_size > 0 THEN total_r * 1.0 / sample_size ELSE 0 END AS expectancy_r,
  CASE WHEN gross_loss_r > 0 THEN gross_win_r * 1.0 / gross_loss_r ELSE gross_win_r END AS profit_factor_r
`

/**
 * SQLite-backed validation scorecard for per-strategy-symbol_bucket-regime combinations.
 *
 * Every completed trade records to BOTH versions during the v4→v5 transition:
 *   v4 — legacy dollar-expectancy rows (existing history keeps accumulating)
 *   v5 — R-multiple rows (expectancy in R, drawdown on the cumulative-R curve)
 * Eligibility prefers a bucket's v5 row once it has ≥ LTD_V5.minSample samples,
 * else falls back to v4 — so no bucket loses its earned tier at the cutover.
 */
export class ValidationScorecard {
  constructor(private readonly db: Database.Database) {}

  /** Record a completed trade to both scorecard versions and refresh tiers. */
  record(trade: CompletedTrade): void {
    const bucket    = symbolBucket(trade.symbol)
    // Net of modeled round-trip slippage so expectancy/PF reflect fill cost.
    const slippage  = Math.max(0, trade.quantity) * SLIPPAGE_PER_SHARE_ROUNDTRIP
    const netPnl    = Math.round((trade.pnl - slippage) * 100) / 100
    const isWin     = netPnl > 0
    const grossWin  = isWin  ? netPnl           : 0
    const grossLoss = !isWin ? Math.abs(netPnl) : 0
    // v4 legacy: stop distance as a per-share MAE proxy
    const stopDist  = Math.abs(trade.entryPrice - trade.stopLevel)
    // v5: R-multiple — net P&L over the dollar risk at entry
    const riskDollars = Math.max(0, trade.quantity) * stopDist
    const r           = riskDollars > 0 ? Math.round((netPnl / riskDollars) * 1000) / 1000 : 0

    const now = new Date().toISOString()
    const upsert = this.db.prepare(`
      INSERT INTO scorecard (strategy, symbol_bucket, regime, version,
        sample_size, wins, losses, total_pnl, gross_wins, gross_losses, max_drawdown,
        total_r, gross_win_r, gross_loss_r, updated_at)
      VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(strategy, symbol_bucket, regime, version) DO UPDATE SET
        sample_size  = sample_size + 1,
        wins         = wins         + excluded.wins,
        losses       = losses       + excluded.losses,
        total_pnl    = total_pnl    + excluded.total_pnl,
        gross_wins   = gross_wins   + excluded.gross_wins,
        gross_losses = gross_losses + excluded.gross_losses,
        max_drawdown = MAX(max_drawdown, excluded.max_drawdown),
        total_r      = total_r      + excluded.total_r,
        gross_win_r  = gross_win_r  + excluded.gross_win_r,
        gross_loss_r = gross_loss_r + excluded.gross_loss_r,
        updated_at   = excluded.updated_at
    `)
    for (const version of ['v4', 'v5'] as const) {
      upsert.run(
        trade.strategy, bucket, trade.regime, version,
        isWin ? 1 : 0, !isWin ? 1 : 0,
        netPnl, grossWin, grossLoss, stopDist,
        r, Math.max(r, 0), Math.max(-r, 0),
        now,
      )
    }

    // Same call, same population: the window and the sample/expectancy gates
    // now judge exactly the same set of trades.
    this.db.prepare(
      `INSERT INTO scorecard_trades (strategy, symbol_bucket, regime, r, recorded_at) VALUES (?, ?, ?, ?, ?)`,
    ).run(trade.strategy, bucket, trade.regime, r, now)

    // v5 drawdown: track the cumulative-R peak and the worst drop from it.
    const row = this.db.prepare(
      `SELECT total_r, peak_r, max_dd_r FROM scorecard WHERE strategy = ? AND symbol_bucket = ? AND regime = ? AND version = 'v5'`,
    ).get(trade.strategy, bucket, trade.regime) as { total_r: number; peak_r: number; max_dd_r: number } | undefined
    if (row) {
      const peak = Math.max(row.peak_r ?? 0, row.total_r)
      const dd   = Math.max(row.max_dd_r ?? 0, peak - row.total_r)
      this.db.prepare(
        `UPDATE scorecard SET peak_r = ?, max_dd_r = ? WHERE strategy = ? AND symbol_bucket = ? AND regime = ? AND version = 'v5'`,
      ).run(peak, dd, trade.strategy, bucket, trade.regime)
    }

    this.refreshStatus(trade.strategy, bucket, trade.regime, 'v4')
    this.refreshStatus(trade.strategy, bucket, trade.regime, 'v5')
  }

  private refreshStatus(strategy: SetupType, bucket: SymbolBucket, regime: Regime, version: 'v4' | 'v5'): void {
    const entry = this.getVersionEntry(strategy, bucket, regime, version)
    if (!entry || entry.status === 'disabled') return

    const pf = version === 'v5' ? entry.profit_factor_r : entry.profit_factor

    // Auto-disable before promotion check: enough data + clearly unprofitable PF.
    if (entry.sample_size >= AUTO_DISABLE.minSample && pf < AUTO_DISABLE.maxPF) {
      this.db.prepare(
        `UPDATE scorecard SET status = 'disabled' WHERE strategy = ? AND symbol_bucket = ? AND regime = ? AND version = ?`,
      ).run(strategy, bucket, regime, version)
      console.warn(
        `[scorecard] Auto-disabled ${strategy}/${bucket}/${regime} (${version}) —` +
        ` PF ${pf.toFixed(2)} < ${AUTO_DISABLE.maxPF} after ${entry.sample_size} trades`,
      )
      return
    }

    let status: AutopilotTier = 'shadow'

    if (version === 'v5') {
      if (
        entry.sample_size     >= FULL_V5.minSample &&
        entry.expectancy_r    >= FULL_V5.minExpectancyR &&
        entry.max_dd_r        <= FULL_V5.maxDDR &&
        entry.profit_factor_r >= FULL_V5.minPF
      ) {
        status = 'full'
      } else if (
        entry.sample_size  >= LTD_V5.minSample &&
        entry.expectancy_r >= LTD_V5.minExpectancyR &&
        entry.max_dd_r     <= LTD_V5.maxDDR
      ) {
        status = 'limited'
      }
    } else {
      const ddPct = entry.gross_losses > 0 ? entry.max_drawdown / entry.gross_losses : 0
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
    }

    this.db.prepare(
      `UPDATE scorecard SET status = ? WHERE strategy = ? AND symbol_bucket = ? AND regime = ? AND version = ?`,
    ).run(status, strategy, bucket, regime, version)
  }

  /** Re-run the promotion/auto-disable check on every existing entry.
   *  Call once at startup so historical data takes effect without waiting
   *  for the next trade on each bucket. */
  recomputeAllStatuses(): void {
    const entries = this.db.prepare(
      `SELECT *, ${WITH_COMPUTED} FROM scorecard WHERE version IN ('v4','v5')`,
    ).all() as ScorecardEntry[]
    for (const e of entries) {
      if (e.status !== 'disabled') {
        this.refreshStatus(e.strategy, e.symbol_bucket as SymbolBucket, e.regime, e.version as 'v4' | 'v5')
      }
    }
  }

  private getVersionEntry(strategy: SetupType, bucket: SymbolBucket, regime: Regime, version: string): ScorecardEntry | null {
    return (this.db.prepare(
      `SELECT *, ${WITH_COMPUTED} FROM scorecard WHERE strategy = ? AND symbol_bucket = ? AND regime = ? AND version = ?`,
    ).get(strategy, bucket, regime, version) as ScorecardEntry | undefined) ?? null
  }

  /** Eligibility entry for a bucket: the v5 (R-multiple) row once it has a
   *  meaningful sample, else the legacy v4 row — so existing promotions carry
   *  through the cutover with no cliff. */
  getEntry(strategy: SetupType, bucket: SymbolBucket, regime: Regime): ScorecardEntry | null {
    const v5 = this.getVersionEntry(strategy, bucket, regime, 'v5')
    if (v5 && v5.sample_size >= LTD_V5.minSample) return v5
    return this.getVersionEntry(strategy, bucket, regime, 'v4') ?? v5
  }

  getEntryForSymbol(strategy: SetupType, symbol: string, regime: Regime): ScorecardEntry | null {
    return this.getEntry(strategy, symbolBucket(symbol), regime)
  }

  /** All rows for one version (default legacy v4 — the shape the UI reads). */
  getAllEntries(version: 'v4' | 'v5' = 'v4'): ScorecardEntry[] {
    return this.db.prepare(
      `SELECT *, ${WITH_COMPUTED} FROM scorecard WHERE version = ? ORDER BY strategy, symbol_bucket, regime`,
    ).all(version) as ScorecardEntry[]
  }

  /** Version-preferred entry per (strategy, bucket, regime) combo — the exact
   *  rows eligibility acts on: v5 once it has a meaningful R sample, else v4.
   *  The ML Progress page renders these so the display can never drift from
   *  the tiers the engine actually enforces. Each row carries its `version`. */

  /**
   * Max drawdown in R over a lane's most recent trades, rather than for all
   * time.
   *
   * The stored max_dd_r is a high-water mark — Math.max(existing, peak - total)
   * — so it only ever rises. As a *gate* that made the ladder a one-way door:
   * a lane whose drawdown once passed the ceiling could never qualify again,
   * however well it traded afterwards. On this install that permanently locked
   * out the best-performing setup on the board, profitable over 43 trades and
   * already past the sample and expectancy gates.
   *
   * A window fixes the direction without weakening the bar: the ceiling is
   * unchanged, it is simply measured over recent behaviour. This matches how
   * benched patterns and trading hours already earn their way back elsewhere in
   * the engine; the drawdown gate was the only one with no path.
   *
   * All-time max_dd_r is still stored and still shown — it is the honest record
   * of what a lane has done. It just no longer decides eligibility forever.
   */
  getWindowedDrawdownR(strategy: string, bucket: SymbolBucket, regime: string, window = DD_WINDOW): {
    value: number; windowed: boolean; logged: number
  } {
    const rows = this.db.prepare(`
      SELECT r FROM scorecard_trades
       WHERE strategy = ? AND symbol_bucket = ? AND regime = ?
       ORDER BY id DESC LIMIT ?
    `).all(strategy, bucket, regime, window) as Array<{ r: number }>

    // Too little logged history to judge on. Falling back to the all-time
    // figure is the conservative direction: a window over three trades would
    // understate drawdown and could promote a lane on almost no evidence. The
    // log starts empty and fills as trades close, so this resolves itself.
    if (rows.length < MIN_WINDOW_TRADES) {
      const row = this.db.prepare(
        `SELECT max_dd_r FROM scorecard WHERE strategy = ? AND symbol_bucket = ? AND regime = ? AND version = 'v5'`,
      ).get(strategy, bucket, regime) as { max_dd_r: number | null } | undefined
      return { value: Math.round((row?.max_dd_r ?? 0) * 100) / 100, windowed: false, logged: rows.length }
    }

    let cum = 0, peak = 0, maxDd = 0
    for (const t of [...rows].reverse()) {          // oldest → newest
      cum += t.r
      peak = Math.max(peak, cum)
      maxDd = Math.max(maxDd, peak - cum)
    }
    return { value: Math.round(maxDd * 100) / 100, windowed: true, logged: rows.length }
  }


  /**
   * The whole system's edge, as opposed to any one lane's.
   *
   * Measured on this install: R has a standard deviation of ~1.59 against a
   * mean of ~0.052 — a signal-to-noise ratio near 1:30. Establishing that a
   * SINGLE lane's edge is real therefore needs roughly 933 trades in that lane
   * for even 84% confidence. At the 20-trade sample the ladder asked for, an
   * average lane passed the expectancy bar 48% of the time: a coin flip. Any
   * lane promoted on that evidence was promoted by luck.
   *
   * The aggregate is a different matter. Across every lane there are enough
   * trades for the mean to mean something, which is why promotion now starts
   * here and the per-lane gates only take tiers away.
   */
  getAggregateEdge(): {
    samples: number; totalR: number; meanR: number
    standardError: number; tStat: number; qualifies: boolean
    minSample: number
  } {
    const row = this.db.prepare(
      `SELECT COALESCE(SUM(sample_size), 0) AS n, COALESCE(SUM(total_r), 0) AS r
         FROM scorecard WHERE version = 'v5'`,
    ).get() as { n: number; r: number }

    const samples = row.n ?? 0
    const totalR  = row.r ?? 0
    const meanR   = samples > 0 ? totalR / samples : 0
    const se      = samples > 0 ? SYSTEM_R_SD / Math.sqrt(samples) : Infinity
    const tStat   = se > 0 && Number.isFinite(se) ? meanR / se : 0
    return {
      samples,
      totalR: Math.round(totalR * 100) / 100,
      meanR: Math.round(meanR * 1000) / 1000,
      standardError: Math.round(se * 1000) / 1000,
      tStat: Math.round(tStat * 100) / 100,
      // Both a floor on evidence and a floor on confidence: a large sample
      // averaging zero is not an edge.
      qualifies: samples >= AGGREGATE_MIN_SAMPLE && tStat >= AGGREGATE_MIN_T,
      minSample: AGGREGATE_MIN_SAMPLE,
    }
  }

  /**
   * Is this lane's record bad enough to take the aggregate's permission away?
   *
   * Proving a lane is GOOD needs ~933 trades. Proving one is BAD needs far
   * fewer, because a clearly negative mean shows up against the noise much
   * sooner — so the gates are asked the question they can actually answer.
   */
  isLaneDisqualified(entry: { sample_size: number; expectancy_r: number; max_dd_r: number }): string | null {
    if (entry.max_dd_r > LTD_V5.maxDDR) {
      return `Drawdown ${entry.max_dd_r.toFixed(1)}R over the recent window exceeds the ${LTD_V5.maxDDR}R ceiling`
    }
    if (entry.sample_size >= LANE_DISQUALIFY_MIN_SAMPLE) {
      // Negative by more than one standard error — about 84% confident the
      // lane is genuinely losing, not merely unlucky.
      const se = SYSTEM_R_SD / Math.sqrt(entry.sample_size)
      if (entry.expectancy_r < -se * LANE_DISQUALIFY_K) {
        return `Expectancy ${entry.expectancy_r.toFixed(3)}R over ${entry.sample_size} trades is losing beyond noise`
      }
    }
    return null
  }

  getEffectiveEntries(): ScorecardEntry[] {
    const all = this.db.prepare(
      `SELECT *, ${WITH_COMPUTED} FROM scorecard WHERE version IN ('v4','v5') ORDER BY strategy, symbol_bucket, regime`,
    ).all() as ScorecardEntry[]
    const byKey = new Map<string, { v4?: ScorecardEntry; v5?: ScorecardEntry }>()
    for (const e of all) {
      const k = `${e.strategy}|${e.symbol_bucket}|${e.regime}`
      const slot = byKey.get(k) ?? {}
      if (e.version === 'v5') slot.v5 = e
      else slot.v4 = e
      byKey.set(k, slot)
    }
    const out: ScorecardEntry[] = []
    for (const { v4, v5 } of byKey.values()) {
      const pick = (v5 && v5.sample_size >= LTD_V5.minSample) ? v5 : (v4 ?? v5)
      if (!pick) continue
      // Eligibility reads max_dd_r from this entry, so the windowed value is
      // substituted here rather than at each call site — one place to change,
      // and no way for the gate to disagree with what the UI shows.
      const dd = this.getWindowedDrawdownR(pick.strategy, pick.symbol_bucket as SymbolBucket, pick.regime)
      out.push({ ...pick, max_dd_r: dd.value } as ScorecardEntry)
    }
    return out
  }

  /** How close each combo is to earning real capital back — computed with the
   *  SAME gate constants refreshStatus enforces, so any page showing this can
   *  never disagree with eligibility. v5 (R-ledger) rows only: that is the
   *  ladder new-era qualification runs on. A disabled combo reports its gates
   *  too, but `manualReenableRequired` is the honest headline — auto-disable
   *  is sticky by design and promotion math never runs on it. */
  getQualificationProgress(): Array<{
    strategy: string; bucket: string; regime: string; status: string
    samples: number; expectancyR: number; maxDdR: number
    /** All-time high-water mark — the honest record, no longer the gate. */
    maxDdRAllTime: number
    /** Trades the drawdown gate looks back over. */
    ddWindow: number
    /** Logged trades needed before the window replaces the all-time figure. */
    ddWindowMin: number
    /** True when the figure is the window; false when all-time is standing in. */
    ddWindowed: boolean
    /** Trades logged for this lane so far. */
    ddLogged: number
    gate: { minSample: number; minExpectancyR: number; maxDDR: number }
    gates: { samples: boolean; expectancy: boolean; drawdown: boolean }
    manualReenableRequired: boolean
  }> {
    const rows = this.db.prepare(
      `SELECT strategy, symbol_bucket, regime, status, sample_size, total_r, max_dd_r FROM scorecard WHERE version = 'v5'`,
    ).all() as Array<{ strategy: string; symbol_bucket: string; regime: string; status: string; sample_size: number; total_r: number; max_dd_r: number | null }>
    return rows.map((e) => {
      const expectancyR = e.sample_size > 0 ? e.total_r / e.sample_size : 0
      const dd = this.getWindowedDrawdownR(e.strategy, e.symbol_bucket as SymbolBucket, e.regime)
      return {
        strategy: e.strategy, bucket: e.symbol_bucket, regime: e.regime, status: e.status,
        samples:     e.sample_size,
        expectancyR: Math.round(expectancyR * 1000) / 1000,
        maxDdR:      dd.value,
        // Kept visible: the all-time figure is the honest record of what this
        // lane has done, even though it no longer gates forever.
        maxDdRAllTime: Math.round((e.max_dd_r ?? 0) * 100) / 100,
        ddWindow:    DD_WINDOW,
        ddWindowMin: MIN_WINDOW_TRADES,
        /** False while the lane has too little logged history and the all-time
         *  figure is standing in — so the UI can say which it is showing. */
        ddWindowed:  dd.windowed,
        ddLogged:    dd.logged,
        gate:        { ...LTD_V5 },
        gates: {
          samples:    e.sample_size >= LTD_V5.minSample,
          expectancy: expectancyR >= LTD_V5.minExpectancyR,
          drawdown:   dd.value <= LTD_V5.maxDDR,
        },
        manualReenableRequired: e.status === 'disabled',
      }
    })
  }

  /** Manual override — set a bucket to a specific status (both versions, so the
   *  override survives the v4→v5 eligibility preference). */
  setStatus(strategy: SetupType, bucket: SymbolBucket, regime: Regime, status: AutopilotTier): void {
    this.db.prepare(
      `UPDATE scorecard SET status = ? WHERE strategy = ? AND symbol_bucket = ? AND regime = ? AND version IN ('v4','v5')`,
    ).run(status, strategy, bucket, regime)
  }
}
