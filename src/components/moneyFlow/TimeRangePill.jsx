// src/components/moneyFlow/TimeRangePill.jsx
import { ChevronLeft, ChevronRight } from 'lucide-react'

export const TIME_RANGES = [
  { value: '7d',  label: '7d',  days: 7   },
  { value: '30d', label: '30d', days: 30  },
  { value: '3mo', label: '3mo', days: 90  },
  { value: '6mo', label: '6mo', days: 180 },
  { value: 'ytd', label: 'YTD' },
  { value: '1y',  label: '1y',  days: 365 },
  { value: 'all', label: 'All' },
]

export function resolveRange(value) {
  const now = new Date()
  const end = now.toISOString().slice(0, 10)
  if (value === 'ytd') {
    const start = new Date(now.getFullYear(), 0, 1).toISOString().slice(0, 10)
    return { start, end }
  }
  if (value === 'all') return { start: null, end }
  const cfg = TIME_RANGES.find((r) => r.value === value)
  if (!cfg?.days) return { start: null, end }
  const startDate = new Date()
  startDate.setDate(now.getDate() - cfg.days)
  return { start: startDate.toISOString().slice(0, 10), end }
}

function fmtDateShort(d) {
  if (!d) return 'beginning'
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

export default function TimeRangePill({ value, onChange }) {
  const { start, end } = resolveRange(value)
  const currentIdx = TIME_RANGES.findIndex((r) => r.value === value)

  const step = (dir) => {
    const next = Math.max(0, Math.min(TIME_RANGES.length - 1, currentIdx + dir))
    onChange(TIME_RANGES[next].value)
  }

  return (
    <div className="flex items-center justify-between mb-3">
      <div className="flex items-center gap-1 bg-white/[0.03] rounded-full p-0.5 border border-white/[0.06]">
        {TIME_RANGES.map((r) => (
          <button
            key={r.value}
            onClick={() => onChange(r.value)}
            className={`px-2.5 py-1 text-[11px] rounded-full transition-colors ${
              value === r.value
                ? 'bg-white/10 text-white'
                : 'text-white/50 hover:text-white/80'
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1.5">
        <button onClick={() => step(-1)} className="btn p-1 text-white/50" aria-label="Previous range">
          <ChevronLeft size={12} />
        </button>
        <span className="text-[11px] text-white/45">
          {fmtDateShort(start)} to {fmtDateShort(end)}
        </span>
        <button onClick={() => step(1)} className="btn p-1 text-white/50" aria-label="Next range">
          <ChevronRight size={12} />
        </button>
      </div>
    </div>
  )
}
