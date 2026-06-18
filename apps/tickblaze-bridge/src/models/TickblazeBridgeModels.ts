export type BridgeOrderStatus =
  | 'pending'
  | 'open'
  | 'partially_filled'
  | 'filled'
  | 'canceled'
  | 'rejected'

export interface BridgeOrder {
  id: string
  intent_id: string
  symbol: string
  side: string
  quantity: number
  filled_qty: number
  entry_price: number
  stop_loss: number
  take_profit: number
  fill_price: number | null
  status: BridgeOrderStatus
  environment: 'sim' | 'live'
  strategy_id: string
  regime: string
  source_mode: string
  created_at: string
  updated_at: string
  closed_at: string | null
  close_reason: string | null
  realized_pnl: number | null
  metadata: string // JSON
}

export interface BridgeFill {
  id: string
  order_id: string
  intent_id: string
  symbol: string
  side: string
  qty: number
  price: number
  realized_pnl: number | null
  filled_at: string
}

export interface BridgeEvent {
  id: string
  order_id: string | null
  intent_id: string | null
  event_type: string
  payload: string // JSON
  occurred_at: string
}
