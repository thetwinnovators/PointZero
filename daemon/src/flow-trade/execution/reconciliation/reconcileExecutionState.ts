import type Database from 'better-sqlite3'
import type { ExecutionProvider } from '../ExecutionProvider.js'
import type { SseHub } from '../../sseHub.js'

export class ReconciliationService {
  private timer: ReturnType<typeof setInterval> | null = null
  private blocked = false

  constructor(
    private readonly db: Database.Database,
    private readonly hub: SseHub,
    private readonly intervalMs = 15_000,
  ) {}

  start(provider: ExecutionProvider): void {
    this.stop()
    this.timer = setInterval(() => this.run(provider).catch((e: any) => {
      console.warn('[reconcile] error:', e?.message)
    }), this.intervalMs)
  }

  stop(): void {
    if (this.timer) { clearInterval(this.timer); this.timer = null }
  }

  isBlocked(): boolean { return this.blocked }

  async run(provider: ExecutionProvider): Promise<void> {
    if (provider.name === 'local') return // local provider is always in sync

    const [localOpen, providerPositions] = await Promise.all([
      this.getLocalOpenPositions(provider.name),
      provider.getPositions().catch(() => null),
    ])

    if (providerPositions === null) {
      this.emitWarning('provider_unavailable', 'Could not reach provider during reconciliation')
      return
    }

    const providerBySymbol = new Map(providerPositions.map(p => [p.symbol, p]))
    let mismatches = 0

    for (const local of localOpen) {
      const remote = providerBySymbol.get(local.symbol)
      if (!remote) {
        mismatches++
        this.emitWarning('orphan_local_position', `${local.symbol} open locally but not at provider`)
      } else if (Math.abs(remote.size - local.quantity) > 0) {
        mismatches++
        this.emitWarning('size_mismatch', `${local.symbol}: local=${local.quantity} provider=${remote.size}`)
      }
    }

    // Positions at provider not tracked locally
    for (const remote of providerPositions) {
      const hasLocal = localOpen.some(l => l.symbol === remote.symbol)
      if (!hasLocal) {
        mismatches++
        this.emitWarning('orphan_provider_position', `${remote.symbol} at provider but not tracked locally`)
      }
    }

    if (mismatches > 2) {
      this.blocked = true
      this.hub.emit({
        type: 'reconciliation_failure',
        data: { mismatches, message: 'Too many mismatches — autopilot paused until resolved' },
      })
    } else if (mismatches === 0 && this.blocked) {
      this.blocked = false
      this.hub.emit({ type: 'reconciliation_ok', data: {} })
    }
  }

  private getLocalOpenPositions(providerName: string): Array<{ symbol: string; quantity: number; direction: string }> {
    // Only reconcile positions owned by the active provider — stale rows from a
    // different provider (e.g. old local sim positions) must not trip the breaker.
    return this.db.prepare(
      "SELECT symbol, quantity, direction FROM positions WHERE status = 'open' AND COALESCE(provider, 'local') = ?",
    ).all(providerName) as any[]
  }

  private emitWarning(code: string, message: string): void {
    this.hub.emit({ type: 'reconciliation_warning', data: { code, message } })
    console.warn(`[reconcile] ${code}: ${message}`)
    try {
      this.db.prepare(`
        INSERT INTO provider_events (id, event_type, intent_id, payload, occurred_at)
        VALUES (?, 'reconciliation_warning', NULL, ?, ?)
      `).run(
        `evt_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        JSON.stringify({ code, message }),
        new Date().toISOString(),
      )
    } catch { /* log failure must not propagate */ }
  }
}
