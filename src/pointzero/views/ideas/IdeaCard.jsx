// src/pointzero/views/ideas/IdeaCard.jsx — one sprint as a card.
//
// Score always sits beside its coverage (FR-8): pillar coverage ("5/5
// pillars", flagged when incomplete) and evidence coverage. The title is the
// link; the card itself is not clickable, so its buttons are never nested
// inside another control.

import { GraduationCap } from 'lucide-react'
import { isPractice } from '../../core/practice.js'
import { Link } from 'react-router-dom'
import { Trash2, RotateCcw, Loader2, AlertTriangle } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Card, Meter, Term } from '../../design/components/Misc.jsx'
import { StatusChip, VerdictBadge, Chip } from '../../design/components/Badge.jsx'
import { provisional } from '../../core/assumptions.js'
import { timeAgo } from '../../core/shared.js'

export function ScoreBlock({ row, compact = false }) {
  if (row.score == null) {
    return <span className="text-caption font-normal text-ink">Not scored yet</span>
  }
  const pc = row.coverage?.pillars
  const ev = row.coverage?.evidence
  const incomplete = pc && pc.scored < pc.total
  return (
    <div className={`flex ${compact ? 'items-center gap-4' : 'flex-col gap-2'}`}>
      <div className="flex items-baseline gap-1" data-numeric>
        <span className={compact ? 'text-h3 text-ink' : 'text-h1 text-ink'}>{row.score}</span>
        <span className="text-caption font-normal text-ink">/ 100</span>
      </div>
      {pc && (
        <div className="flex flex-col gap-1">
          <Term concept="concept.pillar-coverage">
            <span className="inline-flex items-center gap-1 text-caption font-normal text-ink tabular-nums">
              {incomplete && <AlertTriangle size={12} strokeWidth={1.5} className="text-drop-accent" aria-hidden="true" />}
              {pc.scored}/{pc.total} pillars{incomplete ? ', not comparable' : ''}
            </span>
          </Term>
          {ev && (
            <Term concept="concept.evidence-coverage">
              <Meter value={ev.fraction} label="Evidence coverage" valueText={`${ev.backed} of ${ev.total} backed`} />
            </Term>
          )}
        </div>
      )}
    </div>
  )
}

export default function IdeaCard({ row, onDelete, onRetry, retryBusy }) {
  const { item } = row
  return (
    <Card as="article" className="flex flex-col gap-3 p-4 hover:border-primary-soft" data-pz-entity="sprint" data-pz-entity-id={row.id}>
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusChip status={row.status} />
        {row.verdict && <VerdictBadge verdict={row.verdict.verdict} title={row.verdict.rationale} provisional={provisional(item)?.reason} />}
        {isPractice(item) && <Chip icon={GraduationCap}>Practice</Chip>}
        {row.disposition && <Chip>Decision: {row.disposition.charAt(0).toUpperCase() + row.disposition.slice(1)}</Chip>}
        <span className="ml-auto text-caption font-normal text-ink">{row.updatedAt ? timeAgo(row.updatedAt) : ''}</span>
      </div>

      <h3 className="min-h-[52px] text-h3">
        <Link to={`/sprints/${row.id}`} data-pz-id="ideas.card.open" data-pz-entity-id={row.id} className="line-clamp-2 text-ink hover:text-primary hover:underline underline-offset-2">
          {row.title}
        </Link>
      </h3>

      <ScoreBlock row={row} />

      {row.summary && <p className="line-clamp-3 text-body text-ink">{row.summary}</p>}

      {row.status === 'running' && item.runLogs?.length > 0 && (
        <p className="flex items-center gap-1.5 text-caption font-normal text-ink" aria-live="polite">
          <Loader2 size={12} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />
          {item.runLogs[item.runLogs.length - 1]}
        </p>
      )}
      {row.status === 'failed' && item.error && (
        <p className="flex items-start gap-1.5 text-caption font-normal text-ink">
          <AlertTriangle size={12} strokeWidth={1.5} className="mt-0.5 flex-shrink-0 text-drop-accent" aria-hidden="true" />
          <span className="line-clamp-2">{item.error}</span>
        </p>
      )}

      <div className="mt-auto flex items-center justify-end gap-1 border-t border-line pt-3">
        {row.status === 'failed' && (
          <Button pzId="ideas.card.retry" data-pz-entity-id={row.id} variant="tertiary" size="sm" icon={RotateCcw} onClick={() => onRetry(item)} disabled={retryBusy}>
            Retry
          </Button>
        )}
        <Button pzId="ideas.card.delete" data-pz-entity-id={row.id} variant="tertiary" size="icon" icon={Trash2} onClick={() => onDelete(row)} aria-label={`Delete ${row.title}`} title="Delete" />
      </div>
    </Card>
  )
}
