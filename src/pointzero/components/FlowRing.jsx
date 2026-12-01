// src/pointzero/components/FlowRing.jsx
//
// Copied verbatim (2026-12-01) from src/components/moneyFlow/v2/FlowRing.jsx,
// a pure React score ring the venture views use. PointZero swaps the Money
// Flow path for this file at build time (vite.pointzero.config.js), so no
// Money Flow module ships in its bundle.
//
// src/components/moneyFlow/v2/FlowRing.jsx
//
// The Flow Agent ring. Built on the app's proven corner-ring pattern (see
// SparkArc in components/flow/KpiRow.jsx and KnowledgeOverview): a 270-degree
// track with the 90-degree gap rotated to face the clipped bottom-right corner,
// single-hue gradient stroke (opacity 0.25 -> 1), no glow.
//
// Variants:
//   - 'corner' (default): small accent tucked into the card's bottom-right,
//     partially clipped by the card edge. Use on compact / secondary cards.
//   - 'full': centered full-circle progress ring (track + arc) for goal / hero
//     cards.
// 700ms ease-out draw on mount, 400ms tween on data change. No 0% dot.

import { useEffect, useId, useRef, useState } from 'react'

const CORNER = {
  sm: { box: 56, stroke: 5, off: 8 },
  md: { box: 72, stroke: 6, off: 10 },
  lg: { box: 92, stroke: 7, off: 12 },
}
const FULL = {
  sm: { box: 64, stroke: 6 },
  md: { box: 96, stroke: 8 },
  lg: { box: 140, stroke: 10 },
}
const COLORS = {
  teal: '#2dd4bf',
  magenta: '#d946ef',
  purple: '#a855f7',
  lavender: '#a78bfa',
  rose: '#9e2a3b', // maroon
}

export default function FlowRing({
  value = 0,
  size = 'md',
  color = 'teal',
  variant = 'corner',
  corner = 'br',
  ariaLabel,
  className = '',
}) {
  const isFull = variant === 'full'
  const dims = isFull ? FULL[size] ?? FULL.md : CORNER[size] ?? CORNER.md
  const { box, stroke } = dims
  const off = isFull ? 0 : dims.off
  // Named palette color, or a raw hex passthrough (e.g. §7.1 safe-to-spend thresholds).
  const hex = COLORS[color] ?? (typeof color === 'string' && color.startsWith('#') ? color : COLORS.teal)
  const gradId = `flowring-${useId().replace(/:/g, '')}`

  const clamped = Math.max(0, Math.min(100, Number(value) || 0))
  const r = (box - stroke) / 2 - 1
  const c = box / 2
  const circ = 2 * Math.PI * r
  const trackLen = isFull ? circ : circ * 0.75 // corner shows a 270-degree track
  const filled = trackLen * (clamped / 100)

  const [drawn, setDrawn] = useState(0)
  const [durMs, setDurMs] = useState(700)
  const seenRef = useRef(false)
  useEffect(() => {
    const id = requestAnimationFrame(() => setDrawn(filled))
    setDurMs(seenRef.current ? 400 : 700)
    seenRef.current = true
    return () => cancelAnimationFrame(id)
  }, [filled])

  const rot = 90 // start at 6 o'clock (bottom center); natural SVG dash = clockwise
  const transition = `stroke-dasharray ${durMs}ms cubic-bezier(0.165, 0.84, 0.44, 1)`
  const label = ariaLabel ?? `${Math.round(clamped)} percent`

  const svgStyle = isFull
    ? { flexShrink: 0 }
    : {
        position: 'absolute',
        right: -off,
        [corner === 'tr' ? 'top' : 'bottom']: -off,
        pointerEvents: 'none',
        overflow: 'visible',
      }

  return (
    <svg
      width={box}
      height={box}
      viewBox={`0 0 ${box} ${box}`}
      role="img"
      aria-label={label}
      className={className}
      style={svgStyle}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={hex} stopOpacity="0.25" />
          <stop offset="100%" stopColor={hex} stopOpacity="1" />
        </linearGradient>
      </defs>
      <circle
        cx={c}
        cy={c}
        r={r}
        fill="none"
        stroke={hex}
        strokeOpacity="0.12"
        strokeWidth={stroke}
        strokeLinecap="butt"
        strokeDasharray={isFull ? undefined : `${trackLen} ${circ}`}
        transform={`rotate(${rot} ${c} ${c})`}
      />
      {clamped > 0 ? (
        <circle
          cx={c}
          cy={c}
          r={r}
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth={stroke + 0.5}
          strokeLinecap="butt"
          strokeDasharray={`${drawn} ${circ}`}
          transform={`rotate(${rot} ${c} ${c})`}
          style={{ transition }}
        />
      ) : null}
    </svg>
  )
}
