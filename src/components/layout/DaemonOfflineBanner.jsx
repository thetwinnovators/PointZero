import { useRef, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, Play, Loader2 } from 'lucide-react'
import { useDaemonStatusContext } from '../../context/DaemonStatusContext.jsx'
import { emit } from '../../notifications/notificationsApi.js'

export default function DaemonOfflineBanner() {
  const { state, start } = useDaemonStatusContext()

  const prevStateRef = useRef(state)
  useEffect(() => {
    const prev = prevStateRef.current
    prevStateRef.current = state
    if (prev === state) return  // no transition

    if (state === 'offline' && prev !== 'offline' && prev !== 'unknown') {
      emit({
        eventType: 'daemon_offline',
        severity: 'warning',
        title: 'FlowAI daemon went offline',
        sourceType: 'launcher',
      }).catch(() => {})
    } else if (state === 'degraded' && prev !== 'degraded') {
      emit({
        eventType: 'daemon_degraded',
        severity: 'warning',
        title: 'FlowAI daemon is degraded',
        sourceType: 'launcher',
      }).catch(() => {})
    }
  }, [state])

  // Suppress banner until first poll resolves — avoids false offline flash on mount
  if (state === 'unknown' || state === 'online' || state === 'paused' || state === 'degraded') return null

  const isStarting = state === 'starting' || state === 'stopping'

  return (
    <div
      className="flex items-center gap-3 px-4 py-2 text-[12px] flex-shrink-0"
      style={{
        background: 'rgba(245,158,11,0.13)',
        borderBottom: '1px solid rgba(245,158,11,0.32)',
        borderTop: '1px solid rgba(245,158,11,0.18)',
      }}
    >
      <AlertTriangle size={13} className="text-amber-400 flex-shrink-0" />
      <span className="text-amber-200/90 flex-1 min-w-0 truncate">
        FlowAI daemon is offline. Start it to enable scheduled tasks, notifications, and operator tools.
      </span>
      <button
        onClick={start}
        disabled={isStarting}
        className="flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-medium transition-all disabled:opacity-50 flex-shrink-0"
        style={{ background: 'rgba(245,158,11,0.22)', border: '1px solid rgba(245,158,11,0.50)', color: 'rgba(253,230,138,1)' }}
      >
        {isStarting
          ? <><Loader2 size={11} className="animate-spin" /> Starting…</>
          : <><Play size={11} /> Start daemon</>}
      </button>
      <Link
        to="/system"
        className="text-[11px] text-amber-300/50 hover:text-amber-300/80 transition-colors flex-shrink-0 underline"
      >
        Diagnostics
      </Link>
    </div>
  )
}
