export type NormalizedOrderStatus =
  | 'pending'
  | 'open'
  | 'partially_filled'
  | 'filled'
  | 'canceled'
  | 'rejected'

export interface ProviderHealth {
  healthy: boolean
  provider: string
  environment: 'sim' | 'live'
  latencyMs?: number
  message?: string
  checkedAt: string
}

export interface ProviderOrderAck {
  intentId: string
  providerOrderId: string
  providerEnvironment: 'sim' | 'live'
  status: NormalizedOrderStatus
  fillPrice?: number
  fillQty?: number
  acknowledgedAt: string
}

export interface ProviderOrder {
  providerOrderId: string
  intentId?: string
  symbol: string
  side: string
  qty: number
  filledQty: number
  avgFillPrice?: number
  status: NormalizedOrderStatus
  createdAt: string
  updatedAt: string
}

export interface ProviderPosition {
  providerPositionId: string
  symbol: string
  side: 'long' | 'short'
  size: number
  avgEntry: number
  unrealizedPnl?: number
  realizedPnl?: number
  lastReconciledAt: string
}

export interface ProviderFill {
  fillId: string
  intentId?: string
  providerOrderId: string
  symbol: string
  side: string
  qty: number
  price: number
  realizedPnl?: number
  filledAt: string
}

export interface CancelResult {
  providerOrderId: string
  canceled: boolean
  message?: string
}

export interface FlattenResult {
  symbol: string
  providerOrderId?: string
  flattened: boolean
  closePrice?: number
  realizedPnl?: number
  message?: string
}

export type ProviderEventType =
  | 'intent_created'
  | 'approval_granted'
  | 'submitted_to_provider'
  | 'acknowledged_by_provider'
  | 'partially_filled'
  | 'fully_filled'
  | 'stop_filled'
  | 'target_filled'
  | 'canceled'
  | 'rejected'
  | 'flattened_manual'
  | 'flattened_kill_switch'
  | 'reconciliation_warning'
  | 'reconciliation_failure'
