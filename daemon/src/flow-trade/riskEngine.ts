import type Database from 'better-sqlite3'
import type { DailyRisk } from './types.js'
import { getTradeDateNY } from './marketTime.js'

const CONSEC_LOSS_LIMIT = 3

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
}

const DEFAULT_CONFIG: RiskConfig = {
  maxPositions:    3,
  dailyLossPct:    0.02,
  riskPerTradePct: 0.005,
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
    if (today.blocked) return { allowed: false, reason: 'Daily loss limit reached' }
    if (today.open_position_count >= this.config.maxPositions) return { allowed: false, reason: 'Max positions reached' }
    if (today.realized_pnl <= -this.dailyLossLimit(accountBalance)) {
      this.setBlocked(true)
      return { allowed: false, reason: 'Daily loss limit reached' }
    }
    return { allowed: true }
  }

  /** Dollar loss that trips the daily breaker. Based on equity captured at the
   *  daily reset so the limit is stable through the session; falls back to the
   *  live balance before the first snapshot of the day exists. */
  dailyLossLimit(accountBalance: number): number {
    const base = this.ensureToday().equity_open ?? accountBalance
    return base * this.config.dailyLossPct
  }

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
