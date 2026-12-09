// src/pointzero/views/client/HypothesisBadge.jsx — a hypothesis's evidence
// status as the same pill everywhere (CD-5): an icon and a word, never colour
// alone. "Hypothesis" until it is checked. `chevron` marks it as a picker.

import { CircleHelp, MessageSquareQuote, Globe, CheckCircle2, XCircle, ChevronDown } from 'lucide-react'
import { STATUS } from '../../core/hypotheses.js'
import { Chip } from '../../design/components/Badge.jsx'

const ICON = { assumed: CircleHelp, 'client-reported': MessageSquareQuote, sourced: Globe, validated: CheckCircle2, invalidated: XCircle }
// The library Chip's tone for each status: the same tints as STATUS[...].cls.
const TONE = { assumed: 'provisional', 'client-reported': 'validate', sourced: 'primary', validated: 'build', invalidated: 'drop' }

export default function HypothesisBadge({ status, chevron = false }) {
  const st = STATUS[status] ?? STATUS.assumed
  const Icon = ICON[status] ?? CircleHelp
  return (
    <Chip tone={TONE[status] ?? TONE.assumed} icon={Icon} className="font-normal">
      {st.label}
      {chevron && <ChevronDown size={13} strokeWidth={1.5} aria-hidden="true" />}
    </Chip>
  )
}
