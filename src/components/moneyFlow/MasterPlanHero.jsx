// src/components/moneyFlow/MasterPlanHero.jsx
import { useRef } from 'react'
import { Check, AlertTriangle, ChevronRight, ListChecks, Upload } from 'lucide-react'

const TEAL    = '#2dd4bf'
const MAGENTA = '#d946ef'

export default function MasterPlanHero({ plan, onOpenFullPlan, onToggleItem, onImport }) {
  const statementRef = useRef(null)
  const receiptRef   = useRef(null)

  const importBar = onImport ? (
    <div className="mt-3 pt-3 border-t border-white/[0.06] flex items-center gap-2">
      <input
        ref={statementRef}
        type="file"
        accept="image/*,application/pdf"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onImport(f, 'statement'); e.target.value = '' }}
      />
      <input
        ref={receiptRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onImport(f, 'receipt'); e.target.value = '' }}
      />
      <button
        onClick={() => statementRef.current?.click()}
        className="btn flex-1 py-1.5 text-[11px] flex items-center justify-center gap-1.5"
      >
        <Upload size={11} /> Bank Statement
      </button>
      <button
        onClick={() => receiptRef.current?.click()}
        className="btn flex-1 py-1.5 text-[11px] flex items-center justify-center gap-1.5"
      >
        <Upload size={11} /> Receipts
      </button>
    </div>
  ) : null

  if (!plan) {
    return (
      <div
        className="rounded-lg p-5 mb-5"
        style={{
          background: 'linear-gradient(135deg, rgba(45,212,191,0.10), rgba(167,139,250,0.08))',
          border: '1px solid rgba(45,212,191,0.20)',
        }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ListChecks size={16} style={{ color: TEAL }} />
            <span className="text-sm font-medium">Master Plan</span>
          </div>
          <button onClick={onOpenFullPlan} className="text-xs flex items-center gap-1" style={{ color: TEAL }}>
            Build your plan <ChevronRight size={12} />
          </button>
        </div>
        <p className="text-xs text-white/60 mt-2">
          Generate your personalised checklist. Takes about 2 minutes.
        </p>
        {importBar}
      </div>
    )
  }

  const { progress = {}, items = [] } = plan
  const top3 = items
    .filter((i) => i.status !== 'done' && i.status !== 'replanned')
    .slice(0, 3)
  const completedRecent = items.filter((i) => i.status === 'done').slice(0, 1)

  return (
    <div
      className="rounded-lg p-5 mb-5"
      style={{
        background: 'linear-gradient(135deg, rgba(45,212,191,0.08), rgba(167,139,250,0.06))',
        border: '1px solid rgba(255,255,255,0.08)',
      }}
    >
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
                <p className="text-sm text-white/90">{item.label}</p>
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
            <p className="text-sm text-white/60 line-through">{item.label}</p>
          </li>
        ))}
      </ul>

      {progress && (
        <div className="mt-4 pt-3 border-t border-white/[0.06] flex items-center gap-3">
          <div className="flex-1 h-1 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.06)' }}>
            <div
              className="h-full rounded-full"
              style={{
                width: `${progress.onTrackPercent}%`,
                background: progress.onTrackPercent >= 90 ? TEAL : MAGENTA,
                transition: 'width 0.6s ease',
              }}
            />
          </div>
          <span className="text-[11px] text-white/40">
            {progress.onTrackPercent}% on track
          </span>
        </div>
      )}

      {importBar}
    </div>
  )
}
