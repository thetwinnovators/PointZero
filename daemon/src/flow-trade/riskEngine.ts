import type Database from 'better-sqlite3'
import type { DailyRisk } from './types.js'
import { getTradeDateNY } from './marketTime.js'

const MAX_POSITIONS     = 3
const MAX_POS_PCT       = 0.10
const DAILY_LOSS_PCT    = 0.02
const CONSEC_LOSS_LIMIT = 3     // halt after 3 consecutive losses

export class RiskEngine {
  constructor(private readonly db: Database.Database) {}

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
    if (today.open_position_count >= MAX_POSITIONS) return { allowed: false, reason: 'Max positions reached' }
    if (today.realized_pnl <= -(accountBalance * DAILY_LOSS_PCT)) {
      this.setBlocked(true)
      return { allowed: false, reason: 'Daily loss limit reached' }
    }
    return { allowed: true }
  }

  setBlocked(blocked: boolean): void {
    this.db.prepare('UPDATE daily_risk SET blocked = ? WHERE trade_date = ?')
      .run(blocked ? 1 : 0, getTradeDateNY())
  }

  recordPnl(pnl: number): void {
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

  /** Sync live position count from Alpaca to prevent stale counts after bracket auto-close. */
  syncPositionCount(liveCount: number): void {
    const date = getTradeDateNY()
    this.db.prepare(
      'UPDATE daily_risk SET open_position_count = ? WHERE trade_date = ?',
    ).run(Math.max(0, liveCount), date)
  }

  dailyReset(): void {
    const date = getTradeDateNY()
    const now  = new Date().toISOString()
    this.db.prepare(`
      INSERT INTO daily_risk (trade_date, realized_pnl, open_position_count, blocked, consecutive_losses, reset_at)
      VALUES (?, 0, 0, 0, 0, ?)
      ON CONFLICT(trade_date) DO UPDATE SET
        realized_pnl = 0, open_position_count = 0, blocked = 0,
        consecutive_losses = 0, reset_at = ?
    `).run(date, now, now)
  }

  getDailyRisk(): DailyRisk { return this.ensureToday() }

  maxPositionSize(accountBalance: number): number { return accountBalance * MAX_POS_PCT }

  /**
   * Risk-based position sizing: risk 1% of account equity per trade.
   * shares = ⌊(equity × 1%) ÷ |entry − stop|⌋
   * Returns at least 1.
   */
  riskBasedShares(accountBalance: number, entry: number, stop: number): number {
    const stopDist = Math.abs(entry - stop)
    if (stopDist <= 0) return 1
    const riskDollars = accountBalance * 0.01
    return Math.max(1, Math.floor(riskDollars / stopDist))
  }
}
