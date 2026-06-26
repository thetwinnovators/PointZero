import type Database from 'better-sqlite3'
import type { ExecutionProvider } from '../execution/ExecutionProvider.js'
import type { CanonicalOrderIntent, TradingProviderConfig } from '../execution/models/CanonicalOrderIntent.js'
import type { ProviderOrderAck, FlattenResult } from '../execution/models/ProviderModels.js'
import { DEFAULT_PROVIDER_CONFIG } from '../execution/models/CanonicalOrderIntent.js'
import { LocalPaperExecutionProvider } from '../execution/providers/LocalPaperExecutionProvider.js'
import { TickblazeExecutionProvider } from '../execution/providers/TickblazeExecutionProvider.js'
import { AlpacaExecutionProvider } from '../execution/providers/AlpacaExecutionProvider.js'
import type { AlpacaFetch } from '../execution/providers/AlpacaExecutionProvider.js'
import { KillSwitchService } from './killSwitchService.js'
import { ProviderHealthService } from './providerHealthService.js'
import type { SseHub } from '../sseHub.js'

export class ExecutionRoutingService {
  private provider: ExecutionProvider
  private config:   TradingProviderConfig
  readonly killSwitch: KillSwitchService
  readonly health:     ProviderHealthService
  /** Returns a halt reason (e.g. reconciliation block) or null when trading is allowed. */
  private haltCheck: () => string | null = () => null

  constructor(
    private readonly db: Database.Database,
    private readonly hub: SseHub,
    /** Authenticated Alpaca trading-API fetch, supplied by the daemon. */
    private readonly alpacaFetch?: AlpacaFetch,
  ) {
    this.killSwitch = new KillSwitchService(db, hub)
    this.health     = new ProviderHealthService(hub)
    this.config     = this.loadConfig()
    this.provider   = this.buildProvider(this.config)
  }

  /** Inject an extra pre-submit gate (e.g. reconciliation halt). */
  setHaltCheck(fn: () => string | null): void { this.haltCheck = fn }

  start(): void {
    if (this.config.provider !== 'local') {
      this.health.start(this.provider)
    }
  }

  stop(): void { this.health.stop() }

  getProvider(): ExecutionProvider   { return this.provider }
  getConfig():   TradingProviderConfig { return { ...this.config } }

  updateConfig(patch: Partial<TradingProviderConfig>): void {
    this.config = { ...this.config, ...patch }
    this.saveConfig(this.config)
    this.health.stop()
    this.provider = this.buildProvider(this.config)
    if (this.config.provider !== 'local') {
      this.health.start(this.provider)
    }
    this.hub.emit({ type: 'provider_config_changed', data: this.safeConfig() })
  }

  async submitOrder(intent: CanonicalOrderIntent): Promise<ProviderOrderAck> {
    this.killSwitch.enforce()
    const halt = this.haltCheck()
    if (halt) throw new Error(halt)

    if (intent.metadata.noSubmit) {
      const shadowId = `shadow_${Date.now()}`
      this.hub.emit({ type: 'shadow_intent', data: { intentId: intent.intentId, symbol: intent.symbol } })
      return {
        intentId:            intent.intentId,
        providerOrderId:     shadowId,
        providerEnvironment: this.config.environment,
        status:              'pending',
        acknowledgedAt:      new Date().toISOString(),
      }
    }

    const ack = await this.provider.submitOrder(intent)
    this.logProviderEvent('submitted_to_provider', intent.intentId, ack)
    return ack
  }

  async flattenAll(): Promise<FlattenResult[]> {
    const results = await this.provider.flattenAll()
    this.hub.emit({ type: 'flatten_all', data: { results } })
    return results
  }

  async flattenSymbol(symbol: string): Promise<FlattenResult> {
    const result = await this.provider.flattenSymbol(symbol)
    this.hub.emit({ type: 'flatten_symbol', data: result })
    return result
  }

  safeConfig(): Omit<TradingProviderConfig, 'apiKey'> {
    const { apiKey: _, ...safe } = this.config
    return safe
  }

  private buildProvider(cfg: TradingProviderConfig): ExecutionProvider {
    if (cfg.provider === 'tickblaze' && cfg.bridgeUrl) {
      return new TickblazeExecutionProvider(cfg.bridgeUrl, cfg.environment, cfg.apiKey)
    }
    if (cfg.provider === 'alpaca' && this.alpacaFetch) {
      return new AlpacaExecutionProvider(this.alpacaFetch, cfg.environment)
    }
    return new LocalPaperExecutionProvider(this.db)
  }

  private loadConfig(): TradingProviderConfig {
    const read = (key: string): string | undefined => {
      const r = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined
      return r?.value
    }
    return {
      ...DEFAULT_PROVIDER_CONFIG,
      provider:    (read('exec_provider') as TradingProviderConfig['provider']) ?? DEFAULT_PROVIDER_CONFIG.provider,
      environment: (read('exec_environment') as 'sim' | 'live') ?? DEFAULT_PROVIDER_CONFIG.environment,
      bridgeUrl:   read('exec_bridge_url'),
      apiKey:      read('exec_api_key'),
      accountAlias: read('exec_account_alias'),
      maxDailyLossPct:    parseFloat(read('exec_max_daily_loss_pct')    ?? '2'),
      maxPositionRiskPct: parseFloat(read('exec_max_position_risk_pct') ?? '1'),
      killSwitch: this.killSwitch.isActive(),
    }
  }

  private saveConfig(cfg: TradingProviderConfig): void {
    const upsert = this.db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    )
    upsert.run('exec_provider',            cfg.provider)
    upsert.run('exec_environment',         cfg.environment)
    upsert.run('exec_bridge_url',          cfg.bridgeUrl ?? '')
    upsert.run('exec_account_alias',       cfg.accountAlias ?? '')
    upsert.run('exec_max_daily_loss_pct',  String(cfg.maxDailyLossPct))
    upsert.run('exec_max_position_risk_pct', String(cfg.maxPositionRiskPct))
    if (cfg.apiKey !== undefined) upsert.run('exec_api_key', cfg.apiKey)
  }

  private logProviderEvent(type: string, intentId: string, payload: unknown): void {
    try {
      this.db.prepare(`
        INSERT INTO provider_events (id, event_type, intent_id, payload, occurred_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(
        `evt_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        type,
        intentId,
        JSON.stringify(payload),
        new Date().toISOString(),
      )
    } catch { /* event log failure must never break order flow */ }
  }
}
