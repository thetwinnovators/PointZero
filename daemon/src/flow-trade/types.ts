export interface Tick {
  symbol: string
  price: number
  volume: number
  timestamp: number // ms epoch
  vwap: number
}

export type SetupType = 'momentum_breakout' | 'vwap_reclaim' | 'orb'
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
  /** 0–5 additive conviction score (see convictionScore.ts). Defaults to 4 for legacy rows. */
  conviction_score?: number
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
  /** Active chandelier trailing stop price (null until 1R scale-out). */
  trail_stop?: number | null
  /** Alpaca parent bracket order ID — used to locate and amend the stop leg. */
  alpaca_order_id?: string | null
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
}

export interface AccountSnapshot {
  id: string
  balance: number
  buying_power: number
  snapshotted_at: string
}

export interface WatchlistEntry {
  symbol: string
  pinned: number
  active: number
  added_at: string
}
