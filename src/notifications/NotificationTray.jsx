// src/notifications/NotificationTray.jsx
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { Bell, X, Info, CheckCircle, AlertTriangle, AlertCircle, Trash2, ChevronRight, Check, Users } from 'lucide-react'
import { resolveAlertDestination } from './resolveAlertDestination.js'
import VirtualList from '../components/ui/VirtualList.jsx'
import { pendingApprovalsStore } from './pendingApprovalsStore.js'
import SharedInboxTab from '../components/share/SharedInboxTab.jsx'
import { useStoreSelector, pendingShareCount } from '../store/useStore.js'

// ── Severity tokens ───────────────────────────────────────────────────────────
const SEV = {
  info: {
    Icon: Info,
    iconBg:     'linear-gradient(135deg,rgba(99,102,241,0.2),rgba(168,85,247,0.12))',
    iconBorder: 'rgba(99,102,241,0.25)',
    iconColor:  'var(--color-info)',
    labelColor: 'rgba(167,139,250,0.7)',
    tagBg:      'rgba(99,102,241,0.18)', tagColor: 'var(--color-info)', tagBorder: 'rgba(99,102,241,0.25)',
  },
  success: {
    Icon: CheckCircle,
    iconBg:     'linear-gradient(135deg,rgba(13,148,136,0.18),rgba(6,182,212,0.1))',
    iconBorder: 'rgba(45,212,191,0.18)',
    iconColor:  'var(--color-success)',
    labelColor: 'rgba(45,212,191,0.7)',
    tagBg:      'rgba(13,148,136,0.18)', tagColor: 'var(--color-success)', tagBorder: 'rgba(45,212,191,0.2)',
  },
  warning: {
    Icon: AlertTriangle,
    iconBg:     'linear-gradient(135deg,rgba(245,158,11,0.2),rgba(251,191,36,0.1))',
    iconBorder: 'rgba(245,158,11,0.25)',
    iconColor:  'var(--color-warning)',
    labelColor: 'rgba(251,191,36,0.75)',
    tagBg:      'rgba(245,158,11,0.18)', tagColor: 'var(--color-warning)', tagBorder: 'rgba(245,158,11,0.25)',
  },
  critical: {
    Icon: AlertCircle,
    iconBg:     'linear-gradient(135deg,rgba(239,68,68,0.2),rgba(220,38,38,0.1))',
    iconBorder: 'rgba(239,68,68,0.25)',
    iconColor:  'var(--color-danger)',
    labelColor: 'rgba(248,113,113,0.8)',
    tagBg:      'rgba(239,68,68,0.18)', tagColor: 'var(--color-danger)', tagBorder: 'rgba(239,68,68,0.25)',
  },
}

function timeAgo(ms) {
  const diff = Date.now() - ms
  if (diff < 60_000)     return 'just now'
  if (diff < 3_600_000)  return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return `${Math.floor(diff / 86_400_000)}d ago`
}

// ── Alert row ─────────────────────────────────────────────────────────────────
function AlertRow({ alert, onClick, onDelete }) {
  const isUnread = alert.readAt == null
  const s = SEV[alert.severity] ?? SEV.info
  const label = alert.sourceLabel ?? alert.category ?? alert.sourceType ?? alert.severity?.toUpperCase()
  const { Icon } = s

  // entityTitle = task/workflow name resolved by the daemon (new alerts).
  // Fallback: strip the event-type prefix from alert.title for old alerts that
  // were created before the daemon stored entity_title (e.g. "Task completed: My Task" → "My Task").
  const _stripped = !alert.entityTitle && alert.title
    ? alert.title.replace(/^(?:Task (?:completed|failed|started)|Workflow (?:completed|failed)|Approval needed):\s*/i, '').trim()
    : null
  const displayTitle   = alert.entityTitle ?? (_stripped && _stripped !== alert.title ? _stripped : alert.title)
  const showEventLabel = displayTitle !== alert.title

  const bodyText = alert.resultSummary ?? alert.body
  const durationLabel = alert.durationMs != null
    ? `${(alert.durationMs / 1000).toFixed(1).replace(/\.0$/, '')}s`
    : null

  return (
    <div
      className="group relative flex items-center border-b transition-colors hover:bg-white/[0.03]"
      style={{ borderColor: 'rgba(255,255,255,0.05)', opacity: isUnread ? 1 : 0.45 }}
    >
      {isUnread && (
        <span style={{
          position: 'absolute', left: 5, top: '50%', transform: 'translateY(-50%)',
          width: 5, height: 5, borderRadius: '50%', background: '#0d9488',
        }} />
      )}

      {/* Clickable body */}
      <button onClick={onClick} className="flex items-start gap-3 flex-1 min-w-0 text-left pl-5 pr-2 py-3.5">
        {/* Severity icon */}
        <span
          className="flex-shrink-0 flex items-center justify-center rounded-lg mt-0.5"
          style={{ width: 34, height: 34, background: s.iconBg, border: `1px solid ${s.iconBorder}` }}
        >
          <Icon size={14} style={{ color: s.iconColor }} />
        </span>

        {/* Content */}
        <div className="flex-1 min-w-0">
          {label && (
            <div className="text-[10px] font-semibold uppercase tracking-wide mb-0.5" style={{ color: s.labelColor }}>
              {label}
            </div>
          )}
          {showEventLabel && alert.eventType && (
            <div className="text-[10px] font-medium mb-0.5" style={{ color: 'rgba(255,255,255,0.4)' }}>
              {alert.eventType.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())}
            </div>
          )}
          <div className="text-[13px] font-semibold truncate" style={{ color: 'rgba(255,255,255,0.85)' }}>
            {displayTitle}
          </div>
          {bodyText || durationLabel ? (
            <div className="text-[11px] mt-0.5 leading-snug"
              style={{ color: 'rgba(255,255,255,0.38)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
              {bodyText}{durationLabel && bodyText ? ` • ${durationLabel}` : durationLabel}
            </div>
          ) : (
            <div className="text-[11px] mt-0.5" style={{ color: 'rgba(255,255,255,0.22)' }}>
              Tap to view details →
            </div>
          )}
          <div className="flex items-center gap-2 mt-1.5">
            {isUnread && (
              <span className="text-[10px] font-semibold px-[7px] py-0.5 rounded-sm"
                style={{ background: s.tagBg, color: s.tagColor, border: `1px solid ${s.tagBorder}` }}>
                New
              </span>
            )}
            <span className="text-[10px] ml-auto" style={{ color: 'rgba(255,255,255,0.2)' }}>
              {timeAgo(alert.occurredAt)}
            </span>
          </div>
        </div>

        {/* Navigation chevron */}
        <ChevronRight size={13} className="self-center flex-shrink-0 ml-1 opacity-20 group-hover:opacity-55 transition-opacity" />
      </button>

      {/* Delete — reveal on hover */}
      <button
        onClick={(e) => { e.stopPropagation(); onDelete(alert.id) }}
        className="flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity p-1.5 rounded-md hover:bg-white/[0.07] mr-2"
        title="Dismiss"
        style={{ color: 'rgba(255,255,255,0.3)' }}
      >
        <Trash2 size={12} />
      </button>
    </div>
  )
}

// ── Approval alert row ────────────────────────────────────────────────────────
// Renders inline Approve/Deny buttons when the pending approval is still live in
// the module-level store. Shows "no longer pending" if the store entry is gone.
function ApprovalAlertRow({ alert, onDelete }) {
  const approvalId = alert.metadata?.approvalId
  const [decided, setDecided] = useState(false)

  // isPending must be reactive — if the user approves via the modal while the
  // tray is open, the store entry is deleted and the buttons must clear.
  // A 1-second poll is cheap (the tray is small) and avoids coupling the store
  // to a React signal/event bus.
  const [isPending, setIsPending] = useState(
    () => Boolean(!decided && approvalId && pendingApprovalsStore.has(approvalId)),
  )
  useEffect(() => {
    if (!approvalId || decided) return
    const id = setInterval(() => {
      if (!pendingApprovalsStore.has(approvalId)) {
        setIsPending(false)
        clearInterval(id)
      }
    }, 1_000)
    return () => clearInterval(id)
  }, [approvalId, decided])

  function handleDecision(ok) {
    const entry = pendingApprovalsStore.get(approvalId)
    if (!entry) return
    setDecided(true)
    entry.resolve(ok)
  }

  return (
    <div
      className="group relative flex flex-col border-b pl-5 pr-2 py-3.5 transition-colors"
      style={{ borderColor: 'rgba(255,255,255,0.05)' }}
    >
      {/* Unread dot */}
      {alert.readAt == null && (
        <span style={{
          position: 'absolute', left: 5, top: 18,
          width: 5, height: 5, borderRadius: '50%', background: 'var(--color-warning)',
        }} />
      )}

      {/* Header row */}
      <div className="flex items-center gap-2 mb-1">
        <span
          className="flex-shrink-0 flex items-center justify-center rounded-lg"
          style={{ width: 28, height: 28, background: 'linear-gradient(135deg,rgba(245,158,11,0.2),rgba(251,191,36,0.1))', border: '1px solid rgba(245,158,11,0.25)' }}
        >
          <AlertTriangle size={13} style={{ color: 'var(--color-warning)' }} />
        </span>
        <div className="flex-1 min-w-0">
          <div className="text-[10px] font-semibold uppercase tracking-wide mb-0.5" style={{ color: 'rgba(251,191,36,0.75)' }}>
            Approval Required
          </div>
          <div className="text-[13px] font-semibold truncate" style={{ color: 'rgba(255,255,255,0.85)' }}>
            {alert.metadata?.toolName ?? alert.title}
          </div>
        </div>
        {/* Dismiss */}
        <button
          onClick={(e) => { e.stopPropagation(); onDelete(alert.id) }}
          className="flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity p-1.5 rounded-md hover:bg-white/[0.07]"
          title="Dismiss"
          style={{ color: 'rgba(255,255,255,0.3)' }}
        >
          <Trash2 size={12} />
        </button>
      </div>

      {/* Body */}
      {alert.body && (
        <div className="text-[11px] mb-2 leading-snug pl-9"
          style={{ color: 'rgba(255,255,255,0.40)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
          {alert.body}
        </div>
      )}

      {/* Action buttons */}
      <div className="flex items-center gap-2 pl-9">
        {decided ? (
          <span className="text-[11px]" style={{ color: 'rgba(255,255,255,0.35)' }}>Decision recorded</span>
        ) : isPending ? (
          <>
            <button
              onClick={() => handleDecision(false)}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors hover:bg-white/[0.06]"
              style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)', color: 'rgba(255,255,255,0.60)' }}
            >
              <X size={11} /> Deny
            </button>
            <button
              onClick={() => handleDecision(true)}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors"
              style={{ background: 'rgba(16,185,129,0.15)', border: '1px solid rgba(16,185,129,0.3)', color: 'rgba(110,231,183,0.9)' }}
            >
              <Check size={11} /> Approve
            </button>
          </>
        ) : (
          <span className="text-[11px]" style={{ color: 'rgba(255,255,255,0.25)' }}>No longer pending — action already resolved</span>
        )}
        <span className="text-[10px] ml-auto" style={{ color: 'rgba(255,255,255,0.2)' }}>
          {alert.occurredAt ? timeAgo(alert.occurredAt) : ''}
        </span>
      </div>
    </div>
  )
}

// ── Brief row (reuses same shell as BriefsDropdown.BriefItem) ─────────────────
function BriefRow({ brief, onClick }) {
  const isUnread = brief.readAt == null
  const isNews = brief.type === 'news_digest'

  const preview = (() => {
    const s = brief.sections?.find((s) => s.type === 'overview' || s.type === 'highlights')
    if (!s) return ''
    if (s.content) return s.content
    if (Array.isArray(s.items))
      return s.items.slice(0, 2).map((it) => (typeof it === 'string' ? it : (it?.text ?? ''))).join(' ')
    return ''
  })()

  return (
    <button
      onClick={onClick}
      className="w-full text-left flex items-start gap-3 px-4 py-3 border-b transition-colors hover:bg-white/[0.025]"
      style={{ borderColor: 'rgba(255,255,255,0.05)', opacity: isUnread ? 1 : 0.4, position: 'relative' }}
    >
      {isUnread && (
        <span style={{
          position: 'absolute', left: 5, top: '50%', transform: 'translateY(-50%)',
          width: 5, height: 5, borderRadius: '50%', background: '#0d9488', flexShrink: 0,
        }} />
      )}
      <span className="flex-shrink-0 flex items-center justify-center text-base rounded-lg"
        style={{
          width: 36, height: 36,
          background: isNews
            ? 'linear-gradient(135deg,rgba(99,102,241,0.2),rgba(168,85,247,0.12))'
            : 'linear-gradient(135deg,rgba(13,148,136,0.18),rgba(6,182,212,0.1))',
          border: isNews ? '1px solid rgba(99,102,241,0.25)' : '1px solid rgba(45,212,191,0.18)',
        }}>
        {isNews ? '📰' : '🧠'}
      </span>
      <div className="flex-1 min-w-0">
        <div className="text-[10px] font-semibold uppercase tracking-wide mb-0.5"
          style={{ color: isNews ? 'rgba(167,139,250,0.7)' : 'rgba(45,212,191,0.6)' }}>
          {isNews ? 'AI News Digest' : 'Topic Brief'}
        </div>
        <div className="text-[13px] font-semibold truncate" style={{ color: 'rgba(255,255,255,0.85)' }}>
          {brief.title}
        </div>
        {preview && (
          <div className="text-[12px] mt-1 leading-snug"
            style={{ color: 'rgba(255,255,255,0.35)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
            {preview}
          </div>
        )}
        <div className="flex items-center gap-2 mt-1.5">
          {isUnread && (
            <span className="text-[10px] font-semibold px-[7px] py-0.5 rounded-sm"
              style={isNews
                ? { background: 'rgba(99,102,241,0.18)', color: 'var(--color-info)', border: '1px solid rgba(99,102,241,0.25)' }
                : { background: 'rgba(13,148,136,0.18)', color: 'var(--color-success)', border: '1px solid rgba(45,212,191,0.2)' }}>
              {isNews ? 'Daily' : `+${brief.newItemCount ?? 0} new`}
            </span>
          )}
          <span className="text-[10px] ml-auto" style={{ color: 'rgba(255,255,255,0.2)' }}>
            {timeAgo(brief.generatedAt)}
          </span>
        </div>
      </div>
    </button>
  )
}

// ── Tray shell ────────────────────────────────────────────────────────────────
export default function NotificationTray({
  anchorRef, alerts = [], loading, onMarkRead, onMarkAllRead, onDeleteAlert, onClearAllAlerts, onClose,
  briefs = [], unreadBriefs = 0, onMarkBriefRead, onMarkAllBriefsRead, onOpenBrief, onViewAllBriefs,
}) {
  const trayRef = useRef(null)
  const navigate = useNavigate()

  const inboxShares = useStoreSelector((s) => s.inboxShares)
  const pendingShared = pendingShareCount(inboxShares)

  // Default to "alerts" tab; auto-switch to "briefs" only if alerts is empty and briefs has unread
  const defaultTab = alerts.length === 0 && unreadBriefs > 0 ? 'briefs' : 'alerts'
  const [tab, setTab] = useState(defaultTab)

  const anchorRect = anchorRef.current?.getBoundingClientRect()
  const posStyle = anchorRect
    ? { position: 'fixed', top: anchorRect.bottom + 6, right: window.innerWidth - anchorRect.right, zIndex: 9999 }
    : { display: 'none' }

  useEffect(() => {
    function onKey(e)  { if (e.key === 'Escape') onClose() }
    function onDown(e) {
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

  const unreadAlerts = alerts.filter((a) => !a.readAt).length

  return createPortal(
    <div ref={trayRef} style={{
      ...posStyle,
      width: 360,
      background: '#0b0e1a',
      border: '1px solid var(--color-border-subtle)',
      borderRadius: 'var(--radius-xl)',
      boxShadow: '0 24px 60px rgba(0,0,0,0.7)',
      overflow: 'hidden',
    }}>
      {/* Header — row 1: tabs + close */}
      <div className="flex items-center gap-1 px-4 pt-3 pb-2" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
        <div className="flex items-center gap-2 flex-1">
          {[
            { id: 'alerts', label: 'Alerts', count: unreadAlerts },
            { id: 'briefs', label: 'Briefs', count: unreadBriefs },
            { id: 'shared', label: 'Shared', count: pendingShared, icon: Users },
          ].map(({ id, label, count, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[12px] font-semibold transition-colors"
              style={tab === id
                ? { background: 'var(--color-border-subtle)', color: 'rgba(255,255,255,0.9)' }
                : { color: 'rgba(255,255,255,0.35)' }}
            >
              {Icon && <Icon size={11} />}
              {label}
              {count > 0 && (
                <span className="inline-flex items-center justify-center rounded-full text-[10px] font-bold"
                  style={{ background: 'linear-gradient(135deg,#0d9488,#6366f1)', color: '#fff', width: 16, height: 16, flexShrink: 0 }}>
                  {count}
                </span>
              )}
            </button>
          ))}
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded-md hover:bg-white/[0.06] transition-colors"
          style={{ color: 'rgba(255,255,255,0.35)' }}
          title="Close"
        >
          <X size={13} />
        </button>
      </div>

      {/* Header — row 2: contextual actions */}
      {(tab !== 'shared') && (
        <div className="flex items-center gap-3 px-4 pb-2.5 border-b" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
          <button
            onClick={tab === 'alerts' ? onMarkAllRead : onMarkAllBriefsRead}
            className="text-[11px] font-medium transition-opacity hover:opacity-100"
            style={{ color: 'rgba(45,212,191,0.7)' }}
          >
            Mark all read
          </button>
          {tab === 'alerts' && alerts.length > 0 && (
            <button
              onClick={onClearAllAlerts}
              className="text-[11px] font-medium transition-opacity hover:opacity-100"
              style={{ color: 'rgba(248,113,113,0.6)' }}
              title="Delete all alerts"
            >
              Clear all
            </button>
          )}
        </div>
      )}
      {tab === 'shared' && <div className="border-b" style={{ borderColor: 'var(--color-bg-glass-strong)' }} />}

      {/* Content */}
      <div style={{ height: 380, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        {tab === 'alerts' ? (
          <>
            {loading && alerts.length === 0 && (
              <div className="px-4 py-6 text-center text-[12px]" style={{ color: 'rgba(255,255,255,0.25)' }}>Loading…</div>
            )}
            {!loading && alerts.length === 0 && (
              <div className="px-4 py-6 text-center text-[12px]" style={{ color: 'rgba(255,255,255,0.25)' }}>
                <Bell size={20} className="mx-auto mb-2 opacity-30" />
                No alerts yet
              </div>
            )}
            {alerts.length > 0 && (() => {
              // task_completed is toast-only — never shown as a persistent tray item.
              const trayAlerts = alerts.filter(a => a.eventType !== 'task_completed')
              return trayAlerts.length === 0 ? null : (
              <VirtualList
                items={trayAlerts}
                estimateRowHeight={(index) => trayAlerts[index]?.eventType === 'approval_required' ? 110 : 72}
                style={{ height: '100%', minHeight: 0 }}
                renderRow={(alert) => (
                  alert.eventType === 'approval_required'
                    ? <ApprovalAlertRow
                        key={alert.id}
                        alert={alert}
                        onDelete={onDeleteAlert}
                      />
                    : <AlertRow
                        key={alert.id}
                        alert={alert}
                        onClick={() => handleAlertClick(alert)}
                        onDelete={onDeleteAlert}
                      />
                )}
              />
              )
            })()}
          </>
        ) : tab === 'briefs' ? (
          <>
            {briefs.length === 0 && (
              <div className="px-4 py-6 text-center text-[12px]" style={{ color: 'rgba(255,255,255,0.25)' }}>
                No briefs yet — save 3+ items to a topic to get your first brief.
              </div>
            )}
            {briefs.map((brief) => (
              <BriefRow
                key={brief.id}
                brief={brief}
                onClick={() => { onMarkBriefRead(brief.id); onOpenBrief?.(brief) }}
              />
            ))}
          </>
        ) : (
          <div className="flex-1 overflow-y-auto">
            <SharedInboxTab />
          </div>
        )}
      </div>

      {/* Footer */}
      <button
        onClick={() => {
          if (tab === 'alerts') { navigate('/alerts'); onClose() }
          else if (tab === 'briefs') { onViewAllBriefs?.() }
          else { navigate('/alerts?tab=shared-with-me'); onClose() }
        }}
        className="w-full px-4 py-2.5 text-center border-t transition-colors hover:bg-white/[0.03]"
        style={{ borderColor: 'var(--color-bg-glass-strong)' }}
      >
        <span className="text-[11px]" style={{ color: 'rgba(255,255,255,0.4)' }}>
          {tab === 'alerts' ? 'View all alerts →' : tab === 'briefs' ? 'View all briefs →' : 'Open Shared with me →'}
        </span>
      </button>
    </div>,
    document.body,
  )
}
