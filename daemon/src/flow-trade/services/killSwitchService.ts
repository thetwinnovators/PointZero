import type Database from 'better-sqlite3'
import type { SseHub } from '../sseHub.js'

export class KillSwitchService {
  private active = false

  constructor(
    private readonly db: Database.Database,
    private readonly hub: SseHub,
  ) {
    const row = this.db.prepare(
      "SELECT value FROM settings WHERE key = 'kill_switch_active'",
    ).get() as { value: string } | undefined
    this.active = row?.value === '1'
  }

  isActive(): boolean { return this.active }

  activate(reason = 'manual'): void {
    this.active = true
    this.db.prepare(
      "INSERT INTO settings (key, value) VALUES ('kill_switch_active', '1') ON CONFLICT(key) DO UPDATE SET value = '1'",
    ).run()
    this.hub.emit({ type: 'kill_switch_activated', data: { reason } })
  }

  deactivate(): void {
    this.active = false
    this.db.prepare(
      "INSERT INTO settings (key, value) VALUES ('kill_switch_active', '0') ON CONFLICT(key) DO UPDATE SET value = '0'",
    ).run()
    this.hub.emit({ type: 'kill_switch_deactivated', data: {} })
  }

  /** Throws if kill switch is active. Call before any new order submission. */
  enforce(): void {
    if (this.active) throw new Error('Kill switch is active — no new orders allowed')
  }
}
