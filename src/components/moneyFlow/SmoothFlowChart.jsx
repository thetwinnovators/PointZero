// src/components/moneyFlow/SmoothFlowChart.jsx
import { useId } from 'react'
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, ResponsiveContainer, Tooltip } from 'recharts'

export default function SmoothFlowChart({ data, anchor }) {
  const uid = useId().replace(/:/g, '')
  return (
    <div
      className="canvas-card rounded-lg p-5 mb-3"
      style={{
        background: 'rgba(255,255,255,0.025)',
        border: '1px solid rgba(255,255,255,0.07)',
      }}
    >
      <div className="mb-3">
        <p className="text-[10px] uppercase tracking-widest text-white/35 mb-1">{anchor.label}</p>
        <p className={`text-3xl font-semibold money ${anchor.valuePositive ? 'text-teal-300' : 'text-rose-300'}`}>
          {anchor.value < 0 ? '-' : ''}${Math.round(Math.abs(anchor.value)).toLocaleString()}
        </p>
        <p className="text-xs text-white/45 mt-1">{anchor.subline}</p>
      </div>

      <ResponsiveContainer width="100%" height={180}>
        <AreaChart data={data} margin={{ top: 8, right: 4, left: -10, bottom: 0 }}>
          <defs>
            <linearGradient id={`flow-area-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%"   stopColor="#a78bfa" stopOpacity={0.55} />
              <stop offset="60%"  stopColor="#2dd4bf" stopOpacity={0.25} />
              <stop offset="100%" stopColor="#2dd4bf" stopOpacity={0.00} />
            </linearGradient>
            <linearGradient id={`flow-stroke-${uid}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%"   stopColor="#a78bfa" />
              <stop offset="100%" stopColor="#2dd4bf" />
            </linearGradient>
            <filter id={`flow-glow-${uid}`}>
              <feGaussianBlur stdDeviation="2" result="b" />
              <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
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
                <div className="rounded-lg px-3 py-2" style={{ background: 'rgba(10,12,22,0.95)', border: '1px solid rgba(255,255,255,0.12)', fontSize: 12 }}>
                  <p className="text-white/60 mb-1">{label}</p>
                  <p className="money text-white">${payload[0].value.toLocaleString()}</p>
                </div>
              ) : null
            }
          />
          <Area
            type="monotone"
            dataKey="value"
            stroke={`url(#flow-stroke-${uid})`}
            strokeWidth={2.5}
            fill={`url(#flow-area-${uid})`}
            filter={`url(#flow-glow-${uid})`}
            isAnimationActive
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
