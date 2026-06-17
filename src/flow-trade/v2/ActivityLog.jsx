// src/flow-trade/v2/ActivityLog.jsx
// §6.7 — Activity log — chronological audit trail of every scan decision
import { useState } from 'react'
import { ScrollText } from 'lucide-react'
import { T, useT, EmptyState } from './ui.jsx'
import { useV2 } from './FlowTradeV2Context.jsx'

// Maps outcome string → color + icon dot
function OutcomeStyle(outcome, T) {
  if (outcome.startsWith('auto-placed'))   return { color: T.success,   dot: T.success }
  if (outcome.startsWith('queued'))        return { color: T.warning,   dot: T.warning }
  if (outcome.startsWith('vetoed'))        return { color: T.danger,    dot: T.danger  }
  if (outcome === 'no setup')             return { color: T.fgTertiary, dot: T.fgTertiary }
  if (outcome === 'no data')              return { color: T.fgTertiary, dot: T.fgTertiary }
  return                                         { color: T.fgTertiary, dot: T.fgTertiary }
}

function ActivityEntry({ entry }) {
  const T = useT()
  const style = OutcomeStyle(entry.outcome, T)
  return (
    <div
      className="flex items-start gap-3 px-5 py-3"
      style={{ borderBottom: `0.5px solid ${T.borderDefault}` }}
    >
      {/* Date */}
      <span style={{ fontSize: 11, fontFamily: 'monospace', color: T.fgTertiary, flexShrink: 0, width: 48, marginTop: 1 }}>{entry.date}</span>

      {/* Time */}
      <span style={{ fontSize: 11, fontFamily: 'monospace', color: T.fgTertiary, flexShrink: 0, width: 52, marginTop: 1 }}>{entry.at}</span>

      {/* Dot */}
      <span className="w-1.5 h-1.5 rounded-full flex-shrink-0 mt-1.5" style={{ background: style.dot }} />

      {/* Symbol */}
      <span style={{ fontSize: 12, fontWeight: 500, fontFamily: 'monospace', color: T.fgPrimary, flexShrink: 0, width: 36 }}>{entry.symbol}</span>

      {/* Mode badge */}
      <span
        className="rounded-full flex-shrink-0"
        style={{
          fontSize: 9, fontWeight: 500, padding: '2px 7px',
          color: T.fgTertiary,
          background: 'rgba(255,255,255,0.05)',
          border: `0.5px solid ${T.borderDefault}`,
        }}
      >
        {entry.mode}
      </span>

      {/* Outcome */}
      <span style={{ fontSize: 12, fontWeight: 500, color: style.color, flexShrink: 0 }}>{entry.outcome}</span>

      {/* Detail */}
      <span style={{ fontSize: 11, color: T.fgTertiary, flexShrink: 1, minWidth: 0 }}>{entry.detail}</span>
    </div>
  )
}

export function ActivityLog() {
  const T = useT()
  const { activity } = useV2()
  const [symbolFilter, setSymbolFilter] = useState('')

  const visible = symbolFilter.trim()
    ? activity.filter(e => e.symbol.toUpperCase().includes(symbolFilter.trim().toUpperCase()))
    : activity

  if (activity.length === 0) {
    return (
      <div className="flex flex-col p-5">
        <EmptyState icon={ScrollText} title="No scans yet" body="Every candle-close decision will appear here — what was found, what was skipped, and why." />
      </div>
    )
  }

  return (
    <div className="flex flex-col">
      {/* Header */}
      <div className="flex items-center gap-4 px-5 py-4 flex-shrink-0 flex-wrap" style={{ borderBottom: `0.5px solid ${T.borderDefault}` }}>
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 500, color: T.fgPrimary, marginBottom: 2 }}>Activity log</h2>
          <p style={{ fontSize: 12, color: T.fgTertiary }}>Chronological audit trail of every scan decision — plain English.</p>
        </div>
        {/* Symbol filter */}
        <input
          value={symbolFilter}
          onChange={e => setSymbolFilter(e.target.value)}
          placeholder="Filter by symbol…"
          className="rounded-lg px-3 py-1.5 outline-none ml-auto"
          style={{ fontSize: 12, color: T.fgPrimary, background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}`, width: 160 }}
          onFocus={e  => e.target.style.borderColor = T.borderStrong}
          onBlur={e   => e.target.style.borderColor = T.borderDefault}
        />
      </div>

      {/* Column header */}
      <div
        className="flex items-center gap-3 px-5 py-1.5 flex-shrink-0"
        style={{ background: T.bgTertiary, borderBottom: `0.5px solid ${T.borderDefault}` }}
      >
        {['Date', 'Time', '', 'Symbol', 'Mode', 'Outcome', 'Detail'].map(h => (
          <span
            key={h}
            style={{
              fontSize: 9, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em',
              width: h === 'Date' ? 48 : h === 'Time' ? 52 : h === '' ? 6 : h === 'Symbol' ? 36 : h === 'Mode' ? 68 : undefined,
              flexShrink: 0,
            }}
          >{h}</span>
        ))}
      </div>

      {/* Entries */}
      <div>
        {visible.length > 0
          ? visible.map(e => <ActivityEntry key={e.id} entry={e} />)
          : (
            <div className="px-5 py-8 text-center" style={{ fontSize: 13, color: T.fgTertiary }}>
              No entries match &ldquo;{symbolFilter}&rdquo;.
            </div>
          )
        }
      </div>
    </div>
  )
}
