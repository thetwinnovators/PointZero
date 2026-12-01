// Stand-in for src/components/DaemonStatusPill.jsx in the PointZero build.
//
// The real pill reads FlowAgent's DaemonStatusProvider, which polls the
// launcher, and links to FlowAgent's System page. PointZero's server serves
// the app itself, so it checks /api/health directly. Same look, same wording
// for the offline case, minus the link to a page PointZero does not have.

import { useEffect, useState } from 'react'

export default function DaemonStatusPill({ feature = 'this feature' }) {
  const [state, setState] = useState('unknown')

  useEffect(() => {
    let alive = true
    const check = async () => {
      try {
        const r = await fetch('/api/health', { cache: 'no-store' })
        if (alive) setState(r.ok ? 'online' : 'offline')
      } catch {
        if (alive) setState('offline')
      }
    }
    check()
    const id = setInterval(check, 15_000)
    return () => { alive = false; clearInterval(id) }
  }, [])

  if (state === 'unknown') return null
  if (state === 'online') {
    return (
      <div className="inline-flex items-center gap-2 text-[11px] text-emerald-400/70 mb-4">
        <span className="size-1.5 rounded-full bg-emerald-500 flex-shrink-0" />
        Server running — {feature} active
      </div>
    )
  }
  return (
    <div className="inline-flex items-center gap-2 text-[11px] text-amber-400/70 mb-4">
      <span className="size-1.5 rounded-full bg-amber-500 flex-shrink-0" />
      Server offline — changes saved locally
    </div>
  )
}
