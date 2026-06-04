// src/components/moneyFlow/SmoothFlowChart.jsx
// v3 — No glow filter. Fill fades to transparent. Thin gradient stroke.
import { useId } from 'react'
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, ResponsiveContainer, Tooltip } from 'recharts'

export default function SmoothFlowChart({ data, anchor }) {
  const uid = useId().replace(/:/g, '')
  return (
    <div className="mf-card mf-card--gradient-border p-5 mb-3">
      <div className="mb-3">
        <p className="text-[10px] uppercase tracking-widest mb-1" style={{ color: 'var(--text-tertiary, rgba(255,255,255,0.36))' }}>
          {anchor.label}
        </p>
        <p className={`text-3xl font-semibold money ${anchor.valuePositive ? 'text-teal-300' : 'text-rose-300'}`}>
          {anchor.value < 0 ? '-' : ''}${Math.round(Math.abs(anchor.value)).toLocaleString()}
        </p>
        <p className="text-xs mt-1" style={{ color: 'var(--text-secondary, rgba(255,255,255,0.55))' }}>{anchor.subline}</p>
      </div>

      <ResponsiveContainer width="100%" height={180}>
        <AreaChart data={data} margin={{ top: 8, right: 4, left: -10, bottom: 0 }}>
          <defs>
            <linearGradient id={`flow-area-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%"   stopColor="#a78bfa" stopOpacity={0.40} />
              <stop offset="55%"  stopColor="#2dd4bf" stopOpacity={0.14} />
              <stop offset="100%" stopColor="#2dd4bf" stopOpacity={0.00} />
            </linearGradient>
            <linearGradient id={`flow-stroke-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%"   stopColor="#a78bfa" />
              <stop offset="100%" stopColor="#2dd4bf" />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="4 4" stroke="rgba(255,255,255,0.05)" vertical={false} />
          <XAxis dataKey="label" tick={{ fill: 'rgba(255,255,255,0.30)', fontSize: 10 }} axisLine={false} tickLine={false} />
          <YAxis
            width={45}
            tick={{ fill: 'rgba(255,255,255,0.25)', fontSize: 10 }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v) => v >= 1000 ? `$${(v / 1000).toFixed(1)}k` : `$${v}`}
          />
          <Tooltip
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <div className="mf-tooltip">
                  <p className="mb-1" style={{ color: 'var(--text-secondary, rgba(255,255,255,0.55))' }}>{label}</p>
                  <p className="money" style={{ color: 'var(--text-bright, rgba(255,255,255,0.94))' }}>${payload[0].value.toLocaleString()}</p>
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
    </div>
  )
}
