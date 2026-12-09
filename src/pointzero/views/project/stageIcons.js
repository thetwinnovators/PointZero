// src/pointzero/views/project/stageIcons.js — the icon for each stage and the
// mark for each output's state, shared by the overview's stage cards and the
// stage rail (user, 2026-12-09: icons, not numbers; the rail carries the same
// status marks as the cards).
import { FolderOpen, Search, Lightbulb, FlaskConical, Scale, Hammer, Check, CircleDot, RefreshCw, Loader2, Circle } from 'lucide-react'

export const STAGE_ICON = { brief: FolderOpen, discovery: Search, ideation: Lightbulb, validation: FlaskConical, decision: Scale, build: Hammer }

// Done: a large bright teal tick, no circle (user, 2026-12-09). Every mark sits in a 20 px slot so the names line up.
// `dark` is the tone on the dark stage rail.
export const MARK = {
  done: { icon: Check, size: 20, stroke: 3, tone: 'text-action', dark: 'text-signal' },
  'needs-review': { icon: CircleDot, tone: 'text-copilot', dark: 'text-magenta-500' },
  stale: { icon: RefreshCw, tone: 'text-magenta-500', dark: 'text-magenta-500' },   // magenta (user, 2026-12-09)
  'in-progress': { icon: Loader2, tone: 'text-primary animate-spin motion-reduce:animate-none', dark: 'text-signal animate-spin motion-reduce:animate-none' },
  'not-started': { icon: Circle, tone: 'text-ink-muted', dark: 'text-page/50' },
}

/** One status for a tab that holds several outputs: the one that needs you most. */
export function combinedStatus(statuses) {
  if (!statuses.length) return null
  for (const s of ['in-progress', 'stale', 'needs-review']) if (statuses.includes(s)) return s
  if (statuses.every((s) => s === 'done')) return 'done'
  if (statuses.every((s) => s === 'not-started')) return 'not-started'
  return 'in-progress-partial'
}
