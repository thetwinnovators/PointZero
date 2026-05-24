// src/components/DaemonStatusPill.jsx
// Compact inline status pill for daemon-dependent views.
// Shows green when online, amber when offline — links to /system for controls.
// Reads from DaemonStatusContext so no extra polling occurs.

import { Link } from 'react-router-dom'
import { useDaemonStatusContext } from '../context/DaemonStatusContext.jsx'

export default function DaemonStatusPill({ feature = 'this feature' }) {
  const { state } = useDaemonStatusContext()
  const isOnline = state === 'online' || state === 'paused' || state === 'degraded'

  // Don't flash "offline" before the first poll resolves
  if (state === 'unknown') return null

  if (isOnline) {
    return (
      <div className="inline-flex items-center gap-2 text-[11px] text-emerald-400/70 mb-4">
        <span className="size-1.5 rounded-full bg-emerald-500 flex-shrink-0" />
        Daemon running — {feature} active
      </div>
    )
  }

  const isTransitioning = state === 'starting' || state === 'stopping'

  return (
    <div className="inline-flex items-center gap-2 text-[11px] text-amber-400/70 mb-4">
      <span className={`size-1.5 rounded-full flex-shrink-0 ${isTransitioning ? 'bg-amber-400/60 animate-pulse' : 'bg-amber-500'}`} />
      Daemon offline — changes saved locally
      <Link to="/system" className="underline hover:text-amber-300/90 transition-colors">
        Open System
      </Link>
    </div>
  )
}
