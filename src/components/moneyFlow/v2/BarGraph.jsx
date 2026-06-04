// src/components/moneyFlow/v2/BarGraph.jsx
//
// Vertical bar graph (Redesign Spec §10.4 + reference gallery). Min gap, value
// label on top of each bar, per-bar gradient (transparent -> color), and a faint
// full-height track with a 45-degree halftone behind each bar. No grid, no glow.
// Horizontal bars are banned by the spec — vertical only.

import { useEffect, useId, useState } from 'react'
import { fmtDollar } from '../../../lib/money/format.js'

const COLOR = {
  teal: '#2dd4bf',
  magenta: '#d946ef',
  purple: '#a855f7',
  lavender: '#a78bfa',
}

export default function BarGraph({
  data = [],
  width = 360,
  height = 150,
  color = 'teal',
  gap = 5,
  showValues = true,
  className = '',
}) {
  const uid = useId().replace(/:/g, '')
  const hatchId = `barhatch-${uid}`
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(true))
    return () => cancelAnimationFrame(id)
  }, [])

  const values = data.map((d) => (typeof d === 'number' ? d : d.value))
  const labels = data.map((d) => (typeof d === 'number' ? '' : d.label || ''))
  const colors = data.map((d) => (typeof d === 'number' ? null : d.color || null))
  if (!values.length) return <svg width={width} height={height} className={className} aria-hidden="true" />

  const base = COLOR[color] ?? COLOR.teal
  const max = Math.max(...values, 0) || 1
  const valueH = showValues ? 16 : 0
  const labelH = labels.some(Boolean) ? 16 : 0
  const innerH = height - labelH - valueH
  const n = values.length
  const barW = Math.max(2, (width - gap * (n - 1)) / n)

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={className} role="img" aria-label="bars">
      <defs>
        <pattern id={hatchId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="6" height="6" fill="rgba(255,255,255,0.015)" />
          <line x1="0" y1="0" x2="0" y2="6" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
        </pattern>
        {values.map((v, i) => {
          const col = colors[i] || base
          return (
            <linearGradient key={i} id={`barfill-${uid}-${i}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={col} stopOpacity="0.95" />
              <stop offset="100%" stopColor={col} stopOpacity="0.22" />
            </linearGradient>
          )
        })}
      </defs>
      {values.map((v, i) => {
        const h = (v / max) * (innerH - 2)
        const x = i * (barW + gap)
        const yTop = valueH + (innerH - h)
        return (
          <g key={i}>
            <rect x={x} y={valueH} width={barW} height={innerH} fill={`url(#${hatchId})`} />
            <rect
              x={x}
              y={shown ? yTop : valueH + innerH}
              width={barW}
              height={shown ? h : 0}
              fill={`url(#barfill-${uid}-${i})`}
              style={{
                transition: `y 400ms cubic-bezier(0.16, 1, 0.3, 1) ${i * 30}ms, height 400ms cubic-bezier(0.16, 1, 0.3, 1) ${i * 30}ms`,
              }}
            />
            {showValues ? (
              <text x={x + barW / 2} y={valueH - 5} textAnchor="middle" fontSize="10" className="money" fill="rgba(255,255,255,0.70)">
                {fmtDollar(v)}
              </text>
            ) : null}
            {labels[i] ? (
              <text x={x + barW / 2} y={height - 3} textAnchor="middle" fontSize="10" fill="rgba(255,255,255,0.40)">
                {labels[i]}
              </text>
            ) : null}
          </g>
        )
      })}
    </svg>
  )
}
