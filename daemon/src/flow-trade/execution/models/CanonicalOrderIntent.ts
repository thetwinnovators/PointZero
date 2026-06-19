export type CanonicalOrderIntent = {
  intentId: string
  strategyId: string
  regime: string
  symbol: string
  side: 'buy' | 'sell' | 'short' | 'cover'
  quantityType: 'shares' | 'contracts' | 'notional'
  quantity: number
  entryType: 'market' | 'limit' | 'stop' | 'stop_limit'
  entryPrice?: number
  stopLoss?: number
  takeProfit?: number
  tif?: 'day' | 'gtc' | 'ioc' | 'fok'
  allowAfterHours?: boolean
  sourceMode: 'permission' | 'autopilot'
  environment: 'sim' | 'live'
  metadata: {
    scanner?: string
    conviction?: number
    thesisId?: string
    notes?: string
    flowTradeVersion?: string
    noSubmit?: boolean
  }
}

export type TradingProviderConfig = {
  provider: 'local' | 'tickblaze' | 'alpaca'
  environment: 'sim' | 'live'
  bridgeUrl?: string
  apiKey?: string
  accountAlias?: string
  enabledStrategies?: string[]
  enabledSymbols?: string[]
  maxDailyLossPct: number
  maxPositionRiskPct: number
  killSwitch: boolean
}

export const DEFAULT_PROVIDER_CONFIG: TradingProviderConfig = {
  // Daemon places real Alpaca PAPER bracket orders by default. Environment stays
  // 'sim' and live is hard-blocked at the config endpoint (403). Falls back to
  // the local sim provider only if no authenticated Alpaca fetch is wired.
  provider:          'alpaca',
  environment:       'sim',
  maxDailyLossPct:   2,
  maxPositionRiskPct: 1,
  killSwitch:        false,
}
