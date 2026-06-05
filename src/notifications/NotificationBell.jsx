// src/notifications/NotificationBell.jsx
import { useRef, useState } from 'react'
import { Bell } from 'lucide-react'
import { useNotifications } from './useNotifications.js'
import { useStoreActions, useStoreSelector, allBriefsSorted, unreadBriefCount } from '../store/useStore.js'
import NotificationTray from './NotificationTray.jsx'

export default function NotificationBell({ onOpenBrief, onViewAllBriefs }) {
  const [trayOpen, setTrayOpen] = useState(false)
  const btnRef = useRef(null)

  const { unreadCount, alerts, loading, markRead, markAllRead, deleteAlert, clearAllAlerts } =
    useNotifications({ trayOpen })

  const briefs = useStoreSelector(s => s.briefs)
  const { markBriefRead, markAllBriefsRead } = useStoreActions()
  const sortedBriefs = allBriefsSorted(briefs)
  const unreadBriefs = unreadBriefCount(briefs)
  const totalUnread  = unreadCount + unreadBriefs

  return (
    <>
      <button
        ref={btnRef}
        onClick={() => setTrayOpen((v) => !v)}
        className={`btn p-2 relative ${trayOpen ? 'bg-white/[0.06]' : ''}`}
        aria-label="Notifications"
        aria-expanded={trayOpen}
      >
        <Bell size={15} />
        {totalUnread > 0 && (
          <span
            className="absolute flex items-center justify-center text-[10px] font-bold text-white leading-none"
            style={{
              top: -4, right: -4,
              minWidth: 16, height: 16, borderRadius: 'var(--radius-md)', padding: '0 3px',
              background: 'linear-gradient(135deg,#0d9488,#6366f1)',
              border: '2px solid var(--color-bg, #070a14)',
            }}
          >
            {totalUnread > 99 ? '99+' : totalUnread}
          </span>
        )}
      </button>

      {trayOpen && (
        <NotificationTray
          anchorRef={btnRef}
          alerts={alerts}
          loading={loading}
          onMarkRead={markRead}
          onMarkAllRead={markAllRead}
          onDeleteAlert={deleteAlert}
          onClearAllAlerts={clearAllAlerts}
          onClose={() => setTrayOpen(false)}
          briefs={sortedBriefs}
          unreadBriefs={unreadBriefs}
          onMarkBriefRead={markBriefRead}
          onMarkAllBriefsRead={markAllBriefsRead}
          onOpenBrief={(b) => { setTrayOpen(false); onOpenBrief?.(b) }}
          onViewAllBriefs={() => { setTrayOpen(false); onViewAllBriefs?.() }}
        />
      )}
    </>
  )
}
