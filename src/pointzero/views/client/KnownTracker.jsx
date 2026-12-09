// src/pointzero/views/client/KnownTracker.jsx — the known/unknown tracker
// (Client Discovery update §3.1, CD-3): how much of the intake is known, how
// many facts are in each state, and what is most worth finding out next.
// Everything shown is computed by code (trackerSummary); nothing here is the
// model's.
//
// Redesigned 2026-12-08 (user: "improve the design", "no horizontal bar graphs"):
// one square per fact instead of a bar, the legend doubles as the counts, and
// what is worth finding out reads as questions to ask the client.
// In the shared section container since 2026-12-09 (user: "use the same
// design pattern" as Score and verdict): the title on the panel, the counts in
// one card on the tray, what to find out in another.

import { ArrowRight, Gauge } from 'lucide-react'
import { BASIS, BASIS_ORDER, trackerSummary, factUnits, INTAKE_FIELDS } from '../../core/clientDiscovery.js'
import { UnitMeter, UnitMark } from '../../design/components/Misc.jsx'
import TrayPanel, { TrayCard } from '../../design/components/TrayPanel.jsx'

const LEGEND = { 'known-client': 'From client', 'known-public': 'Public source', assumed: 'Assumed', unknown: 'Unknown', unavailable: "Can't find out" }

export default function KnownTracker({ item, onFind }) {
  const t = trackerSummary(item)
  const units = factUnits(item)
  const known = t.counts['known-client'] + t.counts['known-public']
  return (
    <TrayPanel id="tracker" title="What you know" icon={Gauge} data-pz-id="frame.tracker">
      <TrayCard>
      <div className="flex flex-col gap-3">
        {/* The number beside the squares it sums up (user, 2026-12-09: "so that there's correlation"). */}
        <div className="flex items-center gap-5">
          <UnitMeter units={units} size="lg" cols={6} pct={t.completeness}
            label="How much of the intake is known" valueText={`${t.completeness}% known`} />
          <span className="flex flex-col">
            <span className="font-data text-h2 font-normal tabular-nums text-heading">{t.completeness}%</span>
            <span className="text-caption font-normal text-ink-soft">known, weighted</span>
          </span>
        </div>
        <p className="text-caption font-normal text-ink-soft">{known} of {INTAKE_FIELDS.length} facts known, one square each. Point at a square to see which.</p>
      </div>

      {/* The legend is also the count of each state. */}
      <ul aria-label="Facts by where they came from" className="grid grid-cols-2 gap-x-4 gap-y-2">
        {/* Can't find out is listed only once something is marked so. */}
        {BASIS_ORDER.filter((s) => s !== 'unavailable' || t.counts[s] > 0).map((s) => (
          <li key={s} className="flex items-center gap-2">
            <UnitMark state={s} />
            <span className="flex-1 text-caption font-normal text-ink">{LEGEND[s]}</span>
            <span className="font-data text-body font-normal tabular-nums text-heading" aria-label={`${t.counts[s]} ${BASIS[s].label}`}>{t.counts[s]}</span>
          </li>
        ))}
      </ul>

      </TrayCard>

      <TrayCard className="gap-2!">
        <div className="flex flex-col">
          <h3 className="text-body font-semibold text-heading">Most worth finding out</h3>
          <p className="text-caption font-normal text-ink-soft">Ask the client these next.</p>
        </div>
        {t.worthFindingOut.length ? (
          <ol className="-mx-2 flex flex-col">
            {t.worthFindingOut.map((w, i) => (
              <li key={w.key}>
                <button
                  type="button"
                  data-pz-id="frame.tracker.find"
                  data-pz-entity-id={w.key}
                  onClick={() => onFind?.(w.key)}
                  aria-label={`${w.ask ?? w.label} Go to ${w.label}, ${BASIS[w.state].label}`}
                  className="group flex w-full items-start gap-3 rounded-sm px-2 py-2 text-left transition-colors duration-150 ease-out-soft hover:bg-subtle"
                >
                  <span className="mt-0.5 font-data text-caption font-normal tabular-nums text-ink-soft" aria-hidden="true">{i + 1}</span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-body text-ink">{w.ask ?? w.label}</span>
                    <span className="text-caption font-normal text-ink-soft">{w.label}, {BASIS[w.state].short.toLowerCase()}</span>
                  </span>
                  <ArrowRight size={16} strokeWidth={1.5} className="mt-1 shrink-0 text-primary transition-transform duration-200 ease-out-soft group-hover:translate-x-0.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ol>
        ) : (
          // Only claim "every fact" when nothing at all is open (UX review F5, 2026-12-07).
          <p className="text-caption font-normal text-ink-soft">
            {t.optionalOpen.length
              ? `The facts that matter are known. Still open, optional: ${t.optionalOpen.map((o) => o.label).join(', ')}.`
              : t.unavailable.length
                ? 'Every fact you can find out is known. Check them with the client when you meet.'
                : 'Every fact is known. Check them with the client when you meet.'}
          </p>
        )}
        <p className="pt-1 text-caption font-normal text-ink-soft">
          The percentage is weighted by how much each fact matters for good hypotheses. Computed by PointZero, not the model.
          {t.unavailable.length > 0 && ` Left out, because you can't find out: ${t.unavailable.map((u) => u.label).join(', ')}.`}
        </p>
      </TrayCard>
    </TrayPanel>
  )
}
