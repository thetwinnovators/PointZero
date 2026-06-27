import type Database from 'better-sqlite3'
import type { DailyRisk } from './types.js'
import { getTradeDateNY } from './marketTime.js'

const CONSEC_LOSS_LIMIT = 3

interface RiskConfig {
  maxPositions:    number  // hard cap on concurrent open positions
  dailyLossPct:    number  // fraction of equity (0.02 = 2%)
  riskPerTradePct: number  // fraction of equity risked per trade (0.01 = 1%)
}

const DEFAULT_CONFIG: RiskConfig = {
  maxPositions:    3,
  dailyLossPct:    0.02,
  riskPerTradePct: 0.01,
}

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

  canOpenSignal(accountBalance: number, symbol?: string): { allowed: boolean; reason?: string } {
    const today = this.ensureToday()
    if (today.blocked) return { allowed: false, reason: 'Daily loss limit reached' }
    if (today.open_position_count >= this.config.maxPositions) return { allowed: false, reason: 'Max positions reached' }
    if (today.realized_pnl <= -(accountBalance * this.config.dailyLossPct)) {
      this.setBlocked(true)
      return { allowed: false, reason: 'Daily loss limit reached' }
    }
    if (symbol && this.isSymbolCooledDown(symbol)) {
      return { allowed: false, reason: `${symbol} already stopped out today — no same-day re-entry` }
    }
    return { allowed: true }
  }

  /** True if this symbol already closed a losing position today.
   *  Prevents autopilot from re-entering a setup that already proved wrong today. */
  isSymbolCooledDown(symbol: string): boolean {
    const date = getTradeDateNY()
    // Use reset_at as the trading-day boundary; fall back to 9:30 AM ET (13:30 UTC).
    const resetRow = this.db.prepare(
      'SELECT reset_at FROM daily_risk WHERE trade_date = ?',
    ).get(date) as { reset_at: string | null } | undefined
    const dayStart = resetRow?.reset_at ?? `${date}T13:30:00.000Z`
    const lost = this.db.prepare(`
      SELECT 1 FROM positions
      WHERE symbol = ? AND pnl < 0 AND status NOT IN ('open')
      AND closed_at >= ?
      LIMIT 1
    `).get(symbol, dayStart)
    return !!lost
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

  /** True if the daily-loss circuit breaker has tripped today. */
  isDailyLossBlocked(): boolean { return !!this.ensureToday().blocked }

  /** True once the consecutive-loss breaker limit has been hit today. */
  consecutiveLossBlocked(): boolean {
    return (this.ensureToday().consecutive_losses ?? 0) >= CONSEC_LOSS_LIMIT
  }

  /**
   * Conviction-based position sizing: 5–20 shares scaled by conviction score + R/R.
   *
   * | Score | R/R band | Shares |
   * |-------|----------|--------|
   * | 4     | 2.0      | 5      |
   * | 4     | 4.0+     | 10     |
   * | 5     | 2.0      | 10     |
   * | 5     | 4.0+     | 20     |
   *
   * R/R factor linearly interpolates within each band (2.0 → 4.0).
   * Score 5 requires R/R ≥ 3.0 AND no opposing HTF level (see convictionScore.ts).
   */
  convictionShares(convictionScore: number, riskReward: number): number {
    // R/R factor: 0 at rr=2.0, 1 at rr=4.0+
    const rrFactor = Math.min(1, Math.max(0, (riskReward - 2.0) / 2.0))
    if (convictionScore >= 5) {
      return Math.round(10 + rrFactor * 10)   // 10–20 shares
    }
    return Math.round(5 + rrFactor * 5)       // 5–10 shares (score 4)
  }
}
