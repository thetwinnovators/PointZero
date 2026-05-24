// src/notifications/__tests__/notificationsApi.test.js
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

function ok(body) {
  return Promise.resolve({
    ok: true,
    status: 200,
    headers: { get: () => 'application/json' },
    json: () => Promise.resolve(body),
  })
}

beforeEach(() => {
  mockFetch.mockReset()
  vi.resetModules()
})

describe('notificationsApi', () => {
  it('getUnreadCount calls correct endpoint', async () => {
    mockFetch.mockReturnValue(ok({ count: 3 }))
    const { getUnreadCount } = await import('../notificationsApi.js')
    const result = await getUnreadCount()
    expect(result.count).toBe(3)
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/daemon-proxy/notifications/alerts/unread-count',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('markRead calls PATCH with alert id', async () => {
    mockFetch.mockReturnValue(ok({ ok: true }))
    const { markRead } = await import('../notificationsApi.js')
    await markRead('alert_123')
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/daemon-proxy/notifications/alerts/alert_123/read',
      expect.objectContaining({ method: 'PATCH' }),
    )
  })

  it('emit sends POST with payload', async () => {
    mockFetch.mockReturnValue(ok({ alertId: 'alert_abc', deliveries: [] }))
    const { emit } = await import('../notificationsApi.js')
    await emit({ eventType: 'daemon_offline', severity: 'warning', title: 'Daemon offline' })
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/daemon-proxy/notifications/emit',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ eventType: 'daemon_offline', severity: 'warning', title: 'Daemon offline' }),
      }),
    )
  })

  it('listAlerts passes query params', async () => {
    mockFetch.mockReturnValue(ok({ alerts: [], totalUnread: 0, hasMore: false, nextCursor: null }))
    const { listAlerts } = await import('../notificationsApi.js')
    await listAlerts({ unreadOnly: true, limit: 10 })
    // calls[0] is the token fetch (/api/daemon/info); calls[1] is the actual listAlerts request
    const calledUrl = mockFetch.mock.calls[1][0]
    expect(calledUrl).toContain('unreadOnly=true')
    expect(calledUrl).toContain('limit=10')
  })
})
