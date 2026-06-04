// src/components/moneyFlow/v2/DeltaChip.jsx
//
// Trend delta indicator (reference gallery): arrow + signed value + "vs last X"
// label, colored by FAVORABILITY, not raw sign. Spending down is good (teal);
// up is bad (rose). Set goodDirection per metric.

import { ArrowDown, ArrowUp } from 'lucide-react'
import { fmtSignedDollar } from '../../../lib/money/format.js'

export default function DeltaChip({
  value = 0,
  format = 'percent', // 'percent' | 'dollar'
  goodDirection = 'up', // which direction is favorable
  label,
  className = '',
}) {
  const n = Number(value) || 0
  const up = n > 0
  const isGood = (up && goodDirection === 'up') || (!up && goodDirection === 'down')
  const color = n === 0 ? 'rgba(255,255,255,0.6)' : isGood ? '#2dd4bf' : '#c14a5c'
  const Arrow = up ? ArrowUp : ArrowDown
  const text = format === 'dollar' ? fmtSignedDollar(n) : `${n > 0 ? '+' : ''}${n.toFixed(1)}%`

  return (
    <div className={`inline-flex items-center gap-1.5 ${className}`}>
      {n !== 0 ? <Arrow size={14} style={{ color }} /> : null}
      <span className="money text-sm font-medium" style={{ color }}>
        {text}
      </span>
      {label ? <span className="text-xs text-[rgba(255,255,255,0.45)]">{label}</span> : null}
    </div>
  )
}
