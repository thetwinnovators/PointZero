// src/components/moneyFlow/ActivityFeed.jsx
import { MERCHANT_LOGOS } from '../../lib/moneyFlow/merchantLogos.js'
import InfoTip from './InfoTip.jsx'

function initials(name) {
  return (name ?? '?').trim().slice(0, 1).toUpperCase()
}
function color(name) {
  const palette = ['#2dd4bf', '#a78bfa', '#c4b5d8', '#f87171', '#d946ef', '#60a5fa']
  let h = 0
  for (let i = 0; i < (name ?? '').length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0
  return palette[h % palette.length]
}

export default function ActivityFeed({ entries }) {
  if (!entries || entries.length === 0) {
    return (
      <div
        className="rounded-lg p-4"
        style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)' }}
      >
        <p className="text-[10px] uppercase tracking-widest text-white/35 mb-2">Recent activity</p>
        <p className="text-xs text-white/45">No activity yet. Quick log or import a statement.</p>
      </div>
    )
  }
  return (
    <div
      className="rounded-lg p-4"
      style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)' }}
    >
      <p className="text-[10px] uppercase tracking-widest text-white/35 mb-3 flex items-center gap-1.5">
        Recent activity
        <InfoTip label="Your last 5 logged transactions. Tap + Quick log to add one, or import a bank statement." />
      </p>
      <ul className="space-y-2.5">
        {entries.map((e) => {
          const logo = MERCHANT_LOGOS[e.merchant?.toLowerCase()]
          return (
            <li key={e.id} className="flex items-center gap-2.5">
              {logo ? (
                <img src={logo} alt="" className="w-7 h-7 rounded-full bg-white/5 shrink-0" />
              ) : (
                <span
                  className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-semibold shrink-0"
                  style={{ background: `${color(e.merchant)}33`, color: color(e.merchant) }}
                >
                  {initials(e.merchant)}
                </span>
              )}
              <div className="flex-1 min-w-0">
                <p className="text-sm text-[color:var(--text-primary)] truncate">{e.merchant ?? 'Unknown'}</p>
                <p className="text-[10px] text-white/40">{e.date}</p>
              </div>
              <span className={`money text-sm shrink-0 ${e.amount < 0 ? 'text-rose-300' : 'text-teal-300'}`}>
                {e.amount < 0 ? '-' : '+'}${Math.abs(e.amount).toLocaleString()}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
