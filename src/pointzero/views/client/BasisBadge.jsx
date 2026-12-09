// src/pointzero/views/client/BasisBadge.jsx — where a fact came from, as the
// same pill everywhere (Client Discovery update CD-5, UX-13): an icon and a
// word, never colour alone.

import { CircleDashed } from 'lucide-react'
import { BASIS } from '../../core/clientDiscovery.js'
import { BASIS_ICON } from './basisIcons.js'
import { Chip } from '../../design/components/Badge.jsx'
import { Tag } from '../../design/components/Tag.jsx'

// The library Chip's tone for each state: the same tints as BASIS[...].cls.
// Unknown has no tint (white with a field edge), so it is the outline Tag.
const TONE = { 'known-client': 'build', 'known-public': 'primary', assumed: 'provisional', unavailable: 'neutral' }

export default function BasisBadge({ state, short = false }) {
  const b = BASIS[state] ?? BASIS.unknown
  const Icon = BASIS_ICON[state] ?? CircleDashed
  const text = short ? b.short : b.label
  const tone = TONE[state]
  return tone
    ? <Chip tone={tone} icon={Icon} className="font-normal">{text}</Chip>
    : <Tag icon={Icon}>{text}</Tag>
}
