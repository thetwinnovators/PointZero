// src/pointzero/design/components/Badge.jsx — status chips and verdict badges.
//
// Colour is never the only signal (PRD §7.4): every badge has an icon and a
// text label, and the text is always ink on a tint.

import { ClipboardList } from 'lucide-react'
import { VERDICTS, STATUSES } from './badgeTables.js'

// A fill, no outline: the border is transparent so the size holds and high-contrast mode still draws it.
const CHIP = 'inline-flex items-center gap-1 rounded-pill border border-transparent px-2 h-5 text-caption whitespace-nowrap'

/**
 * `provisional` (a reason string): the verdict rests on input the person has
 * not reviewed (UA-4), so it is labelled Provisional, with the reason on hover.
 */
export function VerdictBadge({ verdict, title, provisional = null }) {
  const v = VERDICTS[verdict]
  if (!v) return null
  const Icon = v.icon
  return (
    <span className={`${CHIP} ${v.cls}`} title={[title, provisional && `Provisional: ${provisional}`].filter(Boolean).join('\n') || undefined}>
      <Icon size={13} strokeWidth={1.5} aria-hidden="true" />
      <span>{v.label}{provisional ? ' (provisional)' : ''}</span>
    </span>
  )
}

/** "Pending review" (unattended update UA-3, §2.7): icon and text on a Copilot fill. */
export function PendingReview({ label = 'Pending review', title }) {
  return (
    <span className={`${CHIP} bg-copilot-soft text-ink`} title={title || undefined}>
      <ClipboardList size={13} strokeWidth={1.5} aria-hidden="true" />
      <span>{label}</span>
    </span>
  )
}

export function StatusChip({ status }) {
  const s = STATUSES[status] ?? STATUSES.draft
  const Icon = s.icon
  const tone = status === 'failed' ? 'bg-drop-tint' : 'bg-subtle'
  return (
    <span className={`${CHIP} ${tone} text-ink`}>
      <Icon size={13} strokeWidth={1.5} className={s.spin ? 'animate-spin' : undefined} aria-hidden="true" />
      <span>{s.label}</span>
    </span>
  )
}

// Chip tones (rollout, 2026-12-09: the semantic and verdict tints added). Text
// stays ink on every tint; the icon and the words carry the meaning.
const CHIP_TONES = {
  neutral: 'bg-subtle',
  primary: 'bg-primary-tint',
  copilot: 'bg-copilot-soft',
  agent: 'bg-copilot-soft',
  provisional: 'bg-provisional-tint',
  success: 'bg-success-tint',
  warning: 'bg-warning-tint',
  error: 'bg-error-tint',
  info: 'bg-info-tint',
  build: 'bg-build-tint',
  validate: 'bg-validate-tint',
  park: 'bg-park-tint',
  drop: 'bg-drop-tint',
}

/** A small state label: a tinted pill with an optional icon. `title` explains it on hover. */
export function Chip({ icon: Icon, children, tone = 'neutral', title, className = '' }) {
  return (
    <span title={title} className={`${CHIP} ${CHIP_TONES[tone] ?? CHIP_TONES.neutral} text-ink ${className}`}>
      {Icon && <Icon size={13} strokeWidth={1.5} aria-hidden="true" />}
      {children}
    </span>
  )
}
