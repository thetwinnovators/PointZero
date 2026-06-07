// src/notifications/useNotifications.js
import { useCallback, useEffect, useRef, useState } from 'react'
import * as api from './notificationsApi.js'
import { showToast } from './toastStore.js'

const UNREAD_POLL_MS  = 5_000
const TRAY_POLL_MS    = 5_000
const PAGE_REFRESH_MS = 30_000

export function useNotifications({ trayOpen = false, pageVisible = false } = {}) {
  const [unreadCount, setUnreadCount]   = useState(0)
  const [alerts, setAlerts]             = useState([])
  const [loading, setLoading]           = useState(false)
  const [error, setError]               = useState(null)

  // Detect daemon online state via existing /api/daemon/info endpoint
  const [daemonOnline, setDaemonOnline] = useState(true)
  const daemonCheckRef                  = useRef(null)
  const prevUnreadRef                   = useRef(null)  // null = not yet initialized (suppress toasts on first load)

  const checkDaemon = useCallback(async () => {
    try {
      const res = await fetch('/api/daemon/info')
      setDaemonOnline(res.ok)
    } catch {
      setDaemonOnline(false)
    }
  }, [])

  // ── Daemon online check ────────────────────────────────────────────────────
  useEffect(() => {
    checkDaemon()
    daemonCheckRef.current = setInterval(checkDaemon, 15_000)
    return () => clearInterval(daemonCheckRef.current)
  }, [checkDaemon])

  // ── Unread count poll ──────────────────────────────────────────────────────
  const unreadTimerRef = useRef(null)

  const refreshUnread = useCallback(async () => {
    if (!daemonOnline) return
    try {
      const { count } = await api.getUnreadCount()
      if (prevUnreadRef.current !== null && count > prevUnreadRef.current) {
        const newCount = count - prevUnreadRef.current
        const page = await api.listAlerts({ limit: Math.min(newCount, 5), unreadOnly: true })
        page.alerts.forEach((a) => {
          // Strip generic daemon prefixes ("Task completed: X" → "X") so toasts
          // are concise — "Buy milk" not "Task completed: Buy milk".
          const stripped = !a.entityTitle && a.title
            ? a.title.replace(/^(?:Task (?:completed|failed|started)|Workflow (?:completed|failed)|Approval needed):\s*/i, '').trim()
            : null
          const title = a.entityTitle ?? (stripped && stripped !== a.title ? stripped : a.title)
          // task_completed is toast-only — show the toast then immediately mark it
          // read so it never accumulates in the bell count or the tray.
          if (a.eventType === 'task_completed') {
            showToast({ severity: 'success', title: title || 'Task completed', body: a.body ?? undefined, durationMs: 4000 })
            api.markRead(a.id).catch(() => {})
            return
          }
          showToast({ severity: a.severity, title, body: a.body ?? undefined })
        })
      }
      prevUnreadRef.current = count
      setUnreadCount(count)
    } catch { /* silent */ }
  }, [daemonOnline])

  useEffect(() => {
    refreshUnread()
    unreadTimerRef.current = setInterval(refreshUnread, UNREAD_POLL_MS)
    return () => clearInterval(unreadTimerRef.current)
  }, [refreshUnread])

  // ── Tray / page alerts poll ────────────────────────────────────────────────
  const alertsTimerRef = useRef(null)

  const refreshAlerts = useCallback(async (query = {}) => {
    if (!daemonOnline) return
    setLoading(true)
    setError(null)
    try {
      const page = await api.listAlerts({ limit: 20, ...query })
      setAlerts(page.alerts)
      setUnreadCount(page.totalUnread)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [daemonOnline])

  useEffect(() => {
    clearInterval(alertsTimerRef.current)
    if (!trayOpen && !pageVisible) return
    refreshAlerts()
    const interval = pageVisible ? PAGE_REFRESH_MS : TRAY_POLL_MS
    alertsTimerRef.current = setInterval(() => refreshAlerts(), interval)
    return () => clearInterval(alertsTimerRef.current)
  }, [trayOpen, pageVisible, refreshAlerts])

  // ── Write actions (optimistic) ─────────────────────────────────────────────
  const markRead = useCallback(async (alertId) => {
    // Optimistic
    setAlerts((prev) => prev.map((a) => a.id === alertId ? { ...a, readAt: Date.now() } : a))
    setUnreadCount((c) => Math.max(0, c - 1))
    try {
      await api.markRead(alertId)
    } catch {
      // Reconcile on next poll — no manual rollback needed
      refreshAlerts()
    }
  }, [refreshAlerts])

  const markAllRead = useCallback(async () => {
    const now = Date.now()
    setAlerts((prev) => prev.map((a) => ({ ...a, readAt: a.readAt ?? now })))
    setUnreadCount(0)
    try {
      await api.markAllRead()
    } catch {
      refreshAlerts()
    }
  }, [refreshAlerts])

  const deleteAlert = useCallback(async (alertId) => {
    // Optimistic removal first — keep it in place regardless of API outcome so
    // the UI responds immediately. The scheduled poll will reconcile if needed.
    const wasUnread = alerts.some((a) => a.id === alertId && !a.readAt)
    setAlerts((prev) => prev.filter((a) => a.id !== alertId))
    if (wasUnread) setUnreadCount((c) => Math.max(0, c - 1))
    await api.deleteAlert(alertId).catch(() => {/* silent — optimistic state stands */})
  }, [alerts])

  const clearAllAlerts = useCallback(() => {
    // Wipe local state immediately; fire a single "delete all" on the server.
    setAlerts([])
    setUnreadCount(0)
    api.deleteAllAlerts().catch(() => {})
  }, [])

  const emitEvent = useCallback((payload) => api.emit(payload).catch(() => {}), [])

  return {
    unreadCount,
    alerts,
    loading,
    error,
    daemonOnline,
    markRead,
    markAllRead,
    deleteAlert,
    clearAllAlerts,
    refresh: refreshAlerts,
    emit: emitEvent,
  }
}
