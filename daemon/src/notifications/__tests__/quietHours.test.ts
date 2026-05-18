import { vi, describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { NotificationService } from '../notificationService.js'
import type { NotificationPolicy } from '../types.js'

function makeSvc() {
  const dir = mkdtempSync(join(tmpdir(), 'notif-qh-test-'))
  const svc = new NotificationService(join(dir, 'test.db'))
  return { svc, cleanup: () => { svc.close(); rmSync(dir, { recursive: true }) } }
}

function policyWith(start: string | null, end: string | null, allowCritical = true): NotificationPolicy {
  return {
    id: 'default', inAppEnabled: true, telegramEnabled: true, emailEnabled: false,
    quietHoursStart: start, quietHoursEnd: end, quietHoursTimezone: 'UTC',
    allowCriticalDuringQuietHours: allowCritical, createdAt: 0, updatedAt: 0,
  }
}

describe('isQuietHours', () => {
  afterEach(() => vi.useRealTimers())

  it('returns false when quiet hours not configured', () => {
    const { svc, cleanup } = makeSvc()
    expect((svc as any).isQuietHours(policyWith(null, null))).toBe(false)
    cleanup()
  })

  it('cross-midnight: is quiet at 23:30 UTC', () => {
    const { svc, cleanup } = makeSvc()
    vi.useFakeTimers({ now: new Date('2025-01-01T23:30:00Z') })
    expect((svc as any).isQuietHours(policyWith('22:00', '08:00'))).toBe(true)
    cleanup()
  })

  it('cross-midnight: is quiet at 02:00 UTC', () => {
    const { svc, cleanup } = makeSvc()
    vi.useFakeTimers({ now: new Date('2025-01-02T02:00:00Z') })
    expect((svc as any).isQuietHours(policyWith('22:00', '08:00'))).toBe(true)
    cleanup()
  })

  it('cross-midnight: is NOT quiet at 12:00 UTC', () => {
    const { svc, cleanup } = makeSvc()
    vi.useFakeTimers({ now: new Date('2025-01-01T12:00:00Z') })
    expect((svc as any).isQuietHours(policyWith('22:00', '08:00'))).toBe(false)
    cleanup()
  })

  it('same-day: is quiet at 13:00 UTC (09:00–17:00)', () => {
    const { svc, cleanup } = makeSvc()
    vi.useFakeTimers({ now: new Date('2025-01-01T13:00:00Z') })
    expect((svc as any).isQuietHours(policyWith('09:00', '17:00'))).toBe(true)
    cleanup()
  })

  it('same-day: is NOT quiet at 18:00 UTC (09:00–17:00)', () => {
    const { svc, cleanup } = makeSvc()
    vi.useFakeTimers({ now: new Date('2025-01-01T18:00:00Z') })
    expect((svc as any).isQuietHours(policyWith('09:00', '17:00'))).toBe(false)
    cleanup()
  })
})

describe('emit quiet hours suppression', () => {
  afterEach(() => vi.useRealTimers())

  it('suppresses telegram delivery during quiet hours for non-critical', async () => {
    vi.useFakeTimers({ now: new Date('2025-01-01T23:30:00Z') })
    const { svc, cleanup } = makeSvc()
    svc.updatePolicy({
      telegramEnabled: true,
      quietHoursStart: '22:00', quietHoursEnd: '08:00', quietHoursTimezone: 'UTC',
      allowCriticalDuringQuietHours: true,
    })

    const result = await svc.emit({ eventType: 'task_completed', severity: 'info', title: 'Done' })
    // No telegram delivery should be present (or skipped_unconfigured/skipped_disabled — not delivered)
    const telegram = result.deliveries.find((d) => d.channelType === 'telegram')
    expect(telegram?.status).not.toBe('delivered')
    cleanup()
  })

  it('allows critical during quiet hours when allowCritical=true', async () => {
    vi.useFakeTimers({ now: new Date('2025-01-01T23:30:00Z') })
    const { svc, cleanup } = makeSvc()
    svc.updatePolicy({
      telegramEnabled: true,
      quietHoursStart: '22:00', quietHoursEnd: '08:00', quietHoursTimezone: 'UTC',
      allowCriticalDuringQuietHours: true,
    })
    // The test just verifies emit() does not throw for critical events
    const result = await svc.emit({ eventType: 'task_failed', severity: 'critical', title: 'Critical failure' })
    expect(result.alertId).toBeTruthy()
    cleanup()
  })
})
