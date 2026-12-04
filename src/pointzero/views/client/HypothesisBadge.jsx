// src/pointzero/views/client/HypothesisBadge.jsx — a hypothesis's evidence
// status as the same pill everywhere (CD-5): an icon and a word, never colour
// alone. "Hypothesis" until it is checked. `chevron` marks it as a picker.

import { CircleHelp, MessageSquareQuote, Globe, CheckCircle2, XCircle, ChevronDown } from 'lucide-react'
import { STATUS } from '../../core/hypotheses.js'

const ICON = { assumed: CircleHelp, 'client-reported': MessageSquareQuote, sourced: Globe, validated: CheckCircle2, invalidated: XCircle }

export default function HypothesisBadge({ status, chevron = false }) {
  const st = STATUS[status] ?? STATUS.assumed
  const Icon = ICON[status] ?? CircleHelp
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-pill border border-transparent px-2 py-0.5 text-caption font-normal text-ink-soft ${st.cls}`}>
      <Icon size={12} strokeWidth={1.5} aria-hidden="true" />
      {st.label}
      {chevron && <ChevronDown size={12} strokeWidth={1.5} aria-hidden="true" />}
    </span>
  )
}
