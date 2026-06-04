// src/components/moneyFlow/v2/SectionHeader.jsx
//
// Title + optional subtitle + optional right-aligned action (Redesign Spec §10.5).
// Sentence-case, no uppercase tracking (standing brief). Four type sizes max per
// page — this owns the "section title" rung.

export default function SectionHeader({ title, subtitle, overline, action, className = '' }) {
  return (
    <div className={`flex items-start justify-between gap-4 ${className}`}>
      <div className="min-w-0">
        {overline ? <p className="meta-text mb-1 uppercase tracking-wide">{overline}</p> : null}
        <h2 className="h-section">{title}</h2>
        {subtitle ? <p className="body-text mt-1 text-sm leading-snug">{subtitle}</p> : null}
      </div>
      {action ? <div className="flex-shrink-0">{action}</div> : null}
    </div>
  )
}
