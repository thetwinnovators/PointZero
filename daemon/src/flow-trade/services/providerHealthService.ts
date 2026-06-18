import type { ExecutionProvider } from '../execution/ExecutionProvider.js'
import type { ProviderHealth } from '../execution/models/ProviderModels.js'
import type { SseHub } from '../sseHub.js'

export class ProviderHealthService {
  private lastHealth: ProviderHealth | null = null
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(
    private readonly hub: SseHub,
    private readonly intervalMs = 30_000,
  ) {}

  start(provider: ExecutionProvider): void {
    this.stop()
    this.poll(provider)
    this.timer = setInterval(() => this.poll(provider), this.intervalMs)
  }

  stop(): void {
    if (this.timer) { clearInterval(this.timer); this.timer = null }
  }

  getLastHealth(): ProviderHealth | null { return this.lastHealth }

  private async poll(provider: ExecutionProvider): Promise<void> {
    const health = await provider.healthCheck().catch((err: any): ProviderHealth => ({
      healthy:     false,
      provider:    provider.name,
      environment: provider.environment,
      message:     String(err?.message ?? 'Health check failed'),
      checkedAt:   new Date().toISOString(),
    }))

    const prevHealthy = this.lastHealth?.healthy
    this.lastHealth   = health

    if (prevHealthy !== undefined && prevHealthy !== health.healthy) {
      this.hub.emit({
        type: health.healthy ? 'provider_healthy' : 'provider_degraded',
        data: { provider: health.provider, environment: health.environment, message: health.message },
      })
    }
  }
}
