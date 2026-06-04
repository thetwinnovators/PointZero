// src/components/moneyFlow/v2/GradientLineGraph.jsx
//
// Single-line trend graph with a gradient fill (Redesign Spec §10.4 + reference
// gallery). No grid. Optional axis end-labels: Y shows max/mid/min, X shows the
// passed tick labels. Line draws on mount over 600ms ease-out. No glow.

import { useEffect, useId, useState } from 'react'
import { fmtDollar } from '../../../lib/money/format.js'

const COLOR = {
  teal: '#2dd4bf',
  magenta: '#d946ef',
  purple: '#a855f7',
  lavender: '#a78bfa',
  rose: '#9e2a3b', // maroon
}

export default function GradientLineGraph({
  data = [],
  width = 320,
  height = 110,
  color = 'teal',
  strokeWidth = 2,
  showEndpoints = false,
  axis = false,
  xLabels = [],
  className = '',
}) {
  const stroke = COLOR[color] ?? COLOR.teal
  const gradId = `glg-${useId().replace(/:/g, '')}`
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(true))
    return () => cancelAnimationFrame(id)
  }, [])

  const values = data.map((d) => (typeof d === 'number' ? d : d.value))
  if (values.length < 2) return <svg width={width} height={height} className={className} aria-hidden="true" />

  const padL = axis ? 46 : strokeWidth + 1
  const padR = strokeWidth + 2
  const padT = 8
  const padB = axis && xLabels.length ? 18 : strokeWidth + 1
  const innerW = width - padL - padR
  const innerH = height - padT - padB
  const max = Math.max(...values)
  const min = Math.min(...values)
  const range = max - min || 1
  const pts = values.map((v, i) => [
    padL + (i / (values.length - 1)) * innerW,
    padT + innerH - ((v - min) / range) * innerH,
  ])
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join(' ')
  const area = `${line} L ${(padL + innerW).toFixed(2)} ${(padT + innerH).toFixed(2)} L ${padL.toFixed(2)} ${(padT + innerH).toFixed(2)} Z`
  const last = pts[pts.length - 1]
  const yRows = axis ? [[max, padT], [(max + min) / 2, padT + innerH / 2], [min, padT + innerH]] : []

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={className} role="img" aria-label="trend">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.26" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      {yRows.map(([yv, y], k) => (
        <text key={k} x={padL - 8} y={y + 3} textAnchor="end" fontSize="10" className="money" fill="rgba(255,255,255,0.40)">
          {fmtDollar(yv)}
        </text>
      ))}
      <path d={area} fill={`url(#${gradId})`} style={{ opacity: shown ? 1 : 0, transition: 'opacity 600ms ease-out' }} />
      <path
        d={line}
        fill="none"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={1}
        style={{
          strokeDasharray: 1,
          strokeDashoffset: shown ? 0 : 1,
          transition: 'stroke-dashoffset 600ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      />
      {showEndpoints ? <circle cx={last[0]} cy={last[1]} r={strokeWidth + 1.5} fill={stroke} /> : null}
      {axis && xLabels.length
        ? xLabels.map((xl, k) => (
            <text
              key={k}
              x={padL + (k / (xLabels.length - 1)) * innerW}
              y={height - 4}
              textAnchor="middle"
              fontSize="10"
              fill="rgba(255,255,255,0.40)"
            >
              {xl}
            </text>
          ))
        : null}
    </svg>
  )
}
