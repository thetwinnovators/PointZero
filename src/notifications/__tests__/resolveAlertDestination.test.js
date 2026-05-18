// src/notifications/__tests__/resolveAlertDestination.test.js
import { describe, it, expect } from 'vitest'
import { resolveAlertDestination } from '../resolveAlertDestination.js'

const base = { id: 'alert_001', sourceType: null, sourceId: null }

describe('resolveAlertDestination', () => {
  it('returns /alerts/:id for null sourceType', () => {
    expect(resolveAlertDestination({ ...base })).toBe('/alerts/alert_001')
  })

  it('routes scheduler events with sourceId to operator task view', () => {
    const result = resolveAlertDestination({ ...base, sourceType: 'scheduler', sourceId: 'task_abc' })
    expect(result).toBe('/operator?taskId=task_abc')
  })

  it('falls back to /alerts/:id for scheduler with no sourceId', () => {
    const result = resolveAlertDestination({ ...base, sourceType: 'scheduler', sourceId: null })
    expect(result).toBe('/alerts/alert_001')
  })

  it('routes operator events with sourceId to operator job view', () => {
    const result = resolveAlertDestination({ ...base, sourceType: 'operator', sourceId: 'job_xyz' })
    expect(result).toBe('/operator?jobId=job_xyz')
  })

  it('routes launcher events to /system', () => {
    const result = resolveAlertDestination({ ...base, sourceType: 'launcher', sourceId: null })
    expect(result).toBe('/system')
  })

  it('falls back to /alerts/:id for user sourceType (no route)', () => {
    const result = resolveAlertDestination({ ...base, sourceType: 'user', sourceId: 'x' })
    expect(result).toBe('/alerts/alert_001')
  })

  it('falls back to /alerts/:id for unknown sourceType', () => {
    const result = resolveAlertDestination({ ...base, sourceType: 'unknown_future_type', sourceId: 'y' })
    expect(result).toBe('/alerts/alert_001')
  })
})
