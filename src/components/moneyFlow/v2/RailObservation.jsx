// src/components/moneyFlow/v2/RailObservation.jsx
//
// One Flow AI observation in the advisor rail (Redesign Spec §3.2 / §9.4). A
// FlowRing card: one-line summary + a corner FlowRing for the relevant metric
// (e.g. % of a cap used), with a "More" link that expands the detail.
// Hover-revealed dismiss logs "not interested" upstream.

import { useState } from 'react'
import { X, ChevronDown, ChevronRight } from 'lucide-react'
import FlowRing from './FlowRing.jsx'

export default function RailObservation({ summary, detail, ring, onDismiss, onSeeDetails, className = '' }) {
  const [expanded, setExpanded] = useState(false)
  return (
    <div className={`group relative overflow-hidden rounded-xl border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.03)] p-3 ${className}`}>
      {ring ? <FlowRing variant="corner" value={ring.value} size="sm" color={ring.color} ariaLabel={summary} /> : null}

      <div className="flex items-start gap-2">
        <p className="flex-1 pr-8 text-sm leading-snug text-[rgba(255,255,255,0.85)]">{summary}</p>
        {onDismiss ? (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss"
            className="relative z-10 opacity-0 transition-opacity group-hover:opacity-100 text-[rgba(255,255,255,0.40)] hover:text-[#d946ef]"
          >
            <X size={14} />
          </button>
        ) : null}
      </div>

      {detail && expanded ? <p className="mt-2 pr-10 text-xs leading-relaxed text-[rgba(255,255,255,0.62)]">{detail}</p> : null}

      {detail || onSeeDetails ? (
        <div className="relative z-10 mt-2 flex items-center gap-3">
          {detail ? (
            <button aria-label="Expand"
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex items-center gap-1 text-xs text-[rgba(45,212,191,0.85)] hover:text-[#5eead4]"
            >
              {expanded ? 'Less' : 'More'}
              <ChevronDown size={12} className={expanded ? 'rotate-180' : ''} />
            </button>
          ) : null}
          {onSeeDetails ? (
            <button
              type="button"
              onClick={onSeeDetails}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#5eead4] transition-colors hover:text-white"
            >
              See details <ChevronRight size={12} />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
