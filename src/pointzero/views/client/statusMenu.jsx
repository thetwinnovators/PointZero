// src/pointzero/views/client/statusMenu.jsx — a hypothesis's evidence status as
// ChipMenu choices (user, 2026-12-10: merged with the source picker), worded like
// it: who says so, and what is left to do. The icons are HypothesisBadge's.

import { CircleHelp, MessageSquareQuote, Globe, CheckCircle2, XCircle } from 'lucide-react'
import { STATUS } from '../../core/hypotheses.js'

export const STATUS_ICON = { assumed: CircleHelp, 'client-reported': MessageSquareQuote, sourced: Globe, validated: CheckCircle2, invalidated: XCircle }

const HINT = {
  assumed: 'Your belief or .0\'s, to check',
  'client-reported': 'The client told you, or it is in their files',
  sourced: 'A website or report you can cite',
  validated: 'Checked with the client or real users, and it holds',
  invalidated: 'Checked, and it does not hold',
}

const MARK = Object.fromEntries(Object.entries(STATUS_ICON).map(([k, Icon]) => [k, function StatusMark({ size = 14, className = 'shrink-0' }) {
  return <Icon size={size} strokeWidth={1.5} className={className} aria-hidden="true" />
}]))

export const STATUS_MENU = Object.keys(STATUS_ICON).map((s) => ({ value: s, label: STATUS[s].label, hint: HINT[s], Icon: MARK[s] }))

/** The chip's colours: the badge's tint, no border, ink text. */
export const statusTint = (s) => `border-transparent text-ink ${(STATUS[s] ?? STATUS.assumed).cls}`
