// src/components/moneyFlow/MasterPlanHero.jsx
import { Check, AlertTriangle, ChevronRight, ListChecks } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useStoreSelector } from '../../store/useStore.js'

const TEAL    = '#2dd4bf'
const MAGENTA = '#d946ef'

export default function MasterPlanHero({ plan, onOpenFullPlan, onToggleItem }) {
  const navigate = useNavigate()

  const items = plan?.items ?? []
  if (!items.length) {
    return (
      <div className="mf-card p-4 mb-5">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[10px] uppercase tracking-widest mb-1" style={{ color: 'var(--text-tertiary, rgba(255,255,255,0.36))' }}>Master plan</p>
            <p className="text-[13px] mt-1" style={{ color: 'var(--text-secondary, rgba(255,255,255,0.55))' }}>Build your plan to see weekly checkpoints here.</p>
          </div>
          <button onClick={() => navigate('/money-flow/plan')} className="btn btn-primary text-xs">Build plan</button>
        </div>
      </div>
    )
  }

  const { progress = {} } = plan
  const top3 = items
    .filter((i) => i.status !== 'done' && i.status !== 'replanned')
    .slice(0, 3)
  const completedRecent = items.filter((i) => i.status === 'done').slice(0, 1)

  return (
    <div className="mf-card p-5 mb-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <ListChecks size={16} style={{ color: TEAL }} />
          <span className="text-sm font-medium">Master Plan</span>
          {progress && (
            <span className="text-[11px] text-white/40">
              {progress.doneItems}/{progress.totalItems} done
            </span>
          )}
        </div>
        <button
          onClick={onOpenFullPlan}
          className="text-[11px] text-white/40 hover:text-[color:var(--mf-teal)] flex items-center gap-1 transition-colors"
        >
          Open full plan <ChevronRight size={11} />
        </button>
      </div>

      <ul className="space-y-2.5">
        {top3.map((item) => {
          const missed = item.missedAt && item.status !== 'done'
          return (
            <li key={item.id} className="flex items-start gap-3">
              <button
                onClick={() => onToggleItem?.(item.id)}
                className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center transition-colors shrink-0 ${
                  missed
                    ? 'border-fuchsia-400/60 bg-fuchsia-400/10'
                    : 'border-white/25 hover:border-teal-400/60'
                }`}
                aria-label={`Toggle ${item.label}`}
              >
                {missed && <AlertTriangle size={9} className="text-fuchsia-400" />}
              </button>
              <div className="flex-1 min-w-0">
                <p className="text-sm text-[color:var(--text-primary)]">{item.label}</p>
                {item.dollars > 0 && (
                  <p className="text-[11px] text-white/45 money mt-0.5">
                    ${item.dollars.toLocaleString()}
                  </p>
                )}
                {missed && (
                  <p className="text-[11px] text-fuchsia-300/80 mt-0.5">
                    Missed last week. Catch up this week.
                  </p>
                )}
              </div>
            </li>
          )
        })}

        {completedRecent.map((item) => (
          <li key={item.id} className="flex items-start gap-3 opacity-50">
            <span className="mt-0.5 w-4 h-4 rounded border border-teal-400/40 bg-teal-400/20 flex items-center justify-center shrink-0">
              <Check size={9} className="text-teal-300" />
            </span>
            <p className="text-sm line-through" style={{ color: 'rgba(255,255,255,0.20)' }}>{item.label}</p>
          </li>
        ))}
      </ul>

      {progress && (
        <div className="mt-4 pt-3 border-t border-white/[0.06] flex items-center gap-3">
          <div className="flex-1 h-[4px] rounded-sm overflow-hidden" style={{ background: 'rgba(255,255,255,0.06)' }}>
            <div
              className="h-full"
              style={{
                width: `${progress.onTrackPercent}%`,
                background: 'linear-gradient(90deg, #5eead4, #c4b5d8)',
                transition: 'width 0.6s ease',
              }}
            />
          </div>
          <span className="text-[11px] text-white/40">
            {progress.onTrackPercent}% on track
          </span>
        </div>
      )}

    </div>
  )
}
