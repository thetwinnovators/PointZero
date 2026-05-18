// src/notifications/NotificationTray.jsx
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { Bell } from 'lucide-react'
import { resolveAlertDestination } from './resolveAlertDestination.js'

// ── Severity → visual tokens ──────────────────────────────────────────────────
const SEV = {
  info: {
    emoji: 'ℹ️',
    iconBg:     'linear-gradient(135deg,rgba(99,102,241,0.2),rgba(168,85,247,0.12))',
    iconBorder: 'rgba(99,102,241,0.25)',
    labelColor: 'rgba(167,139,250,0.7)',
    tagBg:      'rgba(99,102,241,0.18)',
    tagColor:   '#a5b4fc',
    tagBorder:  'rgba(99,102,241,0.25)',
  },
  success: {
    emoji: '✅',
    iconBg:     'linear-gradient(135deg,rgba(13,148,136,0.18),rgba(6,182,212,0.1))',
    iconBorder: 'rgba(45,212,191,0.18)',
    labelColor: 'rgba(45,212,191,0.7)',
    tagBg:      'rgba(13,148,136,0.18)',
    tagColor:   '#2dd4bf',
    tagBorder:  'rgba(45,212,191,0.2)',
  },
  warning: {
    emoji: '⚠️',
    iconBg:     'linear-gradient(135deg,rgba(245,158,11,0.2),rgba(251,191,36,0.1))',
    iconBorder: 'rgba(245,158,11,0.25)',
    labelColor: 'rgba(251,191,36,0.75)',
    tagBg:      'rgba(245,158,11,0.18)',
    tagColor:   '#fbbf24',
    tagBorder:  'rgba(245,158,11,0.25)',
  },
  critical: {
    emoji: '🔴',
    iconBg:     'linear-gradient(135deg,rgba(239,68,68,0.2),rgba(220,38,38,0.1))',
    iconBorder: 'rgba(239,68,68,0.25)',
    labelColor: 'rgba(248,113,113,0.8)',
    tagBg:      'rgba(239,68,68,0.18)',
    tagColor:   '#f87171',
    tagBorder:  'rgba(239,68,68,0.25)',
  },
}

function timeAgo(ms) {
  const diff = Date.now() - ms
  if (diff < 60_000)      return 'just now'
  if (diff < 3_600_000)   return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000)  return `${Math.floor(diff / 3_600_000)}h ago`
  return `${Math.floor(diff / 86_400_000)}d ago`
}

// ── Single alert row ──────────────────────────────────────────────────────────
function AlertItem({ alert, onClick }) {
  const isUnread = alert.readAt == null
  const s = SEV[alert.severity] ?? SEV.info
  const label = alert.category ?? alert.source ?? alert.severity?.toUpperCase()

  return (
    <button
      onClick={onClick}
      className="w-full text-left flex items-start gap-3 px-4 py-3 border-b transition-colors hover:bg-white/[0.025]"
      style={{ borderColor: 'rgba(255,255,255,0.05)', opacity: isUnread ? 1 : 0.4, position: 'relative' }}
    >
      {/* Unread dot */}
      {isUnread && (
        <span style={{
          position: 'absolute', left: 5, top: '50%', transform: 'translateY(-50%)',
          width: 5, height: 5, borderRadius: '50%', background: '#0d9488', flexShrink: 0,
        }} />
      )}

      {/* Severity icon box */}
      <span
        className="flex-shrink-0 flex items-center justify-center text-base rounded-[10px]"
        style={{ width: 36, height: 36, background: s.iconBg, border: `1px solid ${s.iconBorder}` }}
      >
        {s.emoji}
      </span>

      {/* Body */}
      <div className="flex-1 min-w-0">
        {label && (
          <div className="text-[10px] font-semibold uppercase tracking-wide mb-0.5" style={{ color: s.labelColor }}>
            {label}
          </div>
        )}
        <div className="text-[13px] font-semibold truncate" style={{ color: 'rgba(255,255,255,0.85)' }}>
          {alert.title}
        </div>
        {alert.body && (
          <div
            className="text-[12px] mt-1 leading-snug"
            style={{
              color: 'rgba(255,255,255,0.35)',
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
          >
            {alert.body}
          </div>
        )}
        <div className="flex items-center gap-2 mt-1.5">
          {isUnread && (
            <span
              className="text-[10px] font-semibold px-[7px] py-0.5 rounded-[5px]"
              style={{ background: s.tagBg, color: s.tagColor, border: `1px solid ${s.tagBorder}` }}
            >
              New
            </span>
          )}
          <span className="text-[10px] ml-auto" style={{ color: 'rgba(255,255,255,0.2)' }}>
            {timeAgo(alert.occurredAt)}
          </span>
        </div>
      </div>
    </button>
  )
}

// ── Tray shell ────────────────────────────────────────────────────────────────
export default function NotificationTray({ anchorRef, alerts = [], loading, onMarkRead, onMarkAllRead, onClose }) {
  const trayRef = useRef(null)
  const navigate = useNavigate()

  const anchorRect = anchorRef.current?.getBoundingClientRect()
  const posStyle = anchorRect
    ? { position: 'fixed', top: anchorRect.bottom + 6, right: window.innerWidth - anchorRect.right, zIndex: 9999 }
    : { display: 'none' }

  useEffect(() => {
    function onKey(e)   { if (e.key === 'Escape') onClose() }
    function onDown(e)  {
      if (trayRef.current && !trayRef.current.contains(e.target) &&
          anchorRef.current && !anchorRef.current.contains(e.target)) onClose()
    }
    document.addEventListener('keydown',   onKey)
    document.addEventListener('mousedown', onDown)
    return () => {
      document.removeEventListener('keydown',   onKey)
      document.removeEventListener('mousedown', onDown)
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
      style={{
        ...posStyle,
        width: 340,
        background: '#0b0e1a',
        border: '1px solid rgba(255,255,255,0.10)',
        borderRadius: 14,
        boxShadow: '0 24px 60px rgba(0,0,0,0.7)',
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
        <span className="text-[13px] font-bold" style={{ color: 'rgba(255,255,255,0.85)' }}>Alerts</span>
        <button
          onClick={onMarkAllRead}
          className="text-[11px] font-medium transition-opacity hover:opacity-100"
          style={{ color: 'rgba(45,212,191,0.7)' }}
        >
          Mark all read
        </button>
      </div>

      {/* List */}
      <div style={{ maxHeight: 380, overflowY: 'auto' }}>
        {loading && alerts.length === 0 && (
          <div className="px-4 py-6 text-center text-[12px]" style={{ color: 'rgba(255,255,255,0.25)' }}>
            Loading…
          </div>
        )}
        {!loading && alerts.length === 0 && (
          <div className="px-4 py-6 text-center text-[12px]" style={{ color: 'rgba(255,255,255,0.25)' }}>
            <Bell size={20} className="mx-auto mb-2 opacity-30" />
            No alerts yet
          </div>
        )}
        {alerts.map((alert) => (
          <AlertItem key={alert.id} alert={alert} onClick={() => handleAlertClick(alert)} />
        ))}
      </div>

      {/* Footer */}
      <button
        onClick={() => { navigate('/alerts'); onClose() }}
        className="w-full px-4 py-2.5 text-center border-t transition-colors hover:bg-white/[0.03]"
        style={{ borderColor: 'rgba(255,255,255,0.06)' }}
      >
        <span className="text-[11px]" style={{ color: 'rgba(255,255,255,0.4)' }}>
          View all alerts →
        </span>
      </button>
    </div>,
    document.body,
  )
}
