// src/components/moneyFlow/v2/GradientLineGraph.jsx
//
// Single-line trend graph with a gradient fill (Redesign Spec §10.4 + reference
// gallery). No grid. Optional axis end-labels: Y shows max/mid/min, X shows the
// passed tick labels. Line draws on mount over 600ms ease-out. No glow.

import { useEffect, useId, useState } from 'react'
import { fmtDollar, fmtDollarFull } from '../../../lib/money/format.js'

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
  pointLabels = [],
  endMarker = false,
  className = '',
}) {
  const stroke = COLOR[color] ?? COLOR.teal
  const gradId = `glg-${useId().replace(/:/g, '')}`
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(true))
    return () => cancelAnimationFrame(id)
  }, [])
  const [hoverIdx, setHoverIdx] = useState(null)

  const values = data.map((d) => (typeof d === 'number' ? d : d.value))
  if (values.length < 2) return <svg width={width} height={height} className={className} aria-hidden="true" />

  const endTxt = endMarker ? fmtDollarFull(values[values.length - 1]) : ''
  const endBw = endTxt ? Math.max(52, endTxt.length * 6.6 + 14) : 0

  const padL = axis ? 46 : strokeWidth + 1
  const padR = (strokeWidth + 2) + (endTxt ? endBw + 12 : 0)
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

  // Hover: map the pointer's x (in CSS pixels) into the viewBox, then snap to the
  // nearest data point so the user can read the exact value for any day.
  const onMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect()
    if (!rect.width) return
    const vbX = (e.clientX - rect.left) * (width / rect.width)
    const frac = innerW ? (vbX - padL) / innerW : 0
    setHoverIdx(Math.max(0, Math.min(values.length - 1, Math.round(frac * (values.length - 1)))))
  }
  const onLeave = () => setHoverIdx(null)
  const hover = hoverIdx != null && pts[hoverIdx] ? hoverIdx : null

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      role="img"
      aria-label="trend"
      style={axis ? { cursor: 'crosshair' } : undefined}
      onMouseMove={onMove}
      onMouseLeave={onLeave}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.26" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width={width} height={height} fill="transparent" />
      {yRows.map(([, y], k) => (
        <line key={`grid-${k}`} x1={padL} y1={y} x2={padL + innerW} y2={y} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
      ))}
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
      {endTxt ? (() => {
        const [ex, ey] = last
        const bh = 22
        const bx = ex + 10
        const by = Math.max(2, Math.min(height - bh - 2, ey - bh / 2))
        return (
          <g pointerEvents="none">
            <line x1={ex} y1={ey} x2={bx} y2={by + bh / 2} stroke={stroke} strokeWidth="1" strokeOpacity="0.45" />
            <circle cx={ex} cy={ey} r={strokeWidth + 3.5} fill="none" stroke={stroke} strokeWidth="1.5" strokeOpacity="0.5" />
            <rect x={bx} y={by} width={endBw} height={bh} rx="6" fill={stroke} />
            <text x={bx + endBw / 2} y={by + bh / 2 + 3.5} textAnchor="middle" fontSize="11" className="money" fontWeight="700" fill="#0b0e14">{endTxt}</text>
          </g>
        )
      })() : null}
      {hover != null ? (() => {
        const [hx, hy] = pts[hover]
        const dateTxt = pointLabels[hover] || ''
        const valTxt = fmtDollarFull(values[hover])
        const longest = Math.max(dateTxt.length, valTxt.length)
        const tw = Math.min(innerW || width, Math.max(52, longest * 6.4 + 16))
        const th = dateTxt ? 32 : 20
        const tx = Math.max(padL, Math.min(padL + innerW - tw, hx - tw / 2))
        let ty = hy - th - 10
        if (ty < padT) ty = hy + 12
        return (
          <g pointerEvents="none">
            <line x1={hx} y1={padT} x2={hx} y2={padT + innerH} stroke="rgba(255,255,255,0.22)" strokeWidth="1" strokeDasharray="3 3" />
            <circle cx={hx} cy={hy} r={strokeWidth + 2} fill={stroke} stroke="#0b0e14" strokeWidth="1.5" />
            <rect x={tx} y={ty} width={tw} height={th} rx="6" fill="rgba(12,16,22,0.96)" stroke="rgba(255,255,255,0.14)" />
            {dateTxt ? <text x={tx + tw / 2} y={ty + 13} textAnchor="middle" fontSize="9" fill="rgba(255,255,255,0.55)">{dateTxt}</text> : null}
            <text x={tx + tw / 2} y={ty + (dateTxt ? 25 : 13)} textAnchor="middle" fontSize="11" className="money" fontWeight="600" fill="#fff">{valTxt}</text>
          </g>
        )
      })() : null}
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
