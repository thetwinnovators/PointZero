import type Database from 'better-sqlite3'
import type { DailyRisk } from './types.js'
import { getTradeDateNY } from './marketTime.js'

const CONSEC_LOSS_LIMIT = 3

/** Trade-cost model for net P&L (PRD §2.3.2). Alpaca paper trading charges no
 *  commission; regulatory fees at this size are fractions of a cent. Slippage
 *  is the honest unknown — a 1¢/share allowance on the exit leg keeps
 *  "current R" from flattering a position by its last printed tick. */
export const TRADE_COSTS = { commissionPerShare: 0, slippagePerShare: 0.01 }

/** Current R-multiple of an open position, NET of the cost model:
 *  (unrealized on remaining qty + banked partial P&L − exit costs) ÷ R_dollars,
 *  where R_dollars is the risk taken at entry (initial size × stop distance).
 *  Null when the stop distance is degenerate. */
export function currentRNet(
  p: { direction: string; entry_price: number; stop_level: number; quantity: number; initial_quantity?: number | null; partial_pnl?: number | null },
  price: number,
  costs = TRADE_COSTS,
): number | null {
  const qty0 = p.initial_quantity ?? p.quantity
  const rDollars = Math.abs(p.entry_price - p.stop_level) * qty0
  if (!(rDollars > 0) || !(price > 0)) return null
  const isLong = p.direction === 'long'
  const gross  = (isLong ? price - p.entry_price : p.entry_price - price) * p.quantity + Number(p.partial_pnl ?? 0)
  const net    = gross - (costs.commissionPerShare + costs.slippagePerShare) * p.quantity
  return net / rDollars
}

/** Softer tier under the 3-loss daily halt: two straight losing REAL trades
 *  pause new real entries for 15 minutes (shadows keep learning). A losing
 *  streak often means the tape shifted before the regime classifier caught
 *  up — the pause forces re-evaluation instead of revenge-speed re-entry. */
export const LOSS_COOLDOWN = { losses: 2, pauseMinutes: 15 }

/** Given today's closed REAL trades MOST RECENT FIRST, returns the epoch-ms
 *  when the cooldown ends, or null when none applies. A win or scratch at the
 *  head of the list breaks the streak; a third loss slides the window. */
export function lossCooldownUntil(
  recentClosed: ReadonlyArray<{ pnl: number; closedAtMs: number }>,
  rule = LOSS_COOLDOWN,
): number | null {
  if (recentClosed.length < rule.losses) return null
  const streak = recentClosed.slice(0, rule.losses)
  if (!streak.every((t) => t.pnl < 0)) return null
  return streak[0]!.closedAtMs + rule.pauseMinutes * 60_000
}

interface RiskConfig {
  maxPositions:    number  // hard cap on concurrent open positions
  dailyLossPct:    number  // fraction of equity (0.02 = 2%)
  riskPerTradePct: number  // fraction of equity risked per trade (0.01 = 1%)
  /** Daily loss cap expressed in R (multiples of one trade's risk budget).
   *  The breaker trips at whichever line is closer: the %-of-equity cap or
   *  maxDailyLossR × (equity × riskPerTradePct). PRD §2.4.2. */
  maxDailyLossR:   number
  /** Max REAL trades opened per day (PRD §2.5); shadows are never counted. */
  maxTradesPerDay: number
}

const DEFAULT_CONFIG: RiskConfig = {
  maxPositions:    3,
  dailyLossPct:    0.02,
  riskPerTradePct: 0.005,
  maxDailyLossR:   3,
  maxTradesPerDay: 10,
}

/** Hard cap on any single position's notional as a fraction of equity. Keeps a
 *  tight stop on an expensive symbol from sizing into an oversized position.
 *  Stop-distance sizing is blind to GAP risk — a 56¢ stop on $738 SPY sized
 *  $19k of notional against $15 of stop-risk (2026-07-24), and when the exit
 *  machinery failed, a weekend gap cost ~30× the intended risk. 10% bounds
 *  what a jumped stop can do. */
const MAX_NOTIONAL_PCT = 0.10

/** Hard cap on TOTAL open notional across every position. Bounds the
 *  simultaneous-gap scenario (all stops jumped at once): at 30% gross, a 1%
 *  adverse gap costs ≤ 0.3% of equity no matter how many positions are on. */
const MAX_GROSS_NOTIONAL_PCT = 0.30

export class RiskEngine {
  private config: RiskConfig = { ...DEFAULT_CONFIG }

  constructor(private readonly db: Database.Database) {}

  updateConfig(patch: Partial<RiskConfig>): void {
    this.config = { ...this.config, ...patch }
  }

  private ensureToday(): DailyRisk {
    const date = getTradeDateNY()
    let row = this.db.prepare('SELECT * FROM daily_risk WHERE trade_date = ?').get(date) as DailyRisk | undefined
    if (!row) {
      this.db.prepare(
        'INSERT INTO daily_risk (trade_date, realized_pnl, open_position_count, blocked, consecutive_losses) VALUES (?, 0, 0, 0, 0)',
      ).run(date)
      row = this.db.prepare('SELECT * FROM daily_risk WHERE trade_date = ?').get(date) as DailyRisk
    }
    return row
  }

  canOpenSignal(accountBalance: number): { allowed: boolean; reason?: string } {
    const today = this.ensureToday()
    if (today.blocked) return { allowed: false, reason: 'Daily loss limit reached (Risk_Lock)' }
    if (today.open_position_count >= this.config.maxPositions) return { allowed: false, reason: 'Max positions reached' }
    if (this.realTradesToday() >= this.config.maxTradesPerDay) {
      return { allowed: false, reason: `Max trades per day reached (${this.config.maxTradesPerDay})` }
    }
    if (today.realized_pnl <= -this.dailyLossLimit(accountBalance)) {
      this.setBlocked(true)
      return { allowed: false, reason: 'Daily loss limit reached (Risk_Lock)' }
    }
    return { allowed: true }
  }

  /** REAL positions opened today (NY trade date embedded in opened_at as UTC —
   *  identical calendar date throughout the 9:30–16:00 session). Shadows live
   *  in their own table and are never counted. */
  realTradesToday(): number {
    const row = this.db.prepare(
      "SELECT COUNT(*) AS n FROM positions WHERE date(opened_at) = date('now')",
    ).get() as { n: number }
    return row.n
  }

  /** Dollar loss that trips the daily breaker: the closer of the %-of-equity
   *  cap and the R-based cap (maxDailyLossR × one trade's risk budget), both
   *  computed on equity captured at the daily reset so the line is stable
   *  through the session. Falls back to live balance before the first
   *  snapshot of the day exists. */
  dailyLossLimit(accountBalance: number): number {
    const base    = this.ensureToday().equity_open ?? accountBalance
    const pctCap  = base * this.config.dailyLossPct
    const rCap    = base * this.config.riskPerTradePct * this.config.maxDailyLossR
    return Math.min(pctCap, rCap)
  }

  /** One R in dollars: the configured per-trade risk on today's equity base. */
  perTradeRiskDollars(accountBalance: number): number {
    const base = this.ensureToday().equity_open ?? accountBalance
    return base * this.config.riskPerTradePct
  }

  maxDailyLossRConfigured(): number { return this.config.maxDailyLossR }
  maxTradesPerDayConfigured(): number { return this.config.maxTradesPerDay }

  /** Record the equity base for today's daily-loss limit. COALESCE keeps the
   *  earliest snapshot of the day (a mid-session daemon restart must not move
   *  the breaker line). */
  setEquityOpen(equity: number): void {
    if (!(equity > 0)) return
    this.ensureToday()
    this.db.prepare(
      'UPDATE daily_risk SET equity_open = COALESCE(equity_open, ?) WHERE trade_date = ?',
    ).run(equity, getTradeDateNY())
  }

  setBlocked(blocked: boolean): void {
    this.db.prepare('UPDATE daily_risk SET blocked = ? WHERE trade_date = ?')
      .run(blocked ? 1 : 0, getTradeDateNY())
  }

  resetBreaker(): void {
    this.db.prepare(
      'UPDATE daily_risk SET blocked = 0, consecutive_losses = 0 WHERE trade_date = ?',
    ).run(getTradeDateNY())
  }

  recordPnl(pnl: number): void {
    this.ensureToday()  // first P&L of the day must not no-op against a missing row
    const date = getTradeDateNY()
    this.db.prepare('UPDATE daily_risk SET realized_pnl = realized_pnl + ? WHERE trade_date = ?').run(pnl, date)
  }

  /** Call when a trade closes with a loss. Triggers halt after CONSEC_LOSS_LIMIT. */
  recordLoss(): void {
    this.ensureToday()
    const date = getTradeDateNY()
    this.db.prepare(
      'UPDATE daily_risk SET consecutive_losses = consecutive_losses + 1 WHERE trade_date = ?',
    ).run(date)
    const row = this.db.prepare(
      'SELECT consecutive_losses FROM daily_risk WHERE trade_date = ?',
    ).get(date) as { consecutive_losses: number } | undefined
    if ((row?.consecutive_losses ?? 0) >= CONSEC_LOSS_LIMIT) {
      this.setBlocked(true)
      console.warn(`[flow-trade] Consecutive-loss breaker: ${CONSEC_LOSS_LIMIT} losses in a row — halted for today`)
    }
  }

  /** Call when a trade closes with a win. Resets the consecutive-loss counter. */
  recordWin(): void {
    this.ensureToday()
    this.db.prepare(
      'UPDATE daily_risk SET consecutive_losses = 0 WHERE trade_date = ?',
    ).run(getTradeDateNY())
  }

  incrementPositions(): void {
    this.db.prepare('UPDATE daily_risk SET open_position_count = open_position_count + 1 WHERE trade_date = ?').run(getTradeDateNY())
  }

  decrementPositions(): void {
    this.db.prepare('UPDATE daily_risk SET open_position_count = MAX(0, open_position_count - 1) WHERE trade_date = ?').run(getTradeDateNY())
  }

  /** Sync position count from the DB (called after external close events). */
  syncPositionCount(liveCount: number): void {
    const date = getTradeDateNY()
    this.db.prepare(
      'UPDATE daily_risk SET open_position_count = ? WHERE trade_date = ?',
    ).run(Math.max(0, liveCount), date)
  }

  dailyReset(equityOpen?: number | null): void {
    const date = getTradeDateNY()
    const now  = new Date().toISOString()
    const eq   = equityOpen != null && equityOpen > 0 ? equityOpen : null
    this.db.prepare(`
      INSERT INTO daily_risk (trade_date, realized_pnl, open_position_count, blocked, consecutive_losses, reset_at, equity_open)
      VALUES (?, 0, 0, 0, 0, ?, ?)
      ON CONFLICT(trade_date) DO UPDATE SET
        realized_pnl = 0, open_position_count = 0, blocked = 0,
        consecutive_losses = 0, reset_at = ?, equity_open = COALESCE(?, equity_open)
    `).run(date, now, eq, now, eq)
  }

  getDailyRisk(): DailyRisk { return this.ensureToday() }

  /** True if the daily-loss circuit breaker has tripped today. */
  isDailyLossBlocked(): boolean { return !!this.ensureToday().blocked }

  /** True once the consecutive-loss breaker limit has been hit today. */
  consecutiveLossBlocked(): boolean {
    return (this.ensureToday().consecutive_losses ?? 0) >= CONSEC_LOSS_LIMIT
  }

  /**
   * Risk-based position sizing:
   *   shares = floor((equity × riskPerTradePct × tierMultiplier) / stop-distance)
   * capped so notional never exceeds MAX_NOTIONAL_PCT of equity. Dollar risk per
   * trade is therefore constant regardless of symbol price or stop width.
   * Returns 0 when the trade can't be sized to at least one share within both
   * caps — the caller must treat 0 as "don't place".
   */
  sizePosition(equity: number, entryPrice: number, stopLevel: number, tierMultiplier = 1.0): number {
    const stopDistance = Math.abs(entryPrice - stopLevel)
    if (!(equity > 0) || !(entryPrice > 0) || !(stopDistance > 0) || !(tierMultiplier > 0)) return 0
    const riskDollars = equity * this.config.riskPerTradePct * tierMultiplier
    const byRisk      = Math.floor(riskDollars / stopDistance)
    const byNotional  = Math.floor((equity * MAX_NOTIONAL_PCT) / entryPrice)
    // Gross cap: size only into the remaining total-notional budget.
    const openNotional = (this.db.prepare(
      "SELECT COALESCE(SUM(entry_price * quantity), 0) AS n FROM positions WHERE status = 'open'",
    ).get() as { n: number }).n
    const byGross = Math.floor(Math.max(0, equity * MAX_GROSS_NOTIONAL_PCT - openNotional) / entryPrice)
    return Math.max(0, Math.min(byRisk, byNotional, byGross))
  }
}
