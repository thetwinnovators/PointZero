// src/components/moneyFlow/v2/RoundGraph.jsx
//
// Donut allocation chart (Redesign Spec §10.4 + reference gallery). Max 4
// segments — 5th+ folds into "Other". Single-hue ramp, 2px segment gaps, built-in
// legend (dot · label · $ · %), and a persistent center total. Hovering a legend
// row or arc highlights the pair. Distinct from FlowRing (progress, not mix).

import { useEffect, useState } from 'react'
import { fmtDollarFull } from '../../../lib/money/format.js'

// Bright, well-separated steps so every segment reads on the dark background. A
// single-hue ramp that ran too dark made smaller/later segments blend into the
// background — these stay luminous and shift hue a little for extra separation.
const RAMPS = {
  teal: ['#2dd4bf', '#5eead4', '#22d3ee', '#a5f3fc'],
  purple: ['#a855f7', '#c084fc', '#818cf8', '#d8b4fe'],
  magenta: ['#d946ef', '#f472b6', '#c084fc', '#f0abfc'],
}

export default function RoundGraph({
  segments = [],
  hue = 'teal',
  size = 150,
  thickness = 16,
  withLegend = true,
  striped = false,
  total: totalOverride,
  className = '',
}) {
  const [shown, setShown] = useState(false)
  const [hover, setHover] = useState(-1)
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(true))
    return () => cancelAnimationFrame(id)
  }, [])

  const ramp = RAMPS[hue] ?? RAMPS.teal
  const folded =
    segments.length > 4
      ? [...segments.slice(0, 3), { label: 'Other', value: segments.slice(3).reduce((a, s) => a + (s.value || 0), 0) }]
      : segments
  const data = folded.map((s, i) => ({ label: s.label, value: s.value || 0, color: s.color || ramp[i % ramp.length] }))
  const total = totalOverride ?? data.reduce((a, s) => a + s.value, 0)
  const safeTotal = total || 1

  const r = (size - thickness) / 2
  const c = size / 2
  const circ = 2 * Math.PI * r
  const GAP = 5 // arc-length px between segments

  const lens = data.map((s) => (s.value / safeTotal) * circ)
  const offsets = lens.map((_, i) => lens.slice(0, i).reduce((a, l) => a + l, 0))

  const donut = (
    <div className="relative inline-grid place-items-center" style={{ width: size, height: size, flexShrink: 0 }}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        style={{
          transform: shown ? 'rotate(0deg)' : 'rotate(-18deg)',
          opacity: shown ? 1 : 0,
          transition: 'transform 500ms cubic-bezier(0.16, 1, 0.3, 1), opacity 500ms ease-out',
        }}
      >
        {/* Start at bottom-center (6 o'clock) and advance counter-clockwise:
            mirror vertically about the center, then rotate the start to bottom. */}
        <g transform={`rotate(90 ${c} ${c}) translate(0 ${2 * c}) scale(1 -1)`}>
          <circle cx={c} cy={c} r={r} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth={thickness} />
          {data.map((s, i) => {
            const len = Math.max(0, lens[i] - GAP)
            return (
              <circle
                key={i}
                cx={c}
                cy={c}
                r={r}
                fill="none"
                stroke={s.color}
                strokeWidth={thickness}
                strokeLinecap="butt"
                strokeDasharray={`${len} ${circ - len}`}
                strokeDashoffset={-offsets[i]}
                opacity={hover < 0 || hover === i ? 1 : 0.35}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(-1)}
                style={{ transition: 'opacity 160ms ease', cursor: 'default' }}
              />
            )
          })}
        </g>
      </svg>
      <div className="absolute inset-0 grid place-items-center pointer-events-none">
        <div className="money text-xl font-medium text-white">{fmtDollarFull(hover >= 0 ? data[hover].value : total)}</div>
      </div>
    </div>
  )

  if (!withLegend) return <div className={className}>{donut}</div>

  return (
    <div className={`flex items-center gap-6 ${className}`}>
      <div className={`flex-1 min-w-0 ${striped ? 'overflow-hidden rounded-lg' : 'space-y-2'}`}>
        {data.map((s, i) => (
          <button
            key={i}
            type="button"
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(-1)}
            className={`flex w-full items-center gap-2 text-left ${striped ? 'px-2.5 py-2' : ''} ${striped && i % 2 === 1 ? 'bg-[rgba(255,255,255,0.04)]' : ''}`}
            style={{ opacity: hover < 0 || hover === i ? 1 : 0.5, transition: 'opacity 160ms ease' }}
          >
            <span className="h-2.5 w-2.5 rounded-full flex-shrink-0" style={{ background: s.color }} />
            <span className="flex-1 truncate text-sm text-[rgba(255,255,255,0.82)]">{s.label}</span>
            <span className="money text-sm text-white">{fmtDollarFull(s.value)}</span>
            <span className="money w-9 text-right text-xs text-[rgba(255,255,255,0.45)]">
              {Math.round((s.value / safeTotal) * 100)}%
            </span>
          </button>
        ))}
      </div>
      {donut}
    </div>
  )
}
