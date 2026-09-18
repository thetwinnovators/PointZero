import type { IntegrationStatus } from '../types.js'

/**
 * Six states, and the three quiet ones are the point.
 *
 * "Disconnected" used to cover everything that was not working, which made
 * three different situations look identical: a credential that had expired, one
 * nobody had ever set up, and one the daemon could not check. They call for
 * three different responses — reconnect, connect, and look at the daemon — and
 * the middle one was the only response the screen ever suggested.
 *
 * That cost real time. The daemon could not complete a TLS handshake with
 * Google for weeks; every card said Disconnected; the grant was valid the whole
 * time, and every reconnect answered a question nobody had asked. `unknown`
 * exists so that never reads as a broken account again.
 *
 * The label carries the meaning, not the colour. This screen is read in
 * daylight on a laptop and the dot is six pixels across.
 */
const CONFIG: Record<IntegrationStatus, { label: string; color: string; dot: string; title: string }> = {
  connected: {
    label: 'Connected', color: 'text-teal-300', dot: 'bg-teal-400',
    title: 'Checked just now by using the connection.',
  },
  disconnected: {
    label: 'Disconnected', color: 'text-white/40', dot: 'bg-white/30',
    title: 'Checked, and it does not work. Reconnecting is the right response.',
  },
  error: {
    label: 'Error', color: 'text-rose-300', dot: 'bg-rose-400',
    title: 'The connection reported an error.',
  },
  pending: {
    label: 'Pending', color: 'text-amber-300', dot: 'bg-amber-400 animate-pulse',
    title: 'Waiting on something.',
  },
  unconfigured: {
    label: 'Not set up', color: 'text-white/35', dot: 'bg-white/20',
    title: 'Nobody has set this up yet. This is not a fault.',
  },
  unknown: {
    // Deliberately amber rather than grey. This is a state that needs somebody
    // to look at it, and grey reads as "off" — which is the wrong conclusion
    // and the exact one this state exists to prevent.
    label: 'Can’t check', color: 'text-amber-300/80', dot: 'bg-amber-400/60',
    title: 'The check could not run, so nothing here says whether it works. '
      + 'This is about this machine, not about your account.',
  },
}

export function IntegrationStatusBadge({ status }: { status: IntegrationStatus }) {
  const c = CONFIG[status] ?? CONFIG.unknown
  return (
    <span
      title={c.title}
      className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${c.color}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${c.dot}`} />
      {c.label}
    </span>
  )
}
