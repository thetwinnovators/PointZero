// src/components/flowtask/statusMeta.js
import { Clock, CheckCircle2, XCircle, AlertTriangle, Loader2 } from 'lucide-react'

/**
 * Shared status metadata for FlowTask components.
 * Use STATUS_META[status]?.color   instead of a local STATUS_COLOR map.
 * Use STATUS_META[status]?.Icon    instead of a local STATUS_META map.
 * Fallback: STATUS_META.scheduled
 */
export const STATUS_META = {
  completed:         { Icon: CheckCircle2,  color: '#2dd4bf' },
  running:           { Icon: Loader2,       color: '#6366f1' },
  failed:            { Icon: XCircle,       color: '#f87171' },
  queued:            { Icon: Clock,         color: '#fbbf24' },
  scheduled:         { Icon: Clock,         color: '#94a3b8' },
  awaiting_approval: { Icon: AlertTriangle, color: '#fbbf24' },
  cancelled:         { Icon: XCircle,       color: '#64748b' },
  draft:             { Icon: Clock,         color: '#64748b' },
}
