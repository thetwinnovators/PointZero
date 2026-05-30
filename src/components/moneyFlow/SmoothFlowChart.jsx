// src/components/moneyFlow/SmoothFlowChart.jsx
// v2 — Custom SVG multi-series chart. Jagged polylines, area fill under Income, volume bars, scrubber.
import { useState, useId } from 'react'
import { Download, MoreHorizontal } from 'lucide-react'

/* ── Chart geometry (SVG coordinate space) ───────────────────── */
const W  = 1000              // viewBox width
const H  = 330               // viewBox height
const PX0 = 62, PX1 = 978   // plot x: left edge, right edge
const PY1 = 18,  PY0 = 232  // plot y: top (high), bottom (baseline/zero)
const BY1 = 246, BY0 = 312  // volume-bar strip y: top, bottom

const SVG_PX_H = 286         // rendered pixel height for the SVG element

/* ── Period config ───────────────────────────────────────────── */
const PERIODS = {
  '1D':  { n: 18, months: 1 / 30 },
  '7D':  { n: 14, months: 7 / 30 },
  '1M':  { n: 20, months: 1 },
  '3M':  { n: 26, months: 3 },
  'All': { n: 36, months: 12 },
}

const X_LABELS = {
  '1D':  ['8hr','6hr','4hr','2hr','Now'],
  '7D':  ['7d ago','5d','3d','1d','Today'],
  '1M':  ['4 wk ago','3 wk','2 wk','1 wk','Today'],
  '3M':  ['3 mo ago','','2 mo ago','','1 mo ago','Today'],
  'All': ['12 mo ago','9 mo','6 mo','3 mo','Today'],
}

/* ── Data generation (deterministic from financial params) ───── */
function buildSeries(monthlyIncome, monthlyBills, monthlyDebtCost, n, totalMonths) {
  const perPt = totalMonths / n
  const inc = monthlyIncome * perPt
  const out = monthlyBills  * perPt
  const dbt = monthlyDebtCost * perPt
  let ci = 0, co = 0, cd = 0
  return Array.from({ length: n }, (_, k) => {
    ci += inc * (1 + Math.sin(k * 2.40) * 0.07)
    co += out * (1 + Math.sin(k * 1.73 + 1) * 0.11)
    cd += dbt * (1 + Math.sin(k * 0.55) * 0.03)
    const saved = Math.max(0, ci - co - cd)
    return {
      income:   ci,
      out:      co,
      debtCost: cd,
      saved,
      netFlow:  (inc - out - dbt) + Math.sin(k * 1.18) * inc * 0.22,
    }
  })
}

/* ── SVG point helpers ───────────────────────────────────────── */
function mkPts(vals, maxVal, n) {
  const xStep = (PX1 - PX0) / Math.max(1, n - 1)
  return vals
    .map((v, i) => {
      const x = PX0 + i * xStep
      const y = PY0 - (Math.min(v, maxVal) / maxVal) * (PY0 - PY1)
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
}

function mkArea(pts) {
  const arr = pts.split(' ')
  const x0 = arr[0].split(',')[0]
  const xN = arr[arr.length - 1].split(',')[0]
  return `M ${x0},${PY0} ${arr.map(p => `L ${p}`).join(' ')} L ${xN},${PY0} Z`
}

/* ── Y SVG-unit → rendered pixel ─────────────────────────────── */
const toPixY = (ySvg) => ySvg * SVG_PX_H / H

/* ── Formatting ─────────────────────────────────────────────── */
const fmtK = v => v >= 1_000 ? `$${(v / 1_000).toFixed(0)}k` : `$${Math.round(v)}`

/* ── Component ───────────────────────────────────────────────── */
export default function SmoothFlowChart({
  anchor, periods, legend, callouts,
  monthlyIncome   = 5_000,
  monthlyBills    = 3_000,
  monthlyDebtCost = 44,
}) {
  const uid = useId().replace(/:/g, '')
  const [activePeriod, setActivePeriod] = useState(periods?.[3] ?? '3M')

  const { n, months } = PERIODS[activePeriod] ?? PERIODS['3M']
  const data    = buildSeries(monthlyIncome, monthlyBills, monthlyDebtCost, n, months)
  const maxVal  = Math.max(data[data.length - 1]?.income ?? 1, 1)
  const maxNet  = Math.max(...data.map(d => Math.abs(d.netFlow)), 1)
  const last    = data[n - 1]

  const incPts = mkPts(data.map(d => d.income),   maxVal, n)
  const outPts = mkPts(data.map(d => d.out),       maxVal, n)
  const dbtPts = mkPts(data.map(d => d.debtCost),  maxVal, n)
  const savPts = mkPts(data.map(d => d.saved),     maxVal, n)

  const xStep  = (PX1 - PX0) / Math.max(1, n - 1)
  const scrubX = (PX0 + (n - 1) * xStep).toFixed(1)
  const scrubY = (PY0 - last.income / maxVal * (PY0 - PY1)).toFixed(1)
  const barW   = Math.max(3, xStep * 0.50)

  const yTicks = [maxVal, maxVal * 0.67, maxVal * 0.33, 0]
  const xLbls  = X_LABELS[activePeriod] ?? X_LABELS['3M']

  const GID = (name) => `sfc-${uid}-${name}`

  return (
    <div className="mf-card mf-card--gradient-border mb-4">
      <div className="rounded-[13px] p-5" style={{ background: 'rgba(8,10,18,0.92)' }}>

        {/* ── Header ── */}
        <div className="flex items-start justify-between gap-6 mb-3">
          {/* KPI */}
          <div>
            <p className="text-[10px] uppercase tracking-[0.14em] font-semibold mb-1.5" style={{ color: 'var(--text-tertiary)' }}>
              {anchor?.label ?? 'Net kept'}
            </p>
            <p className={`text-[42px] font-semibold leading-none money ${(anchor?.valuePositive ?? true) ? 'text-teal-300' : 'text-rose-300'}`}>
              {(anchor?.value ?? 0) < 0 ? '-' : ''}${Math.round(Math.abs(anchor?.value ?? 0)).toLocaleString()}
              <span className="text-[22px] ml-0.5" style={{ color: 'var(--text-secondary)' }}>
                .{String(Math.round(Math.abs(((anchor?.value ?? 0) % 1)) * 100)).padStart(2, '0')}
              </span>
            </p>
            <p className="text-[12.5px] mt-2" style={{ color: 'var(--text-secondary)' }}>{anchor?.subline}</p>
          </div>

          {/* Controls + legend */}
          <div className="flex flex-col gap-2.5 items-end flex-shrink-0">
            <div className="flex items-center gap-2">
              <div
                className="inline-flex rounded-lg p-[2px]"
                style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}
              >
                {(periods ?? ['1D', '7D', '1M', '3M', 'All']).map(p => (
                  <button
                    key={p}
                    onClick={() => setActivePeriod(p)}
                    className="px-3 py-[5px] text-[11px] rounded-md transition-colors"
                    style={{
                      background: activePeriod === p ? 'rgba(255,255,255,0.10)' : 'transparent',
                      color:      activePeriod === p ? 'var(--text-primary)' : 'var(--text-tertiary)',
                      fontWeight: activePeriod === p ? 600 : 400,
                    }}
                  >{p}</button>
                ))}
              </div>
              <button
                className="w-[30px] h-[30px] rounded-md flex items-center justify-center transition-colors"
                style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', color: 'var(--text-secondary)' }}
                aria-label="Export"
              >
                <Download size={13} strokeWidth={1.75} />
              </button>
              <button
                className="w-[30px] h-[30px] rounded-md flex items-center justify-center transition-colors"
                style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', color: 'var(--text-secondary)' }}
                aria-label="Options"
              >
                <MoreHorizontal size={13} strokeWidth={1.75} />
              </button>
            </div>
            {legend && (
              <div className="flex items-center gap-3.5 flex-wrap justify-end">
                {legend.map(l => (
                  <span key={l.key} className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    <span style={{ width: 8, height: 2, borderRadius: 0, background: l.color, display: 'inline-block' }} />
                    {l.label}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* ── SVG chart area ── */}
        <div style={{ position: 'relative' }}>

          {/* Y-axis labels (HTML overlay, pixel-accurate) */}
          <div style={{ position: 'absolute', left: 0, top: 0, width: 56, height: SVG_PX_H, pointerEvents: 'none' }}>
            {yTicks.map((v, i) => (
              <span
                key={i}
                style={{
                  position: 'absolute',
                  right: 6,
                  top: toPixY(PY0 - (v / maxVal) * (PY0 - PY1)),
                  transform: 'translateY(-50%)',
                  fontSize: 10,
                  fontFamily: '"Space Grotesk", monospace',
                  color: 'rgba(255,255,255,0.22)',
                  lineHeight: 1,
                  whiteSpace: 'nowrap',
                }}
              >
                {fmtK(v)}
              </span>
            ))}
          </div>

          {/* SVG */}
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            style={{ width: '100%', height: SVG_PX_H, display: 'block' }}
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={GID('inc')} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%"   stopColor="#5eead4" stopOpacity="1"/>
                <stop offset="50%"  stopColor="#5eead4" stopOpacity="0.35"/>
                <stop offset="100%" stopColor="#5eead4" stopOpacity="1"/>
              </linearGradient>
              <linearGradient id={GID('out')} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%"   stopColor="#a78bfa" stopOpacity="1"/>
                <stop offset="50%"  stopColor="#a78bfa" stopOpacity="0.35"/>
                <stop offset="100%" stopColor="#a78bfa" stopOpacity="1"/>
              </linearGradient>
              <linearGradient id={GID('dbt')} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%"   stopColor="#f87171" stopOpacity="1"/>
                <stop offset="50%"  stopColor="#f87171" stopOpacity="0.35"/>
                <stop offset="100%" stopColor="#f87171" stopOpacity="1"/>
              </linearGradient>
              <linearGradient id={GID('sav')} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%"   stopColor="#4ade80" stopOpacity="1"/>
                <stop offset="50%"  stopColor="#4ade80" stopOpacity="0.35"/>
                <stop offset="100%" stopColor="#4ade80" stopOpacity="1"/>
              </linearGradient>
              <linearGradient id={GID('area')} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%"   stopColor="#5eead4" stopOpacity="0.26"/>
                <stop offset="100%" stopColor="#5eead4" stopOpacity="0"/>
              </linearGradient>
            </defs>

            {/* Grid lines */}
            <g stroke="rgba(255,255,255,0.04)" strokeWidth="1">
              {yTicks.map((v, i) => {
                const y = (PY0 - (v / maxVal) * (PY0 - PY1)).toFixed(1)
                return <line key={i} x1={PX0} y1={y} x2={PX1} y2={y} />
              })}
            </g>

            {/* Volume bars */}
            <g>
              {data.map((d, i) => {
                const cx  = PX0 + i * xStep
                const h   = Math.max(2, Math.abs(d.netFlow) / maxNet * (BY0 - BY1))
                const pos = d.netFlow >= 0
                return (
                  <rect
                    key={i}
                    x={(cx - barW / 2).toFixed(1)} y={(BY0 - h).toFixed(1)}
                    width={barW.toFixed(1)}         height={h.toFixed(1)}
                    fill={pos ? '#5eead4' : '#a78bfa'}
                    fillOpacity={pos ? 0.55 : 0.45}
                  />
                )
              })}
            </g>

            {/* Income area fill */}
            <path d={mkArea(incPts)} fill={`url(#${GID('area')})`} />

            {/* Series polylines */}
            <polyline points={incPts} fill="none" stroke={`url(#${GID('inc')})`} strokeWidth="1.75" strokeLinecap="square" strokeLinejoin="miter" />
            <polyline points={outPts} fill="none" stroke={`url(#${GID('out')})`} strokeWidth="1.5"  strokeLinecap="square" strokeLinejoin="miter" />
            <polyline points={dbtPts} fill="none" stroke={`url(#${GID('dbt')})`} strokeWidth="1.5"  strokeLinecap="square" strokeLinejoin="miter" />
            <polyline points={savPts} fill="none" stroke={`url(#${GID('sav')})`} strokeWidth="1.5"  strokeLinecap="square" strokeLinejoin="miter" />

            {/* Scrubber line */}
            <line
              x1={scrubX} y1={PY1} x2={scrubX} y2={BY0}
              stroke="#5eead4" strokeOpacity="0.45" strokeWidth="1" strokeDasharray="3 3"
            />
            {/* Scrubber dot on income line */}
            <circle cx={scrubX} cy={scrubY} r="6"   fill="#0b0f1c" stroke="#5eead4" strokeWidth="2" />
            <circle cx={scrubX} cy={scrubY} r="2.5" fill="#5eead4" />
          </svg>

          {/* Scrubber tooltip card */}
          <div
            style={{
              position: 'absolute', top: 10, right: 0,
              minWidth: 190, padding: '10px 13px',
              background: 'rgba(10,12,22,0.93)',
              border: '1px solid rgba(255,255,255,0.10)',
              borderRadius: 8,
              backdropFilter: 'blur(8px)',
              fontSize: 12,
              zIndex: 2,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 600, marginBottom: 8, paddingBottom: 7, borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#5eead4', display: 'inline-block' }} />
              Today
            </div>
            {[
              { label: 'Income',    v: last.income,   pos: true  },
              { label: 'Out',       v: last.out,      pos: false },
              { label: 'Debt cost', v: last.debtCost, pos: false },
              { label: 'Net kept',  v: last.saved,    pos: true  },
            ].map(r => (
              <div key={r.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '3px 0', color: 'rgba(255,255,255,0.50)' }}>
                <span>{r.label}</span>
                <span className="money" style={{ color: r.pos ? '#4ade80' : '#f87171', fontWeight: 500 }}>
                  {r.pos ? '+' : '−'}${Math.round(r.v).toLocaleString()}
                </span>
              </div>
            ))}
          </div>

          {/* X-axis labels */}
          <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 5, paddingLeft: '5.8%', paddingRight: '0.5%', fontSize: 10.5, letterSpacing: '0.04em' }}>
            {xLbls.map((lbl, i) => (
              <span key={i} style={{
                fontWeight: i === xLbls.length - 1 ? 600 : 400,
                color: i === xLbls.length - 1 ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.35)',
              }}>
                {lbl}
              </span>
            ))}
          </div>
        </div>

        {/* ── Callouts row ── */}
        {callouts && (
          <div
            className="grid grid-cols-4 gap-3 mt-3.5 pt-3.5"
            style={{ borderTop: '1px solid rgba(255,255,255,0.07)' }}
          >
            {callouts.map(c => (
              <div key={c.label}>
                <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.10em] font-semibold mb-1" style={{ color: 'var(--text-tertiary)' }}>
                  <span style={{ width: 7, height: 2, background: c.color, display: 'inline-block' }} />
                  {c.label}
                </div>
                <div className="text-[18px] font-semibold money" style={{ color: c.color, letterSpacing: '-0.01em' }}>
                  ${Math.round(Math.abs(c.value ?? 0)).toLocaleString()}
                </div>
                {c.delta != null && (
                  <div className="text-[11px] mt-0.5" style={{ color: c.delta >= 0 ? '#4ade80' : '#f87171' }}>
                    {c.delta >= 0 ? '▲' : '▼'} <span className="money">${Math.abs(Math.round(c.delta)).toLocaleString()}</span> this month
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

      </div>
    </div>
  )
}
