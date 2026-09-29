/**
 * The evidence-loop ledgers drawn month by month.
 *
 * The tables say what something is worth all-time. These say when it was worth
 * it — a strategy that made everything it has in one good month and has bled
 * since reads identically to a steady earner until you put it on a time axis.
 *
 * Two choices worth knowing about, because both could mislead if made the
 * other way:
 *
 *  · One scale per group, not per row. Every strategy is drawn against the
 *    same axis, so a ±0.4R pattern cannot be made to look like a ±40R one by
 *    being given its own. The cost is that small series are small; the caption
 *    says what the axis is worth.
 *  · A month with no trades is drawn empty, not as zero. The month range is
 *    continuous, so a quiet stretch reads as a gap rather than being closed up
 *    to make a decline look like a plateau.
 */

import { useMemo } from 'react'

const MONTH_W = 26
const CHART_H = 54
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const UP = '#2dd4bf'
const DOWN = '#f87171'

function monthShort(m) {
  const [, mm] = m.split('-')
  return SHORT[Number(mm) - 1] ?? m
}

function fmt(value, metric) {
  const sign = value > 0 ? '+' : ''
  return metric === 'usd'
    ? `${sign}$${Math.abs(value) >= 1000 ? (value / 1000).toFixed(1) + 'k' : value.toFixed(0)}`
    : `${sign}${value.toFixed(2)}R`
}

/** Profit factor from the gross sides, matching the table's own rule. */
function pf(grossWin, grossLoss) {
  if (grossLoss === 0) return grossWin > 0 ? '∞' : '—'
  return (grossWin / grossLoss).toFixed(2)
}

function Bars({ points, max, metric, T }) {
  const mid = CHART_H / 2
  const scale = max > 0 ? (CHART_H / 2 - 4) / max : 0

  return (
    <svg
      width={points.length * MONTH_W}
      height={CHART_H}
      style={{ display: 'block', flexShrink: 0 }}
      role="img"
      aria-label={`${points.filter((p) => p.n > 0).length} months with resolved trades`}
    >
      {/* Zero line — drawn across the whole range so empty months still sit on it. */}
      <line x1={0} y1={mid} x2={points.length * MONTH_W} y2={mid} stroke={T.borderDefault} strokeWidth="1" />
      {points.map((p, i) => {
        const x = i * MONTH_W
        if (p.n === 0) {
          // Nothing traded. A faint tick, so the month is visibly present and
          // visibly empty — a zero-height bar would read as "broke even".
          return (
            <g key={p.month}>
              <title>{`${p.month} — no resolved trades`}</title>
              <rect x={x} y={0} width={MONTH_W} height={CHART_H} fill="transparent" />
              <circle cx={x + MONTH_W / 2} cy={mid} r="1" fill={T.fgTertiary} />
            </g>
          )
        }
        const h = Math.max(1.5, Math.abs(p.value) * scale)
        const up = p.value >= 0
        return (
          <g key={p.month}>
            <title>
              {`${p.month}\n${fmt(p.value, metric)} over ${p.n} trade${p.n === 1 ? '' : 's'}`
                + `\n${p.wins}W / ${p.losses}L · profit factor ${pf(p.grossWin, p.grossLoss)}`}
            </title>
            <rect x={x} y={0} width={MONTH_W} height={CHART_H} fill="transparent" />
            <rect
              x={x + 4}
              y={up ? mid - h : mid}
              width={MONTH_W - 8}
              height={h}
              rx="1.5"
              fill={up ? UP : DOWN}
              opacity={0.85}
            />
          </g>
        )
      })}
    </svg>
  )
}

function Axis({ months, T }) {
  let lastYear = null
  return (
    <svg width={months.length * MONTH_W} height={26} style={{ display: 'block', flexShrink: 0 }} aria-hidden="true">
      {months.map((m, i) => {
        const [y] = m.split('-')
        const newYear = y !== lastYear
        lastYear = y
        return (
          <g key={m}>
            <text
              x={i * MONTH_W + MONTH_W / 2} y={10}
              textAnchor="middle" fontSize="9" fill={T.fgTertiary}
            >{monthShort(m)}</text>
            {newYear && (
              <text
                x={i * MONTH_W + MONTH_W / 2} y={21}
                textAnchor="middle" fontSize="8" fontWeight="600" fill={T.fgTertiary}
              >{y}</text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

/**
 * One ledger's worth of series.
 *
 * `label` turns a series key into what the table above calls it, so the two
 * views name the same thing the same way.
 */
export function MonthlyGroup({ T, title, group, months, label }) {
  const max = useMemo(() => Math.max(
    0,
    ...group.series.flatMap((s) => s.points.map((p) => Math.abs(p.value))),
  ), [group])

  if (group.series.length === 0) {
    return (
      <>
        <div style={LEDGER_TITLE(T)}>{title}</div>
        <p style={{ fontSize: 12, color: T.fgTertiary, margin: '0 0 24px' }}>
          Nothing has resolved a trade yet, so there is no history to draw.
        </p>
      </>
    )
  }

  return (
    <>
      <div style={LEDGER_TITLE(T)}>{title}</div>
      <p style={{ fontSize: 11, color: T.fgTertiary, margin: '0 0 8px', maxWidth: 580, lineHeight: 1.5 }}>
        One scale across every row — the tallest bar is {fmt(max, group.metric)}. Empty months are months
        with no resolved trades, not break-even ones. Hover any bar for that month&rsquo;s record.
      </p>

      <div style={{ overflowX: 'auto', marginBottom: 24 }}>
        <div style={{ display: 'inline-block', minWidth: '100%' }}>
          {group.series.map((s) => (
            <div
              key={s.key}
              style={{
                display: 'flex', alignItems: 'center', gap: 14,
                borderTop: `0.5px solid ${T.borderDefault}`, padding: '6px 0',
              }}
            >
              <div style={{ width: 190, flexShrink: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: T.fgPrimary }}>{label(s.key)}</div>
                <div style={{ fontSize: 10, color: T.fgTertiary, fontFamily: 'monospace' }}>
                  {s.total.n} trades · {s.total.wins}W / {s.total.losses}L
                </div>
              </div>

              <Bars points={s.points} max={max} metric={group.metric} T={T} />

              <div style={{
                width: 80, flexShrink: 0, textAlign: 'right', fontFamily: 'monospace', fontSize: 12,
                color: s.total.value > 0 ? UP : s.total.value < 0 ? DOWN : T.fgTertiary,
              }}>
                {fmt(s.total.value, group.metric)}
              </div>
            </div>
          ))}

          <div style={{ display: 'flex', gap: 14, borderTop: `0.5px solid ${T.borderDefault}`, paddingTop: 4 }}>
            <div style={{ width: 190, flexShrink: 0 }} />
            <Axis months={months} T={T} />
          </div>
        </div>
      </div>

      {group.empty.length > 0 && (
        <p style={{ fontSize: 11, color: T.fgTertiary, margin: '-14px 0 24px', maxWidth: 580, lineHeight: 1.5 }}>
          No resolved trades yet, so nothing to draw: {group.empty.map(label).join(', ')}.
        </p>
      )}
    </>
  )
}

const LEDGER_TITLE = (T) => ({
  fontSize: 11, fontWeight: 600, color: T.fgTertiary,
  textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8,
})

/** The Table / Monthly switch that sits in the section header. */
export function ViewToggle({ T, value, onChange }) {
  const opt = (v, text) => (
    <button
      key={v}
      onClick={() => onChange(v)}
      style={{
        padding: '3px 10px', borderRadius: 5, fontSize: 11, fontWeight: 600, cursor: 'pointer',
        border: `1px solid ${value === v ? 'rgba(45,212,191,0.28)' : 'transparent'}`,
        background: value === v ? 'rgba(13,148,136,0.14)' : 'transparent',
        color: value === v ? '#2dd4bf' : T.fgTertiary,
        transition: 'all .15s',
      }}
    >
      {text}
    </button>
  )
  return (
    <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
      {opt('table', 'Table')}
      {opt('monthly', 'Monthly')}
    </div>
  )
}
