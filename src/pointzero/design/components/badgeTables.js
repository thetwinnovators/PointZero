// src/pointzero/design/components/badgeTables.js — the label and icon for each
// verdict and status. Every badge pairs colour with an icon and text.

import {
  Hammer, FlaskConical, PauseCircle, XCircle, Circle, Loader2, CheckCircle2, AlertTriangle,
  AlertOctagon, Archive, ThumbsUp, Clock, Sparkles,
} from 'lucide-react'

export const VERDICTS = {
  BUILD: { label: 'Build', icon: Hammer, cls: 'bg-build-tint text-build border-build-accent' },
  VALIDATE: { label: 'Validate', icon: FlaskConical, cls: 'bg-validate-tint text-validate border-validate-accent' },
  PARK: { label: 'Park', icon: PauseCircle, cls: 'bg-park-tint text-ink border-park-accent' },
  DROP: { label: 'Drop', icon: XCircle, cls: 'bg-drop-tint text-ink border-drop-accent' },
}

export const STATUSES = {
  draft: { label: 'Draft', icon: Circle },
  proposed: { label: 'Suggested', icon: Sparkles },
  running: { label: 'Running', icon: Loader2, spin: true },
  complete: { label: 'Complete', icon: CheckCircle2 },
  partial: { label: 'Partial', icon: AlertTriangle },
  failed: { label: 'Failed', icon: AlertOctagon },
  legacy: { label: 'Imported', icon: Archive },
  validated: { label: 'Validated', icon: ThumbsUp },
  parked: { label: 'Parked', icon: Clock },
  dropped: { label: 'Dropped', icon: XCircle },
}
