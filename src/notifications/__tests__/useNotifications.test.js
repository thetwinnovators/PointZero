// src/notifications/__tests__/useNotifications.test.js
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useNotifications } from '../useNotifications.js'
import * as api from '../notificationsApi.js'
import { showToast } from '../toastStore.js'

vi.mock('../notificationsApi.js', () => ({
  getUnreadCount:  vi.fn(),
  listAlerts:      vi.fn(),
  markRead:        vi.fn(),
  markAllRead:     vi.fn(),
  emit:            vi.fn(),
}))

vi.mock('../toastStore.js', () => ({
  showToast: vi.fn(),
}))

vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true })))

beforeEach(() => {
  vi.clearAllMocks()
  api.getUnreadCount.mockResolvedValue({ count: 5 })
  api.listAlerts.mockResolvedValue({ alerts: [], totalUnread: 5, hasMore: false, nextCursor: null })
  api.markRead.mockResolvedValue({ ok: true })
  api.markAllRead.mockResolvedValue({ ok: true })
})

describe('useNotifications', () => {
  it('fetches unread count on mount', async () => {
    const { result } = renderHook(() => useNotifications())
    await waitFor(() => expect(result.current.unreadCount).toBe(5))
    expect(api.getUnreadCount).toHaveBeenCalledOnce()
  })

  it('does not fetch alerts when tray is closed', async () => {
    renderHook(() => useNotifications({ trayOpen: false }))
    await waitFor(() => {})
    expect(api.listAlerts).not.toHaveBeenCalled()
  })

  it('fetches alerts when tray is open', async () => {
    renderHook(() => useNotifications({ trayOpen: true }))
    await waitFor(() => expect(api.listAlerts).toHaveBeenCalledOnce())
  })

  it('markRead optimistically updates alerts', async () => {
    api.listAlerts.mockResolvedValue({
      alerts: [{ id: 'alert_1', readAt: null, eventType: 'task_completed', severity: 'success', title: 'Done' }],
      totalUnread: 1, hasMore: false, nextCursor: null,
    })
    const { result } = renderHook(() => useNotifications({ trayOpen: true }))
    await waitFor(() => expect(result.current.alerts).toHaveLength(1))
    await act(async () => { await result.current.markRead('alert_1') })
    expect(result.current.alerts[0].readAt).not.toBeNull()
    expect(result.current.unreadCount).toBe(0)
  })

  it('markAllRead optimistically clears all unread', async () => {
    api.listAlerts.mockResolvedValue({
      alerts: [
        { id: 'a1', readAt: null, severity: 'info', eventType: 'x', title: 'A' },
        { id: 'a2', readAt: null, severity: 'info', eventType: 'x', title: 'B' },
      ],
      totalUnread: 2, hasMore: false, nextCursor: null,
    })
    const { result } = renderHook(() => useNotifications({ trayOpen: true }))
    await waitFor(() => expect(result.current.alerts).toHaveLength(2))
    await act(async () => { await result.current.markAllRead() })
    expect(result.current.unreadCount).toBe(0)
    expect(result.current.alerts.every((a) => a.readAt !== null)).toBe(true)
  })

  it('fires showToast for each new alert when unread count increases', async () => {
    vi.useFakeTimers()
    api.getUnreadCount
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 2 })
    api.listAlerts.mockResolvedValue({
      alerts: [
        { id: 'a1', severity: 'success', title: 'Job done', body: null, readAt: null, occurredAt: Date.now() },
        { id: 'a2', severity: 'warning', title: 'Task failed', body: 'error msg', readAt: null, occurredAt: Date.now() },
      ],
      totalUnread: 2, hasMore: false, nextCursor: null,
    })

    const { result } = renderHook(() => useNotifications())

    // First poll initializes prevUnreadRef to 0 — no toasts
    // Advance past the mount effects (daemon check + first unread poll)
    await act(async () => { await vi.advanceTimersByTimeAsync(100) })
    expect(showToast).not.toHaveBeenCalled()

    // Second poll — advance past UNREAD_POLL_MS (5000ms) to trigger next poll
    // count rises from 0 to 2 → toasts should fire
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(showToast).toHaveBeenCalledTimes(2)
    expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ severity: 'success', title: 'Job done' }))

    vi.useRealTimers()
  })
})
