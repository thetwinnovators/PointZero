// src/pointzero/views/components/ScoreAudit.jsx
import { AlertTriangle } from 'lucide-react'

// ── Row helper ────────────────────────────────────────────────────────────────

function AuditRow({ label, name, badge, reason }) {
  return (
    <div className="flex flex-col gap-1 pg-sm:flex-row pg-sm:items-start pg-sm:gap-3">
      <div className="shrink-0 pt-0.5 text-caption font-semibold text-ink pg-sm:w-28">{label}</div>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 text-body font-medium text-ink wrap-anywhere">{name}</span>
          {badge != null && (
            <span className="shrink-0 rounded-xs border border-park-accent bg-page px-1.5 py-0.5 text-caption font-semibold tabular-nums text-ink">
              {badge} / 10
            </span>
          )}
        </div>
        {reason && <div className="mt-0.5 text-caption font-normal text-ink-soft">{reason}</div>}
      </div>
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export default function ScoreAudit({ scoreAudit }) {
  if (!scoreAudit) return null

  const { topScore, lowestScore, mostUncertain } = scoreAudit

  return (
    <section
      data-pz-id="decide.scorecard.audit"
      className="rounded-md border border-park-accent bg-park-tint p-5"
    >
      <h3 className="mb-3 flex items-center gap-2 text-body font-semibold text-ink">
        <AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />
        Score audit: reality check
      </h3>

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
    </section>
  )
}
