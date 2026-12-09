// src/pointzero/views/client/ClientRunBar.jsx — where the one-process run
// (useClientRun.js) shows itself: under the project header, on every phase,
// while Agent .0 drafts the outputs and when it is done.

import { Square, X, ClipboardList, ArrowRight, RotateCcw } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { PointIcon } from '../../design/components/Logo.jsx'

/**
 * Where each step waiting on you is done: the phase it lives in, and the draft
 * to start there (user, 2026-12-08: every "needs you" has its button).
 */
// Phases and sub-tabs follow the discovery and ideation process (user, 2026-12-08; core/navigation.js).
const NEED = {
  heuristics: { phase: 'research', part: 'review', draft: 'start-heuristics', label: 'Describe the interface' },
  canvas: { phase: 'business', draft: 'draft-business' }, operations: { phase: 'business', draft: 'draft-business' }, stakeholders: { phase: 'business', draft: 'draft-business' },
  intents: { phase: 'research', part: 'intents', draft: 'draft-intents' }, valueProp: { phase: 'ideate', part: 'value', draft: 'draft-value' }, personas: { phase: 'research', part: 'personas', draft: 'draft-personas' },
  hypotheses: { phase: 'validate', part: 'register', draft: 'draft' }, journeys: { phase: 'define', part: 'pains', draft: 'draft-journey' }, questions: { phase: 'validate', part: 'plan', draft: 'draft-questions' },
}

export default function ClientRunBar({ run, onReview, goTo }) {
  const st = run.state
  if (!st) return null
  const needs = st.needs ?? []
  return (
    <div data-pz-id="client.run" role="status" aria-live="polite" className="px-10 pt-6">
      <div className="flex flex-col gap-3 rounded-md border border-copilot bg-copilot-tint px-5 py-4 shadow-card">
        <div className="flex flex-wrap items-center gap-3">
          <PointIcon size={18} className={`shrink-0 text-primary ${st.running ? 'motion-safe:animate-pulse' : ''}`} />
          {st.running ? (
            <p className="text-body text-ink">
              <span className="font-semibold text-heading">Agent .0 is drafting your outputs: {st.step}</span>
              {' '}({st.done + 1} of {st.total}). Each draft lands in Review; you can keep working meanwhile.
            </p>
          ) : (
            <p className="text-body text-ink">
              <span className="font-semibold text-heading">{st.stopped ? 'Drafting stopped.' : st.total ? 'Your outputs are drafted.' : 'Nothing left to draft.'}</span>
              {st.total ? ` ${st.added} ${st.added === 1 ? 'draft' : 'drafts'} from ${st.done} of ${st.total} steps, waiting for your review.` : ''}
            </p>
          )}
          <span className="ml-auto flex flex-wrap items-center gap-2">
            {st.running ? (
              <Button pzId="client.run.stop" variant="secondary" size="sm" icon={Square} onClick={run.stop}>Stop</Button>
            ) : (
              <>
                {st.added > 0 && <Button pzId="client.run.review" variant="primary" size="sm" icon={ClipboardList} onClick={onReview}>Review the drafts</Button>}
                <Button pzId="client.run.dismiss" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={run.dismiss} />
              </>
            )}
          </span>
        </div>
        {st.running && (
          <div className="h-1.5 w-full overflow-hidden rounded-pill bg-page" aria-hidden="true">
            <div className="h-full bg-primary motion-safe:transition-[width] motion-safe:duration-500" style={{ width: `${Math.round((100 * st.done) / Math.max(1, st.total))}%` }} />
          </div>
        )}
        {needs.length > 0 && (
          <ul className="flex flex-col gap-1">
            {needs.map((n) => (
              <li key={n.section} className="flex flex-wrap items-center gap-2 text-body text-ink">
                <span><span className="font-semibold text-heading">{n.label} needs you:</span> {n.need}</span>
                {NEED[n.section] && (
                  <Button pzId="client.run.need" data-pz-entity-id={n.section} variant="tertiary" size="sm" iconRight={ArrowRight}
                    onClick={() => goTo(NEED[n.section].phase, NEED[n.section].draft, NEED[n.section].part)}>{NEED[n.section].label ?? `Go to ${n.label}`}</Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {!st.running && st.problems?.length > 0 && (
          <ul className="flex list-disc flex-col gap-1 pl-5 text-caption font-normal text-ink-soft">
            {st.problems.slice(0, 4).map((p, i) => (
              <li key={i}>
                <span className="flex flex-wrap items-center gap-x-3">
                  {p.text ?? p}
                  {/* One Retry per step, on its first problem (journeys can fail once per persona). */}
                  {run.retry && p.retry && st.problems.findIndex((x) => x.retry?.join() === p.retry.join()) === i && (
                    <Button pzId="client.run.retry" data-pz-entity-id={p.retry.join()} variant="tertiary" size="sm" icon={RotateCcw} onClick={() => run.retry(p.retry)}>Retry this step</Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
