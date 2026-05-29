// src/components/moneyFlow/MoneyFlowChart.jsx
// Reusable chart component for all Money Flow sub-tools (Weekly Budget, 401k, Debt, Goals, Net Worth).
// Uses Recharts BarChart — teal gradient for normal bars, purple gradient + diagonal fill for selected.

import {
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts'

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Format a dollar value: $123 for whole numbers, $1.2k for thousands. */
function fmtDollar(n) {
  if (n == null) return '$—'
  const abs = Math.abs(n)
  if (abs >= 1000) return `$${(n / 1000).toFixed(1)}k`
  return `$${Math.round(n)}`
}

/** Format a delta number with sign and arrow arrow indicator. */
function fmtDelta(delta) {
  if (delta == null || delta === 0) return { text: '—', up: null }
  return {
    text: `${delta > 0 ? '+' : ''}${fmtDollar(Math.abs(delta))} vs last period`,
    up: delta > 0,
  }
}

// ── Custom Tooltip ─────────────────────────────────────────────────────────────

function MoneyFlowTooltip({ active, payload, buckets, selectedBucket }) {
  if (!active || !payload || !payload.length) return null

  const data = payload[0].payload
  const bucket = buckets.find(b => b.id === data.id)
  if (!bucket) return null

  const isSelected = bucket.id === selectedBucket
  const delta = fmtDelta(bucket.delta)
  const hasCap = bucket.cap != null

  // Determine delta arrow color: teal = good, red = bad
  let arrowColor = 'var(--money-flow-positive)'
  if (delta.up !== null) {
    const isGood = bucket.deltaGood ? delta.up : !delta.up
    arrowColor = isGood ? 'var(--money-flow-positive)' : 'var(--money-flow-negative)'
  }
  const arrowChar = delta.up === true ? '↑' : delta.up === false ? '↓' : ''

  return (
    <div
      style={{
        background: 'rgba(10, 12, 22, 0.92)',
        border: '1px solid rgba(168, 85, 247, 0.30)',
        borderRadius: 10,
        padding: '10px 14px',
        boxShadow: '0 8px 32px rgba(0,0,0,0.45)',
        minWidth: 170,
        backdropFilter: 'blur(12px)',
      }}
    >
      {/* Line 1: $76 spent on Fun */}
      <div style={{ fontWeight: 700, fontSize: 14, color: 'rgba(255,255,255,0.92)', marginBottom: 3 }}>
        {fmtDollar(bucket.value)} {bucket.label}
      </div>

      {/* Line 2: 16% of week · +$12 vs last week */}
      {bucket.delta != null && delta.text !== '—' ? (
        <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginBottom: hasCap ? 3 : 0 }}>
          {arrowChar && (
            <span style={{ color: arrowColor, marginRight: 3 }}>{arrowChar}</span>
          )}
          {delta.text}
        </div>
      ) : null}

      {/* Line 3 (optional): Cap: $80 */}
      {hasCap && (
        <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.38)' }}>
          Cap: {fmtDollar(bucket.cap)}
        </div>
      )}
    </div>
  )
}

// ── Anchor Number ─────────────────────────────────────────────────────────────

function AnchorNumber({ anchor }) {
  if (!anchor) return null
  // valuePrefix / valueSuffix: optional strings rendered before/after the formatted number
  // e.g. prefix="~" suffix=" projected" → "~$1.2M projected"
  const { label, value, subline, valuePositive, valuePrefix = '', valueSuffix = '' } = anchor

  let valueColor = 'var(--money-flow-neutral)'
  if (value !== 0 && value != null) {
    valueColor = valuePositive !== false ? 'var(--money-flow-positive)' : 'var(--money-flow-negative)'
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {label && (
        <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
          {label}
        </div>
      )}
      <div style={{ fontSize: 28, fontWeight: 700, color: valueColor, lineHeight: 1.15 }}>
        {valuePrefix}{fmtDollar(value)}{valueSuffix}
      </div>
      {subline && (
        <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>
          {subline}
        </div>
      )}
    </div>
  )
}

// ── Time Selector ─────────────────────────────────────────────────────────────

function TimeSelector({ timeRange, timeRangeOptions, onTimeRangeChange }) {
  if (!timeRangeOptions || !timeRangeOptions.length) return null
  return (
    <select
      value={timeRange}
      onChange={e => onTimeRangeChange && onTimeRangeChange(e.target.value)}
      style={{
        background: 'rgba(255,255,255,0.06)',
        border: '1px solid rgba(255,255,255,0.10)',
        borderRadius: 7,
        color: 'rgba(255,255,255,0.72)',
        fontSize: 12,
        padding: '4px 10px',
        cursor: 'pointer',
        outline: 'none',
        appearance: 'none',
        WebkitAppearance: 'none',
        paddingRight: 26,
        backgroundImage:
          "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' stroke='rgba(255,255,255,0.45)' stroke-width='1.5' fill='none' stroke-linecap='round'/%3E%3C/svg%3E\")",
        backgroundRepeat: 'no-repeat',
        backgroundPosition: 'right 8px center',
      }}
    >
      {timeRangeOptions.map(opt => (
        <option key={opt.value} value={opt.value} style={{ background: '#1a1c2e' }}>
          {opt.label}
        </option>
      ))}
    </select>
  )
}

// ── Main Component ─────────────────────────────────────────────────────────────

export default function MoneyFlowChart({
  anchor,
  buckets = [],
  selectedBucket = null,
  onBucketSelect,
  timeRange,
  timeRangeOptions = [],
  onTimeRangeChange,
}) {
  // Enforce max 6 buckets
  const displayBuckets = buckets.slice(0, 6)

  // Recharts needs a data array
  const chartData = displayBuckets.map(b => ({ ...b, _value: b.value ?? 0 }))

  const handleClick = (data) => {
    if (!onBucketSelect) return
    const clickedId = data?.id
    if (!clickedId) return
    onBucketSelect(clickedId === selectedBucket ? null : clickedId)
  }

  return (
    <div
      style={{
        background: 'var(--color-bg-glass)',
        backgroundImage: 'radial-gradient(circle, rgba(255,255,255,0.03) 1px, transparent 1px)',
        backgroundSize: '16px 16px',
        borderRadius: 12,
        border: '1px solid rgba(255,255,255,0.08)',
        padding: '16px 16px 10px',
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}
    >
      {/* Header row */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <AnchorNumber anchor={anchor} />
        <TimeSelector
          timeRange={timeRange}
          timeRangeOptions={timeRangeOptions}
          onTimeRangeChange={onTimeRangeChange}
        />
      </div>

      {/* Chart */}
      <ResponsiveContainer width="100%" height={200}>
        <BarChart
          data={chartData}
          barCategoryGap="30%"
          margin={{ top: 4, right: 4, left: 0, bottom: 0 }}
        >
          <defs>
            {/* Teal gradient for normal bars */}
            <linearGradient id="mf-bar-teal" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(20,184,166,0.9)" />
              <stop offset="100%" stopColor="rgba(13,148,136,0.5)" />
            </linearGradient>

            {/* Purple gradient for selected bar */}
            <linearGradient id="mf-bar-selected" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(168,85,247,0.9)" />
              <stop offset="100%" stopColor="rgba(124,58,237,0.5)" />
            </linearGradient>

            {/* Diagonal fill pattern overlaid on selected bars */}
            <pattern
              id="mf-diagonal"
              patternUnits="userSpaceOnUse"
              width="8"
              height="8"
              patternTransform="rotate(45)"
            >
              <line x1="0" y1="0" x2="0" y2="8" stroke="rgba(255,255,255,0.15)" strokeWidth="3" />
            </pattern>

            {/* Combined: selected gradient + diagonal overlay */}
            <pattern
              id="mf-bar-selected-full"
              patternUnits="userSpaceOnUse"
              width="8"
              height="8"
              patternTransform="rotate(45)"
            >
              <rect width="8" height="8" fill="url(#mf-bar-selected)" />
              <line x1="0" y1="0" x2="0" y2="8" stroke="rgba(255,255,255,0.15)" strokeWidth="3" />
            </pattern>
          </defs>

          <CartesianGrid
            horizontal={true}
            vertical={false}
            stroke="rgba(255,255,255,0.05)"
            strokeDasharray="3 4"
          />

          <XAxis
            dataKey="label"
            tick={{ fill: 'rgba(255,255,255,0.38)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />

          <YAxis hide={true} />

          <Tooltip
            cursor={{ fill: 'rgba(255,255,255,0.04)' }}
            content={
              <MoneyFlowTooltip
                buckets={displayBuckets}
                selectedBucket={selectedBucket}
              />
            }
          />

          <Bar
            dataKey="_value"
            radius={[8, 8, 0, 0]}
            onClick={handleClick}
            cursor="pointer"
            isAnimationActive={true}
          >
            {chartData.map((b) => {
              const isSelected = b.id === selectedBucket
              return (
                <Cell
                  key={b.id}
                  fill={isSelected ? 'url(#mf-bar-selected-full)' : 'url(#mf-bar-teal)'}
                  cursor="pointer"
                />
              )
            })}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
