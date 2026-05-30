// src/components/moneyFlow/SpendingTrendsCard.jsx
import { TrendingDown, TrendingUp } from 'lucide-react'

const BADGE = {
  bad:  { sym: '!', cls: 'bg-rose-400/15 text-rose-300 border-rose-400/30'   },
  warn: { sym: '~', cls: 'bg-amber-400/15 text-amber-300 border-amber-400/30' },
  good: { sym: '✓', cls: 'bg-teal-400/15 text-teal-300 border-teal-400/30'   },
}

export default function SpendingTrendsCard({ habits }) {
  if (!habits || habits.length === 0) {
    return (
      <div
        className="rounded-2xl p-4 mb-3"
        style={{
          background: 'rgba(255,255,255,0.025)',
          border: '1px solid rgba(255,255,255,0.07)',
        }}
      >
        <p className="text-[10px] uppercase tracking-widest text-white/35 mb-2">
          Spending trends and habits
        </p>
        <p className="text-xs text-white/45">
          Log spend or import a statement to see habit trends.
        </p>
      </div>
    )
  }

  return (
    <div
      className="rounded-2xl p-4 mb-3"
      style={{
        background: 'rgba(255,255,255,0.025)',
        border: '1px solid rgba(255,255,255,0.07)',
      }}
    >
      <p className="text-[10px] uppercase tracking-widest text-white/35 mb-3">
        Spending trends and habits
      </p>
      <ul className="space-y-2">
        {habits.map((h, i) => {
          const b = BADGE[h.tone] ?? BADGE.warn
          const Trend = h.trendUp ? TrendingUp : TrendingDown
          return (
            <li key={i} className="flex items-start gap-2.5 text-sm">
              <span className={`shrink-0 w-5 h-5 rounded-full border flex items-center justify-center text-[10px] font-bold ${b.cls}`}>
                {b.sym}
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-white/85">{h.title}</p>
                <p className="text-[11px] text-white/45">
                  <Trend size={10} className="inline mr-1" />
                  {h.detail}
                </p>
              </div>
              {h.amount != null && (
                <span className="money text-xs text-white/60 shrink-0">${h.amount}</span>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
