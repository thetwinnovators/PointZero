import type { CanonicalOrderIntent } from './models/CanonicalOrderIntent.js'
import type {
  ProviderHealth,
  ProviderOrderAck,
  ProviderOrder,
  ProviderPosition,
  ProviderFill,
  CancelResult,
  FlattenResult,
} from './models/ProviderModels.js'

export interface ExecutionProvider {
  readonly name: string
  readonly environment: 'sim' | 'live'
  healthCheck(): Promise<ProviderHealth>
  submitOrder(intent: CanonicalOrderIntent): Promise<ProviderOrderAck>
  cancelOrder(providerOrderId: string): Promise<CancelResult>
  getOpenOrders(): Promise<ProviderOrder[]>
  getPositions(): Promise<ProviderPosition[]>
  getFills(since?: string): Promise<ProviderFill[]>
  flattenSymbol(symbol: string): Promise<FlattenResult>
  flattenAll(): Promise<FlattenResult[]>
}
