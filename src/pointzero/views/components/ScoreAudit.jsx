// src/pointzero/views/components/ScoreAudit.jsx
import { AlertTriangle } from 'lucide-react'

// ── Row helper ────────────────────────────────────────────────────────────────

function AuditRow({ label, name, badge, reason }) {
  return (
    <div className="flex items-start gap-3">
      {/* label column */}
      <div
        className="text-[10px] font-semibold uppercase tracking-wider pt-0.5 shrink-0"
        style={{ color: 'rgba(255,255,255,0.35)', minWidth: 72 }}
      >
        {label}
      </div>

      {/* content column */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm text-white/80 font-medium leading-snug">
            {name}
          </span>
          {badge != null && (
            <span
              className="text-[11px] font-bold rounded px-1.5 py-0.5 shrink-0"
              style={{
                background: 'rgba(251,191,36,0.12)',
                border: '1px solid rgba(251,191,36,0.25)',
                color: 'rgba(251,191,36,0.9)',
              }}
            >
              {badge} / 10
            </span>
          )}
        </div>
        {reason && (
          <div className="text-[11px] text-white/50 mt-0.5 leading-relaxed">
            {reason}
          </div>
        )}
      </div>
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export default function ScoreAudit({ scoreAudit }) {
  if (!scoreAudit) return null

  const { topScore, lowestScore, mostUncertain } = scoreAudit

  return (
    <div
      className="rounded-xl p-5"
      style={{
        background: 'rgba(251,191,36,0.05)',
        border: '1px solid rgba(251,191,36,0.25)',
        boxShadow: 'inset 0 1px 0 rgba(251,191,36,0.1)',
      }}
    >
      {/* Header */}
      <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-400/70 mb-3 flex items-center gap-2">
        <AlertTriangle size={13} />
        Score Audit — Reality Check
      </div>

      {/* Rows */}
      <div className="space-y-3">
        {topScore && (
          <AuditRow
            label="Top score"
            name={topScore.name}
            badge={topScore.value}
            reason={topScore.reason}
          />
        )}

        {lowestScore && (
          <AuditRow
            label="Lowest score"
            name={lowestScore.name}
            badge={lowestScore.value}
            reason={lowestScore.reason}
          />
        )}

        {mostUncertain && (
          <AuditRow
            label="Most uncertain"
            name={mostUncertain.name}
            badge={null}
            reason={
              mostUncertain.whatWouldResolveIt
                ? `To resolve: ${mostUncertain.whatWouldResolveIt}`
                : undefined
            }
          />
        )}
      </div>
    </div>
  )
}
