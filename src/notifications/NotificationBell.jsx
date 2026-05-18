// src/notifications/NotificationBell.jsx
import { useRef, useState } from 'react'
import { Bell } from 'lucide-react'
import { useNotifications } from './useNotifications.js'
import NotificationTray from './NotificationTray.jsx'

export default function NotificationBell() {
  const [trayOpen, setTrayOpen] = useState(false)
  const btnRef = useRef(null)

  const { unreadCount, alerts, loading, markRead, markAllRead } =
    useNotifications({ trayOpen })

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
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-0.5 rounded-full bg-purple-500 text-white text-[9px] font-bold flex items-center justify-center leading-none">
            {unreadCount > 99 ? '99+' : unreadCount}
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
          onClose={() => setTrayOpen(false)}
        />
      )}
    </>
  )
}
