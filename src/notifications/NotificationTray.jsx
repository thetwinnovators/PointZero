// src/notifications/NotificationTray.jsx
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { CheckCheck, Bell } from 'lucide-react'
import { resolveAlertDestination } from './resolveAlertDestination.js'

const SEVERITY_EMOJI = { info: 'ℹ️', success: '✅', warning: '⚠️', critical: '🔴' }

function timeAgo(ms) {
  const diff = Date.now() - ms
  if (diff < 60_000) return 'just now'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return `${Math.floor(diff / 86_400_000)}d ago`
}

export default function NotificationTray({ anchorRef, alerts = [], loading, onMarkRead, onMarkAllRead, onClose }) {
  const trayRef  = useRef(null)
  const navigate = useNavigate()

  // Position below the anchor button
  const anchorRect = anchorRef.current?.getBoundingClientRect()
  const style = anchorRect ? {
    position: 'fixed',
    top:   anchorRect.bottom + 6,
    right: window.innerWidth - anchorRect.right,
    zIndex: 9999,
  } : { display: 'none' }

  // Close on outside click or Escape
  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose() }
    function onClick(e) {
      if (trayRef.current && !trayRef.current.contains(e.target) &&
          anchorRef.current && !anchorRef.current.contains(e.target)) {
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onClick)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onClick)
    }
  }, [onClose, anchorRef])

  function handleAlertClick(alert) {
    onMarkRead(alert.id)
    navigate(resolveAlertDestination(alert))
    onClose()
  }

  return createPortal(
    <div
      ref={trayRef}
      style={{ ...style, background: 'var(--color-bg-surface, #1a1a2e)' }}
      className="w-80 rounded-xl border border-white/10 shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.06]">
        <span className="text-sm font-medium text-white/80">Alerts</span>
        <button
          onClick={onMarkAllRead}
          className="flex items-center gap-1 text-xs text-white/40 hover:text-white/70 transition-colors"
        >
          <CheckCheck size={12} />
          Mark all read
        </button>
      </div>

      {/* Alert list */}
      <div className="max-h-80 overflow-y-auto">
        {loading && alerts.length === 0 && (
          <div className="px-4 py-6 text-center text-xs text-white/30">Loading…</div>
        )}
        {!loading && alerts.length === 0 && (
          <div className="px-4 py-6 text-center text-xs text-white/30">
            <Bell size={20} className="mx-auto mb-2 opacity-30" />
            No alerts yet
          </div>
        )}
        {alerts.map((alert) => (
          <button
            key={alert.id}
            onClick={() => handleAlertClick(alert)}
            className="w-full text-left px-4 py-3 border-b border-white/[0.04] hover:bg-white/[0.03] transition-colors flex items-start gap-2"
          >
            <span className="text-sm mt-0.5 flex-shrink-0">{SEVERITY_EMOJI[alert.severity] ?? 'ℹ️'}</span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5">
                {!alert.readAt && <span className="w-1.5 h-1.5 rounded-full bg-purple-400 flex-shrink-0 mt-0.5" />}
                <p className="text-xs font-medium text-white/85 truncate">{alert.title}</p>
              </div>
              <p className="text-[11px] text-white/35 mt-0.5">{timeAgo(alert.occurredAt)}</p>
            </div>
          </button>
        ))}
      </div>

      {/* Footer */}
      <div className="px-4 py-2.5 border-t border-white/[0.06] text-center">
        <button
          onClick={() => { navigate('/alerts'); onClose() }}
          className="text-xs text-purple-400 hover:text-purple-300 transition-colors"
        >
          View all alerts →
        </button>
      </div>
    </div>,
    document.body,
  )
}
