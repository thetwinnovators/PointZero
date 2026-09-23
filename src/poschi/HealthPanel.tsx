// src/poschi/HealthPanel.tsx
//
// Report health, and how it has moved.
//
// ── Why the trend is drawn against runs and not against dates ────────────────
//
// An analysis happens when somebody asks for one, not on a schedule. A line
// against time would show a flat fortnight where nobody looked and a cliff
// between two runs an hour apart, which says more about when the button was
// pressed than about the product. Against runs, every step is one comparison
// somebody actually made.
//
// ── A null score draws nothing, and never a zero ─────────────────────────────
//
// Two readings report opportunity rather than damage and are unscored on
// purpose, and any reading can establish too little to score. Drawing those at
// the floor would read as the worst possible result; an empty chip that says
// "not scored" is what actually happened.

import { scoreBand, SECTION_ACCENT } from '../flow-reports/api.js'
import FlowRing from '../components/moneyFlow/v2/FlowRing.jsx'

/** One completed analysis, scored. Mirrors the daemon's HealthPoint. */
export interface HealthPoint {
  at: string
  filesScanned: number
  filesTotal: number
  overall: number | null
  sections: Record<string, number | null>
  counts: Partial<Record<string, number>>
  changed: number | null
  analysisVersion: number
}

/** Reading id in the health record to the name the page uses for it, so the
 *  two never drift into describing the same thing by different names. */
const LABEL: Record<string, string> = {
  product: 'Product intel',
  quality: 'Engineering quality',
  monetization: 'Monetization',
  seo: 'SEO & link previews',
  marketplace: 'Marketplace health',
  journeys: 'Role journeys',
  compliance: 'Compliance',
  security: 'Security QA',
  marketing: 'Marketing scan',
}

function chipTone(v: number | null): string {
  if (v === null) return 'border-white/12 text-white/30'
  if (v >= 80) return 'border-teal-400/30 text-teal-200/80'
  if (v >= 60) return 'border-white/20 text-white/60'
  if (v >= 40) return 'border-amber-400/40 text-amber-300'
  return 'border-rose-400/30 text-rose-300/80'
}

export default function HealthPanel(
  { health, history }: { health: HealthPoint; history: HealthPoint[] },
) {
  const band = scoreBand(health.overall)
  const scored = history.filter((p) => typeof p.overall === 'number')
  const previous = scored.length > 1 ? scored[scored.length - 2].overall : null
  const delta = typeof health.overall === 'number' && typeof previous === 'number'
    ? health.overall - previous
    : null

  // Drawn over the full 0–100 range rather than over the range of the data: a
  // two-point history auto-scaled to itself turns a one-point move into a cliff.
  const spark = scored.slice(-24)
  const path = spark
    .map((p, i) => {
      const x = (i / Math.max(1, spark.length - 1)) * 100
      const y = 28 - ((p.overall as number) / 100) * 28
      return (i === 0 ? 'M' : 'L') + x.toFixed(1) + ',' + y.toFixed(1)
    })
    .join(' ')

  const damaging = Object.entries(health.counts).filter(([k]) => k !== 'info')

  return (
    <div className="glass-panel mb-2 rounded-xl p-4">
      <div className="flex flex-wrap items-center gap-5">
        {/* 140 because that is what `variant="full" size="lg"` actually draws.
            This box was 104 and the ring overflowed it by 18px a side: it ran
            under the text beside it, and the label centred on the box rather
            than on the ring it sits inside. Flow Reports pairs the same ring
            with the same 140, which is the other reason to match it. */}
        <div className="relative shrink-0" style={{ width: 140, height: 140 }}>
          <FlowRing
            value={health.overall ?? 0}
            size="lg"
            variant="full"
            color={band.ring}
            ariaLabel={health.overall === null
              ? 'Report health: insufficient evidence'
              : `Report health ${health.overall} of 100`}
          />
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center
            justify-center">
            <span className="text-[26px] font-semibold leading-none">{health.overall ?? '—'}</span>
            <span className="mt-1 text-[10px] uppercase tracking-wide text-white/35">health</span>
          </div>
        </div>

        {/* A basis rather than `min-w-0`, so this column drops below the ring
            instead of squeezing beside it.

            Not about small screens — FlowAgent is a desktop application. It is
            about the main pane itself getting narrow, which it does whenever
            the Ask Flow.AI panel is open. Squeezed, every score chip took a
            line of its own and the ring sat in dead space beside a very tall
            column. */}
        <div className="min-w-[18rem] flex-1">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-[13.5px] font-medium" style={{ color: band.colour }}>
              {band.word}
            </span>
            {delta === null ? (
              <span className="text-[11.5px] text-white/35">
                {scored.length <= 1
                  ? 'First scored run — nothing to compare against yet'
                  : 'No comparable previous score'}
              </span>
            ) : (
              <span
                className={`text-[11.5px] ${delta > 0 ? 'text-teal-300/80'
                  : delta < 0 ? 'text-rose-300/80' : 'text-white/35'}`}
              >
                {delta > 0 ? '+' : ''}{delta} since the previous run
              </span>
            )}
          </div>

          <p className="mt-1 text-[11.5px] leading-relaxed text-white/40">
            {health.filesScanned} of {health.filesTotal} files
            {' · '}
            {health.changed === null
              ? 'no previous run to diff against'
              : `${health.changed} file${health.changed === 1 ? '' : 's'} changed since it`}
            {' · '}
            {damaging.length > 0
              ? damaging.map(([k, v]) => `${v} ${k}`).join(' · ')
              : 'no damaging findings'}
          </p>

          {/* Per reading, so the figure above can be taken apart rather than
              taken on trust. */}
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {Object.entries(health.sections).map(([id, v]) => (
              <span
                key={id}
                title={v === null
                  ? 'Not scored: this reading reports opportunity rather than damage, or '
                    + 'established too little to score. It contributes nothing to the figure.'
                  : `${v} of 100`}
                className={`rounded border px-2 py-1 text-[11px] ${chipTone(v)}`}
              >
                {LABEL[id] ?? id}
                <span className="ml-1.5 font-medium">{v ?? 'not scored'}</span>
              </span>
            ))}
          </div>
        </div>

        {spark.length > 1 && (
          <div className="shrink-0">
            <svg
              viewBox="0 0 100 28"
              width="150"
              height="42"
              preserveAspectRatio="none"
              aria-label={`Report health across the last ${spark.length} runs`}
            >
              <path
                d={path}
                fill="none"
                stroke={SECTION_ACCENT}
                strokeWidth="1.5"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            <div className="mt-0.5 text-right text-[10px] text-white/30">
              last {spark.length} runs
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
