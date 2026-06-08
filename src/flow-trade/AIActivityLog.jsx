// src/flow-trade/AIActivityLog.jsx
import { useTAStore } from './ai/taStore.js'

const OUTCOME_STYLE = {
  placed:     'text-emerald-400 bg-emerald-500/10',
  vetoed:     'text-rose-400 bg-rose-500/10',
  queued:     'text-amber-400 bg-amber-500/10',
  analyst:    'text-indigo-400 bg-indigo-500/10',
  no_idea:    'text-white/30 bg-white/[0.04]',
  error:      'text-rose-300 bg-rose-500/10',
  mkt_closed: 'text-white/20 bg-white/[0.03]',
}

function fmtTime(iso) {
  try { return new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) }
  catch { return iso }
}

export function AIActivityLog() {
  const { log } = useTAStore()

  if (!log.length) {
    return (
      <div className="text-[11px] text-white/25 text-center py-4">
        No activity yet — start the agent to see scan results here.
      </div>
    )
  }

  return (
    <div className="space-y-1 flex-1 min-h-0 overflow-y-auto pr-1">
      {log.map((entry, i) => {
        const style = OUTCOME_STYLE[entry.outcome] ?? 'text-white/40 bg-white/[0.03]'
        // Detect hard-rejection codes in reason (for no_idea entries)
        const REJECTION_CODES = [
          'NO_DATA','NO_IDEA','INDECISIVE','DIRECTION_CONFLICT',
          'LEVELS_INVALID','RR_TOO_LOW','SIZE_ZERO','INDUCEMENT',
          'ALREADY_IN_POSITION','DUPLICATE_SYMBOL','SCHEMA_ERROR',
        ]
        const isRejectionCode = entry.outcome === 'no_idea' && entry.reason &&
          REJECTION_CODES.some(c => entry.reason.includes(c))
        return (
          <div key={i} className="flex items-center gap-2 text-[10px] font-mono">
            <span className="text-white/25 flex-shrink-0 w-20">{fmtTime(entry.ts)}</span>
            <span className="text-white/70 font-semibold flex-shrink-0 w-12">{entry.symbol}</span>
            {entry.score > 0 && (
              <span className="text-white/40 flex-shrink-0">{entry.score}/5</span>
            )}
            {entry.protocol && !['NONE','none',null].includes(entry.protocol) && (
              <span className="text-white/30 flex-shrink-0">Protocol {entry.protocol}</span>
            )}
            <span className={`px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase flex-shrink-0 ${style}`}>
              {entry.outcome}
            </span>
            {entry.reason && entry.reason !== '—' && (
              <span className={`truncate ${isRejectionCode ? 'text-amber-400/70' : 'text-white/30'}`}>
                {entry.reason}
              </span>
            )}
            {entry.qty && (
              <span className="text-white/25 ml-auto flex-shrink-0">{entry.qty}sh {entry.exposure}</span>
            )}
          </div>
        )
      })}
    </div>
  )
}
