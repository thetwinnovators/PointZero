// src/pointzero/views/client/BasisBadge.jsx — where a fact came from, as the
// same pill everywhere (Client Discovery update CD-5, UX-13): an icon and a
// word, never colour alone. Its colours are the What you know legend's, from
// BASIS[...].cls, as on Define's source chip (user, 2026-12-09: "These pills
// should match the colors in the legend").

import { CircleDashed } from 'lucide-react'
import { BASIS } from '../../core/clientDiscovery.js'
import { BASIS_ICON } from './basisIcons.js'

// The library Chip's shape (Badge.jsx), with the legend's fill and edge.
const SHAPE = 'inline-flex items-center gap-1 rounded-pill border px-2 h-5 text-caption whitespace-nowrap'

export default function BasisBadge({ state, short = false }) {
  const b = BASIS[state] ?? BASIS.unknown
  const Icon = BASIS_ICON[state] ?? CircleDashed
  return (
    <span className={`${SHAPE} ${b.cls}`}>
      <Icon size={13} strokeWidth={1.5} aria-hidden="true" />
      {short ? b.short : b.label}
    </span>
  )
}
