// src/pointzero/views/client/BasisBadge.jsx — where a fact came from, as the
// same pill everywhere (Client Discovery update CD-5, UX-13): an icon and a
// word, never colour alone.

import { MessageSquareQuote, Globe, CircleHelp, CircleDashed } from 'lucide-react'
import { BASIS } from '../../core/clientDiscovery.js'

const BASIS_ICON = { 'known-client': MessageSquareQuote, 'known-public': Globe, assumed: CircleHelp, unknown: CircleDashed }

export default function BasisBadge({ state, short = false }) {
  const b = BASIS[state] ?? BASIS.unknown
  const Icon = BASIS_ICON[state] ?? CircleDashed
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-pill border px-2 py-0.5 text-caption font-normal text-ink-soft ${b.cls}`}>
      <Icon size={12} strokeWidth={1.5} aria-hidden="true" />
      {short ? b.short : b.label}
    </span>
  )
}
