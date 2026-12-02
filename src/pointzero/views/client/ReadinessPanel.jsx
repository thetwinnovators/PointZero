// src/pointzero/views/client/ReadinessPanel.jsx — readiness to validate
// (§3.5), in the right-hand column: how many hypotheses, how many are high
// priority, which areas have none, and how many of each status. Computed by
// code (readiness); not a go/no-go verdict.

import { STATUS_ORDER, STATUS, readiness } from '../../core/hypotheses.js'
import HypothesisBadge from './HypothesisBadge.jsx'

function Figure({ label, value }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="font-mono text-h2 font-normal tabular-nums text-ink">{value}</span>
      <span className="text-caption font-normal text-ink">{label}</span>
    </div>
  )
}

export default function ReadinessPanel({ item }) {
  const r = readiness(item)
  return (
    <section aria-labelledby="readiness-h" data-pz-id="validate.readiness" className="flex flex-col gap-4 rounded-md border border-line bg-page p-4 shadow-card">
      <div className="flex flex-col gap-1">
        <h2 id="readiness-h" className="text-h3 text-ink">Readiness to validate</h2>
        <p className="text-caption font-normal text-ink">How to read this: accepted hypotheses only; high priority means a high risk if wrong and little to back it.</p>
      </div>
      <p className="sr-only">{r.text}.</p>
      <div className="grid grid-cols-3 gap-3" aria-hidden="true">
        <Figure label="hypotheses" value={r.total} />
        <Figure label="high priority" value={r.high} />
        <Figure label="areas with none" value={r.gaps.length} />
      </div>
      {r.gaps.length > 0 && (
        <p className="text-caption font-normal text-ink">No hypothesis yet about: {r.gaps.map((g) => g.label).join(', ')}.</p>
      )}
      {r.pending > 0 && (
        <p className="rounded-md border border-copilot bg-copilot-tint px-3 py-2 text-caption font-normal text-ink">
          {r.pending} {r.pending === 1 ? 'draft waits' : 'drafts wait'} for review and {r.pending === 1 ? 'is' : 'are'} not counted.
        </p>
      )}
      <ul aria-label="Hypotheses by evidence status" className="flex flex-col gap-1.5 border-t border-line pt-3">
        {STATUS_ORDER.map((s) => (
          <li key={s} className="flex items-center justify-between gap-2">
            <HypothesisBadge status={s} />
            <span className="font-mono text-body font-normal tabular-nums text-ink" aria-label={`${r.byStatus[s]} ${STATUS[s].label}`}>{r.byStatus[s]}</span>
          </li>
        ))}
      </ul>
      <p className="text-caption font-normal text-ink">Confidence, priority and readiness are computed by PointZero from what backs each hypothesis and the risk you set. The model never sets them.</p>
    </section>
  )
}
