// src/pointzero/views/client/KnownTracker.jsx — the known/unknown tracker
// (Client Discovery update §3.1, CD-3): how much of the intake is known, how
// many facts are in each state, and what is most worth finding out next.
// Everything shown is computed by code (trackerSummary); nothing here is the
// model's.

import { ArrowRight } from 'lucide-react'
import { BASIS, BASIS_ORDER, trackerSummary } from '../../core/clientDiscovery.js'
import BasisBadge from './BasisBadge.jsx'

export default function KnownTracker({ item, onFind }) {
  const t = trackerSummary(item)
  return (
    <section aria-labelledby="tracker-h" data-pz-id="frame.tracker" className="flex flex-col gap-4 rounded-md border border-line bg-page p-4 shadow-card">
      <div className="flex flex-col gap-1">
        <h2 id="tracker-h" className="text-h3 text-heading">What you know</h2>
        <p className="text-caption font-normal text-ink-soft">How to read this: known facts came from the client or a public source; assumed ones are yours to check; unknown ones are empty.</p>
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between">
          <span className="text-body font-medium text-ink">Known</span>
          <span className="font-data text-h3 font-normal tabular-nums text-heading">{t.completeness}%</span>
        </div>
        <div role="meter" aria-label="How much of the intake is known" aria-valuemin={0} aria-valuemax={100} aria-valuenow={t.completeness} aria-valuetext={`${t.completeness}% known`} className="h-2 overflow-hidden rounded-xs bg-line">
          <div className="h-full bg-primary transition-[width] duration-200 ease-out-soft" style={{ width: `${t.completeness}%` }} />
        </div>
        <p className="text-caption font-normal text-ink-soft">Weighted by how much each fact matters for good hypotheses. Computed by PointZero, not the model.</p>
      </div>

      {/* The legend is also the count of each state. */}
      <ul aria-label="Facts by where they came from" className="flex flex-col gap-1.5">
        {BASIS_ORDER.map((s) => (
          <li key={s} className="flex items-center justify-between gap-2">
            <BasisBadge state={s} />
            <span className="font-data text-body font-normal tabular-nums text-ink" aria-label={`${t.counts[s]} ${BASIS[s].label}`}>{t.counts[s]}</span>
          </li>
        ))}
      </ul>

      <div className="flex flex-col gap-2 border-t border-line pt-3">
        <h3 className="text-body font-semibold text-ink">Most worth finding out</h3>
        {t.worthFindingOut.length ? (
          <ol className="flex flex-col gap-1">
            {t.worthFindingOut.map((w) => (
              <li key={w.key}>
                <button
                  type="button"
                  data-pz-id="frame.tracker.find"
                  data-pz-entity-id={w.key}
                  onClick={() => onFind?.(w.key)}
                  className="group flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-body text-ink transition-colors duration-150 ease-out-soft hover:bg-subtle"
                >
                  <span className="flex-1">{w.label}</span>
                  <BasisBadge state={w.state} short />
                  <ArrowRight size={14} strokeWidth={1.5} className="text-primary transition-transform duration-200 ease-out-soft group-hover:translate-x-0.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-caption font-normal text-ink-soft">Every fact is known. Check them with the client when you meet.</p>
        )}
      </div>
    </section>
  )
}
