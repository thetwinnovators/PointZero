export interface Tick {
  symbol: string
  price: number
  volume: number
  timestamp: number // ms epoch
  vwap: number
}

export type SetupType =
  | 'momentum_breakout'
  | 'vwap_reclaim'
  | 'vwap_failure'
  | 'orb'
  | 'pullback_continuation'
  | 'failed_breakout_fade'
  | 'pattern_rejection'

export type Regime =
  | 'trend_expansion'
  | 'trend_pullback'
  | 'range_mean_reversion'
  | 'open_drive'
  | 'news_distorted'
  | 'no_trade_chop'

export type AutopilotTier = 'shadow' | 'limited' | 'full' | 'disabled'
export type SymbolBucket  = 'etf' | 'mega_cap' | 'high_beta' | 'other'

export type Direction = 'long' | 'short'
export type SignalStatus = 'active' | 'expired' | 'risk_blocked' | 'below_threshold'
export type PositionStatus = 'open' | 'closed' | 'force_closed' | 'stop_hit' | 'target_hit' | 'user_closed'

export interface RawSignal {
  id: string
  symbol: string
  setup_type: SetupType
  direction: Direction
  trigger_price: number
  trigger_volume: number
  entry_zone_low: number
  entry_zone_high: number
  stop_level: number
  target_level: number
  risk_reward: number
  rationale: string
  fired_at: string
  expires_at: string
  /** LEGACY — the conviction score was deleted from the pipeline (it was
   *  degenerate; the confirmation_score is the real gate). Historical rows
   *  keep their stored value; new rows are written with NULL. */
  conviction_score?: number | null
  regime?: Regime
  autopilot_tier?: AutopilotTier
  /** Candle pattern detected at the signal bar (e.g. 'hammer', 'bearish_engulfing'). */
  pattern_type?: string
  /** Key level type the pattern formed at (e.g. 'pdh', 'vwap', 'swing_high'). */
  level_type?: string
  /** Exact price of the matched key level zone. */
  level_price?: number
  /** 0–5 score from the 5-criteria pattern confirmation filter. */
  confirmation_score?: number
  /** Relative volume at the signal bar (trigger volume ÷ prior-20 SMA). */
  rel_vol?: number | null
  /** ATR(14) at the signal bar — the volatility context the stop was sized in. */
  atr?: number | null
  /** Recent pattern SEQUENCE at fire time, oldest→newest (e.g.
   *  'three_black_crows>hammer') — multi-pattern structure, measured so it
   *  can earn confidence weight from its own ledger. */
  pattern_seq?: string | null
  /** Sequence classification: 'continuation' | 'reversal' | 'single'. */
  pattern_context?: string | null
  /** Human-readable explanation of each scored/missed criterion. */
  confirmation_reasons?: string[]
}

export interface Signal extends RawSignal {
  status: SignalStatus
}

export interface Position {
  id: string
  signal_id: string | null
  symbol: string
  direction: Direction
  entry_price: number
  stop_level: number
  target_level: number
  quantity: number
  status: PositionStatus
  close_price: number | null
  pnl: number | null
  opened_at: string
  closed_at: string | null
  /** 0 = full size, 1 = already scaled 50% off at 1R */
  scaled?: number
  /** Realized P&L already booked from the 1R partial scale (0 until scaled). */
  partial_pnl?: number | null
  /** Share count at open — `quantity` shrinks after the partial scale. */
  initial_quantity?: number | null
  /** Active chandelier trailing stop price (null until 1R scale-out). */
  trail_stop?: number | null
  /** Alpaca parent bracket order ID — used to locate and amend the stop leg. */
  alpaca_order_id?: string | null
  /** Execution provider that owns this position: 'local' | 'tickblaze' | 'alpaca'. */
  provider?: string
  provider_order_id?: string | null
  provider_environment?: string
  normalized_status?: string
}

export type ShadowTradeStatus = 'open' | 'stop_hit' | 'target_hit' | 'eod_flat'

/** A paper-only "what autopilot would have done" trade. Tracked against live
 *  price to a stop/target/EOD outcome and recorded to the validation scorecard,
 *  but never placed at the broker and never touching real P&L or risk counters.
 *  This is how an unproven strategy-symbol-regime bucket accumulates the track
 *  record that promotes it out of shadow. */
export interface ShadowTrade {
  id: string
  signal_id: string | null
  symbol: string
  direction: Direction
  setup_type: SetupType
  regime: Regime
  entry_price: number
  stop_level: number
  target_level: number
  quantity: number
  status: ShadowTradeStatus
  close_price: number | null
  pnl: number | null
  opened_at: string
  closed_at: string | null
}

export interface DailyRisk {
  trade_date: string
  realized_pnl: number
  open_position_count: number
  blocked: number
  reset_at: string | null
  force_closed_at: string | null
  /** Count of consecutive losing trades today — resets to 0 on any win. */
  consecutive_losses?: number
  /** Broker equity captured at the daily reset — the daily-loss limit base. */
  equity_open?: number | null
}

export interface WatchlistEntry {
  symbol: string
  pinned: number
  active: number
  added_at: string
}

// ── Machine-readable strategy schema (spec §3.5) ──────────────────────────────

/** One entry/stop/target condition. `value` for numeric thresholds, `ref` for
 *  structural references (e.g. highest_high, vwap), `window` for bar windows.
 *  `desc` is the human sentence the Strategies page renders. */
export interface StrategyCondition {
  ind: string
  op: string
  value?: number | [number, number]
  ref?: string
  window?: number
  desc: string
}

export interface StrategyLevelDef {
  base: string
  fallback?: string
  /** Signed ATR(14) multiple padded beyond the base level (−0.10 = 0.1×ATR against the trade). */
  atr_buffer?: number
  /** Percent-of-price buffer where the implementation still uses one (ORB stop). */
  pct_buffer?: number
  desc: string
}

/** Exported by every rule file as STRATEGY_DEF — describes the ACTUAL
 *  implemented logic (no aspirational fields) and drives both the
 *  /flow-trade/strategy-defs endpoint and the Strategies education page. */
export interface StrategyDef {
  id: string
  label: string
  direction: 'long' | 'short' | 'long_short'
  regimes: Regime[]
  /** Present when long/short sides gate on different regime sets (VWAP family). */
  regime_notes?: string
  cooldown_min: number
  expiry_min: number
  entry: { all: StrategyCondition[] }
  stop: StrategyLevelDef
  target: StrategyLevelDef
  veto: StrategyCondition[]
}
