// src/flow-reports/RunHistory.tsx
//
// The runs of one project, three ways: a line, a list, and a row of buttons.
//
// They are together in one file because they all answer "which run am I looking
// at, and how did the score get here", and because the line and the list are
// shown side by side and must never disagree about which runs exist.

import { Trash2 } from 'lucide-react'
import { isDeletableRun, isEmptyRun, TERMINAL, type FlowReportRun } from './api.js'
import { useId, useState } from 'react'

const RUN_STAMP: Intl.DateTimeFormatOptions =
  { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }

/** When a run happened: finished, else started, else created. */
export function runStamp(r: FlowReportRun): string {
  return new Date(r.completedAt ?? r.startedAt ?? r.createdAt)
    .toLocaleString(undefined, RUN_STAMP)
}

/** The score, or why there isn't one: a dash for a run that ended without a
 *  score, an ellipsis for one still going. */
function scoreMark(r: FlowReportRun): string | number {
  return r.summary?.overallScore ?? (TERMINAL.has(r.status) ? '—' : '…')
}

const TREND_VW = 200
// Tall enough to stand level with the score ring and the list it sits between,
// and tall enough that a point of score is a visible step rather than a wobble.
// The height is spent on the plot, not on the curve: PY below keeps the line
// clear of both edges, so a run at the top of the range is not drawn touching
// the ceiling as though it had run out of room.
const TREND_VH = 132

// Both control points sit level with the endpoint they belong to, so a curve
// between two scores never bulges past either of them. The pipeline strip draws
// its sparkline this way and it is also the honest way to smooth a line: a
// Catmull-Rom would overshoot and draw a score that was never measured.
function trendSpline(pts: Array<[number, number]>, close = false): string {
  let d = `M ${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`
  for (let i = 0; i < pts.length - 1; i++) {
    const cx = ((pts[i][0] + pts[i + 1][0]) / 2).toFixed(1)
    d += ` C ${cx},${pts[i][1].toFixed(1)} ${cx},${pts[i + 1][1].toFixed(1)}`
      + ` ${pts[i + 1][0].toFixed(1)},${pts[i + 1][1].toFixed(1)}`
  }
  if (close) {
    d += ` L ${pts[pts.length - 1][0].toFixed(1)},${TREND_VH}`
      + ` L ${pts[0][0].toFixed(1)},${TREND_VH} Z`
  }
  return d
}

// ── RunTrend ─────────────────────────────────────────────────────────────────
// The scores in the list beside it, drawn as a line.
//
// Left to right is oldest to newest. The list runs the other way, and the
// difference is deliberate: a list offers the newest first, a graph reads
// forward.
//
// One step per run, not one per hour. Eight of these runs can be minutes apart
// and the next two days later, so a time axis would spend most of its width on
// the gap and squash the cluster into a smudge. The x axis is run order, and
// the caption says so rather than leaving it to be read as a timeline.
//
// The y axis is the range of the scores themselves, not 0 to 100. Seven points
// of movement inside a hundred is a flat line that says nothing, so the ends of
// the range are printed beside it — the shape is only readable against them.
//
// A run that finished without a score breaks the line and leaves a dashed tick.
// Joining across it would draw a movement between two scores with nothing
// measured in between.
//
// The look is the pipeline strip's: the same viewBox, the same gradient under
// the line, the same sweep in and the same glow on the marker. Two things are
// deliberately not borrowed. That strip fades its left edge out, which here
// would dim the oldest runs, and they were measured as carefully as the newest.
// And its curve is drawn from a seed rather than from data, which this one
// cannot be — every point below is a score a run actually produced.
//
// The markers are HTML rather than SVG circles because the chart stretches with
// preserveAspectRatio="none", and a circle in it would be drawn as an ellipse.
// They are also out of the tab order: the list beside it selects the same runs
// with real labels, so the chart offers the mouse a shortcut without making a
// keyboard go through it twice.
export function RunTrend({ runs, selected, onSelect }: {
  runs: FlowReportRun[]
  selected: string | null
  onSelect: (id: string) => void
}) {
  const uid = useId().replace(/:/g, '')
  const order = [...runs].reverse()
  const scores = order.map((r) => r.summary?.overallScore ?? null)
  const known = scores.filter((s): s is number => s !== null)

  // One score is a dot, not a trend, and none is not a graph. The list beside
  // it still says everything there is to say in that case.
  if (known.length < 2) return null

  const PX = 5, PY = 14
  const hi = Math.max(...known)
  const lo = Math.min(...known)
  const flat = hi === lo
  const x = (i: number) =>
    PX + i * ((TREND_VW - PX * 2) / Math.max(1, order.length - 1))
  // Every run scoring the same is a line down the middle. The floor is where
  // the arithmetic lands, and it would read as the worst score there is.
  const y = (v: number) => flat
    ? TREND_VH / 2
    : TREND_VH - PY - ((v - lo) / (hi - lo)) * (TREND_VH - PY * 2)

  // Consecutive scored runs join up; a missing score ends the stretch.
  const segments: Array<Array<[number, number]>> = []
  let current: Array<[number, number]> = []
  scores.forEach((s, i) => {
    if (s === null) {
      if (current.length > 1) segments.push(current)
      current = []
      return
    }
    current.push([x(i), y(s)])
  })
  if (current.length > 1) segments.push(current)

  const missing = scores.filter((s) => s === null).length

  return (
    <div>
      <div className="flex gap-2">
        <div
          className={`flex w-4 shrink-0 flex-col text-[9px] leading-none text-white/25
            ${flat ? 'justify-center' : 'justify-between py-[6px]'}`}
        >
          <span>{hi}</span>
          {!flat && <span>{lo}</span>}
        </div>

        <div
          className="relative flex-1"
          style={{ height: TREND_VH }}
          role="img"
          aria-label={`Overall score across the last ${order.length} runs, oldest `
            + `first, ranging from ${lo} to ${hi}.`}
        >
          <svg
            width="100%" height={TREND_VH}
            viewBox={`0 0 ${TREND_VW} ${TREND_VH}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              {/* userSpaceOnUse, so one ramp runs down the whole chart. The
                  default measures each path against its own bounding box, which
                  gave a short segment the same shading over a shorter drop —
                  the same score coming out darker on one side of a gap than the
                  other. Now the depth of the fill means one thing everywhere. */}
              <linearGradient
                id={`rt-fill-${uid}`}
                gradientUnits="userSpaceOnUse"
                x1="0" y1="0" x2="0" y2={TREND_VH}
              >
                <stop offset="0%"
                  style={{ stopColor: 'var(--color-accent)', stopOpacity: 0.18 }} />
                <stop offset="100%"
                  style={{ stopColor: 'var(--color-accent)', stopOpacity: 0 }} />
              </linearGradient>
              <clipPath id={`rt-sweep-${uid}`}>
                <rect x="0" y="0" height={TREND_VH} width="0">
                  <animate attributeName="width" from="0" to={TREND_VW} dur="1.1s"
                    fill="freeze" calcMode="spline" keyTimes="0;1"
                    keySplines="0.4 0 0.2 1" />
                </rect>
              </clipPath>
            </defs>
            <g clipPath={`url(#rt-sweep-${uid})`}>
              {segments.map((pts) => (
                <path
                  key={`fill-${pts[0][0]}`}
                  d={trendSpline(pts, true)}
                  fill={`url(#rt-fill-${uid})`}
                />
              ))}
              {/* non-scaling-stroke, because the chart is stretched about four
                  times wider than it is tall and a plain stroke is scaled with
                  it: one width on the flat stretches, four times that down the
                  steep ones. This keeps 1px meaning 1px along the whole line. */}
              {segments.map((pts) => (
                <path
                  key={`line-${pts[0][0]}`}
                  d={trendSpline(pts)}
                  fill="none" strokeWidth={1} strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                  style={{ stroke: 'var(--color-accent)' }}
                />
              ))}
            </g>
          </svg>

          {order.map((r, i) => {
            const s = scores[i]
            const on = r.id === selected
            const left = `${(x(i) / TREND_VW) * 100}%`
            const appear = { animation: 'fm-dot-in 0.3s ease-out 1s both' }

            if (s === null) {
              return (
                <button
                  key={r.id} type="button" aria-hidden="true" tabIndex={-1}
                  title={`${runStamp(r)} — finished without a score`}
                  onClick={() => onSelect(r.id)}
                  className="absolute inset-y-0 w-4 -translate-x-1/2"
                  style={{ left, ...appear }}
                >
                  <span
                    className="mx-auto block h-full w-0 border-l border-dashed"
                    style={{ borderColor: on
                      ? 'var(--color-accent)'
                      : 'rgba(255,255,255,0.18)' }}
                  />
                </button>
              )
            }

            return (
              <button
                key={r.id} type="button" aria-hidden="true" tabIndex={-1}
                title={`${runStamp(r)} — ${s}`}
                onClick={() => onSelect(r.id)}
                className="absolute flex h-4 w-4 -translate-x-1/2 -translate-y-1/2
                  items-center justify-center"
                style={{ left, top: `${(y(s) / TREND_VH) * 100}%`, ...appear }}
              >
                <span
                  className={`rounded-full transition-all ${on ? 'h-2.5 w-2.5' : 'h-1.5 w-1.5'}`}
                  style={on
                    ? {
                      background: 'var(--color-accent)',
                      boxShadow: '0 0 8px 3px color-mix(in srgb, var(--color-accent) 33%,'
                        + ' transparent), 0 0 3px 1px var(--color-accent)',
                    }
                    : { background: 'rgba(255,255,255,0.38)' }}
                />
              </button>
            )
          })}
        </div>
      </div>

      <div className="mt-1 flex justify-between pl-6 text-[10px] text-white/20">
        <span>{runStamp(order[0])}</span>
        <span>{runStamp(order[order.length - 1])}</span>
      </div>

      <p className="mt-2 text-[10.5px] leading-snug text-white/30">
        Oldest run on the left — one step per run, not per hour, and the scale spans
        {' '}{lo} to {hi} rather than 0 to 100
        {missing > 0 && (missing === 1
          ? '; the dash is a run that finished without a score'
          : `; the dashes are ${missing} runs that finished without a score`)}.
      </p>
    </div>
  )
}

// ── RunHistoryList ───────────────────────────────────────────────────────────
// Every run, newest first, as the thing you actually click. It carries the
// labels and the keyboard: the chart beside it plots the same runs and hands
// selection here rather than offering a second set of controls.
export function RunHistoryList({ runs, selected, onSelect, onDelete }: {
  runs: FlowReportRun[]
  selected: string | null
  onSelect: (id: string) => void
  /** Offered only for runs that finished with nothing. The daemon enforces the
   *  same rule, so leaving this out removes a control rather than a guard. */
  onDelete?: (id: string) => void
}) {
  const [confirming, setConfirming] = useState<string | null>(null)

  return (
    <ul className="max-h-[180px] space-y-px overflow-y-auto pr-1">
      {runs.map((r) => {
        const on = r.id === selected

        // Asked once, in the row itself. Deleting a run cannot be undone, and a
        // control that removes something permanently on a single click sitting
        // one pixel from the control that selects it is a mis-click waiting to
        // happen.
        if (confirming === r.id) {
          const score = r.summary?.overallScore
          return (
            <li key={r.id}>
              <div className="flex items-center gap-1.5 rounded-sm bg-white/[0.06] px-2 py-1 text-[11px]">
                {/* Not truncated. The column is 190px and the question shares it
                    with two buttons, so "Remove for goo…" is what a clipped one
                    reads as — the word that matters is the one that gets cut.
                    A run that measured something says what goes with it, because
                    a score and a point on the trend are not recoverable by
                    anything except running the analysis again. */}
                <span className="flex-1 leading-snug text-white/55">
                  {isEmptyRun(r)
                    ? 'Remove for good?'
                    : score === null || score === undefined
                      ? 'Remove this report for good?'
                      : `Remove for good? This deletes the report and drops ${score} from the trend.`}
                </span>
                <button
                  type="button"
                  onClick={() => { setConfirming(null); onDelete?.(r.id) }}
                  className="font-medium"
                  style={{ color: 'var(--color-danger)' }}
                >
                  Remove
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(null)}
                  className="text-white/40 transition-colors hover:text-white/70"
                >
                  No
                </button>
              </div>
            </li>
          )
        }

        return (
          <li key={r.id} className="group relative">
            <button
              type="button"
              onClick={() => onSelect(r.id)}
              aria-current={on ? 'true' : undefined}
              className={`flex w-full items-center gap-2 rounded-sm border-l-2 px-2 py-1
                text-left text-[11px] transition-colors ${on
                  ? 'border-l-[color:var(--color-accent)] bg-white/[0.06] text-white'
                  : 'border-l-transparent text-white/45 hover:bg-white/[0.03] hover:text-white/80'}`}
            >
              <span className="flex-1 truncate">{runStamp(r)}</span>
              <span className={on ? 'text-white/70' : 'text-white/30'}>{scoreMark(r)}</span>
            </button>

            {/* Sits over the score, and only on hover: the number is what you
                read the row for, and it is not worth covering except at the
                moment you are reaching for the thing beside it. */}
            {onDelete && isDeletableRun(r) && (
              <button
                type="button"
                onClick={() => setConfirming(r.id)}
                title={isEmptyRun(r)
                  ? `Remove the run of ${runStamp(r)}, which produced no report`
                  : `Remove the run of ${runStamp(r)} and its report`}
                aria-label={`Remove the run of ${runStamp(r)}`}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-white/30
                  opacity-0 transition-opacity hover:text-[color:var(--color-danger)]
                  focus:opacity-100 group-hover:opacity-100"
              >
                <Trash2 size={11} />
              </button>
            )}
          </li>
        )
      })}
    </ul>
  )
}

// ── RunPicker ────────────────────────────────────────────────────────────────
// The same choice as a wrapped row, for when there is no summary panel to hold
// the chart and the list — a run that failed, or one still going. Without it,
// selecting a run with no report would be a way in with no way back out.
export function RunPicker({ runs, selected, onSelect }: {
  runs: FlowReportRun[]
  selected: string | null
  onSelect: (id: string) => void
}) {
  return (
    <div className="mb-5 flex flex-wrap gap-1.5">
      {runs.slice(0, 12).map((r) => {
        const on = r.id === selected
        return (
          <button
            key={r.id}
            onClick={() => onSelect(r.id)}
            className={`rounded-md border px-2.5 py-1.5 text-[11px] transition-colors ${
              on
                ? 'border-[color:var(--color-accent)] text-white'
                : 'border-white/12 text-white/45 hover:border-white/25 hover:text-white/80'}`}
          >
            {runStamp(r)}
            <span className="ml-1.5 text-white/30">{scoreMark(r)}</span>
          </button>
        )
      })}
    </div>
  )
}
