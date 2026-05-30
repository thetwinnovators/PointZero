// src/components/moneyFlow/SmoothFlowChart.jsx
import { useId, useState } from 'react'
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, ResponsiveContainer, Tooltip } from 'recharts'
import InfoTip from './InfoTip.jsx'
import { Download, MoreHorizontal } from 'lucide-react'

const PERIODS = ['1D', '7D', '1M', '3M', 'All']

export default function SmoothFlowChart({ data, anchor, periods, legend, callouts }) {
  const uid = useId().replace(/:/g, '')
  const [activePeriod, setActivePeriod] = useState(periods?.[2] ?? '1M')

  return (
    <div className="mf-card mf-card--gradient-border mb-4">
      <div className="rounded-[13px] p-5" style={{ background: 'rgba(8,10,18,0.92)' }}>
        {/* Header row */}
        <div className="flex items-start justify-between gap-6 mb-3">
          {/* Left: KPI */}
          <div>
            <p className="text-[10px] uppercase tracking-[0.14em] font-semibold mb-1.5" style={{ color: 'var(--text-tertiary)' }}>
              {anchor.label}
            </p>
            <p className={`text-[42px] font-semibold leading-none money ${anchor.valuePositive ? 'text-teal-300' : 'text-rose-300'}`}>
              {anchor.value < 0 ? '-' : ''}${Math.round(Math.abs(anchor.value ?? 0)).toLocaleString()}
              <span className="text-[22px] ml-0.5" style={{ color: 'var(--text-secondary)' }}>.{String(Math.round(Math.abs((anchor.value ?? 0) % 1) * 100)).padStart(2, '0')}</span>
            </p>
            <p className="text-[12.5px] mt-2" style={{ color: 'var(--text-secondary)' }}>{anchor.subline}</p>
          </div>

          {/* Right: period selector + icon buttons + legend */}
          <div className="flex flex-col gap-2.5 items-end flex-shrink-0">
            <div className="flex items-center gap-2">
              {/* Period pills */}
              {periods && (
                <div className="inline-flex rounded-lg p-[2px]" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
                  {periods.map(p => (
                    <button
                      key={p}
                      onClick={() => setActivePeriod(p)}
                      className="px-3 py-[5px] text-[11px] rounded-md transition-colors"
                      style={{
                        background: activePeriod === p ? 'rgba(255,255,255,0.10)' : 'transparent',
                        color: activePeriod === p ? 'var(--text-primary)' : 'var(--text-tertiary)',
                        fontWeight: activePeriod === p ? 600 : 400,
                        letterSpacing: '0.02em',
                      }}
                    >{p}</button>
                  ))}
                </div>
              )}
              <button className="w-[30px] h-[30px] rounded-md flex items-center justify-center transition-colors" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', color: 'var(--text-secondary)' }} aria-label="Export">
                <Download size={13} strokeWidth={1.75} />
              </button>
              <button className="w-[30px] h-[30px] rounded-md flex items-center justify-center transition-colors" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', color: 'var(--text-secondary)' }} aria-label="Options">
                <MoreHorizontal size={13} strokeWidth={1.75} />
              </button>
            </div>
            {/* Legend */}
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

        {/* Chart */}
        <ResponsiveContainer width="100%" height={200}>
          <AreaChart data={data} margin={{ top: 8, right: 4, left: -10, bottom: 0 }}>
            <defs>
              {/* Fill: color at top, fully transparent at bottom */}
              <linearGradient id={`flow-area-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%"   stopColor="#a78bfa" stopOpacity={0.40} />
                <stop offset="55%"  stopColor="#2dd4bf" stopOpacity={0.14} />
                <stop offset="100%" stopColor="#2dd4bf" stopOpacity={0.00} />
              </linearGradient>
              {/* Stroke: 45° color sweep, no glow */}
              <linearGradient id={`flow-stroke-${uid}`} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%"   stopColor="#a78bfa" />
                <stop offset="100%" stopColor="#2dd4bf" />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="4 4" stroke="rgba(255,255,255,0.05)" vertical={false} />
            <XAxis dataKey="label" tick={{ fill: 'rgba(255,255,255,0.30)', fontSize: 10 }} axisLine={false} tickLine={false} />
            <YAxis
              width={45}
              tick={{ fill: 'rgba(255,255,255,0.25)', fontSize: 9 }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v) => v >= 1000 ? `$${(v / 1000).toFixed(1)}k` : `$${v}`}
            />
            <Tooltip
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <div className="mf-tooltip">
                    <p className="mb-1" style={{ color: 'var(--text-secondary)' }}>{label}</p>
                    <p className="money" style={{ color: 'var(--text-bright)' }}>${payload[0].value.toLocaleString()}</p>
                  </div>
                ) : null
              }
            />
            <Area
              type="monotone"
              dataKey="value"
              stroke={`url(#flow-stroke-${uid})`}
              strokeWidth={1.75}
              fill={`url(#flow-area-${uid})`}
              isAnimationActive
            />
          </AreaChart>
        </ResponsiveContainer>

        {/* Callouts row */}
        {callouts && (
          <div className="grid grid-cols-4 gap-3 mt-3.5 pt-3.5" style={{ borderTop: '1px solid rgba(255,255,255,0.07)' }}>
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
                  <div className="text-[11px] mt-0.5" style={{ color: c.delta >= 0 ? 'var(--success-fg)' : 'var(--danger-fg)' }}>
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
