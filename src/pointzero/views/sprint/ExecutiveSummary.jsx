// src/pointzero/views/sprint/ExecutiveSummary.jsx — the Report tab's
// Executive summary, written for leadership (user, 2026-12-05: "should sound
// executive leadership-facing"). Bottom line first: the recommendation and
// the decision asked for, then the opportunity, the problem, what has to be
// true, and the 30-day plan with how success is measured. The analysis
// behind it (scores, pains, the solution, feasibility) follows as supporting
// detail. core/executiveSummary.js puts it together from the stages.
// Layout (user, 2026-12-06 mockup): two white panels, Executive summary and
// Supporting detail, each a grey tray of white cards, one card per part.

import { executiveSummary } from '../../core/executiveSummary.js'
import TrayPanel, { TrayCard } from '../../design/components/TrayPanel.jsx'
import { FileText, RotateCcw } from 'lucide-react'
import { EmptyState } from '../../design/components/Misc.jsx'
import { openAnalysis } from './reveal.js'
import Button from '../../design/components/Button.jsx'
import { Tag } from '../../design/components/Tag.jsx'

/** The shared container (user, 2026-12-06): a white panel over a grey tray of cards. */
const Panel = ({ title, children }) => <TrayPanel as="h3" title={title} aria-label={title}>{children}</TrayPanel>

/** One part as a white card on the tray. */
function Part({ label, children }) {
  return (
    <TrayCard className="gap-4">
      <h4 className="text-lead text-heading">{label}</h4>
      <div className="flex max-w-[110ch] flex-col gap-4 text-body text-ink">{children}</div>
    </TrayCard>
  )
}

function Line({ term, children }) {
  if (!children) return null
  return <p><span className="font-semibold text-heading">{term}: </span>{children}</p>
}

const SEVERITY_LABEL = { critical: 'Critical', significant: 'Significant', moderate: 'Moderate', minor: 'Minor' }

export default function ExecutiveSummary({ item, onRerun = null, rerunDisabled = false }) {
  const x = executiveSummary(item)
  const { problem, verdict, solution, feasibility, recommendation: rec } = x
  // What has to be true: the analysis's own risks, else the weakest scores, then the assumptions.
  const derived = [
    verdict?.weakest && `${verdict.weakest.name} is the weakest part of the case (${verdict.weakest.score}/10).`,
    feasibility && `${feasibility.worst.name} is the hardest part to deliver (${feasibility.worst.score}/10)${feasibility.worst.rationale ? `: ${feasibility.worst.rationale.replace(/\.$/, '')}` : ''}.`,
  ].filter(Boolean)
  const risks = x.risks.length ? x.risks : derived
  const truths = x.assumptions.slice(0, 3)
  // The report stage came back with nothing to show: say so and offer the re-run
  // (user, 2026-12-08: never an empty state without a resolution).
  const empty = !rec && !(x.title || x.summary || x.impact) && !(problem.what || problem.who || problem.rootCause)
    && !risks.length && !truths.length && !x.next.length

  return (
    <div className="flex flex-col gap-6">
      <Panel title="Executive summary">
      {empty && (
        <TrayCard className="items-start gap-3">
          <EmptyState icon={FileText} title="No summary to show"
            action={onRerun
              ? <Button pzId="analyse.report.rerun" variant="agent" size="sm" icon={RotateCcw} disabled={rerunDisabled} onClick={onRerun}>Run stage 6 again</Button>
              : <Button pzId="analyse.report.open" variant="secondary" size="sm" onClick={openAnalysis}>Open Analysis</Button>}>
            The report stage came back empty. Run it again to write the summary from the analysis you have.
          </EmptyState>
        </TrayCard>
      )}
      {rec && (
        <TrayCard className="gap-4">
          <div className="flex flex-col gap-1">
            <p className="text-caption font-semibold text-heading">Recommendation</p>
            <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-h3 text-heading">{rec.headline}</span>
              {verdict?.score != null && <Tag>Score {verdict.score} of 100</Tag>}
            </p>
          </div>
          <p className="max-w-[110ch] text-body text-ink">{rec.why}</p>
          <p className="max-w-[110ch] text-body text-ink"><span className="font-semibold text-heading">Decision needed: </span>{rec.ask}</p>
        </TrayCard>
      )}

      {(x.title || x.summary || x.impact) && (
        <Part label="The opportunity">
          {x.summary && <p>{x.title && <span className="font-semibold text-heading">{x.title}. </span>}{x.summary}</p>}
          <Line term="Why it matters">{x.impact}</Line>
        </Part>
      )}

      {(problem.what || problem.who || problem.rootCause) && (
        <Part label="The problem">
          {problem.what && <p>{problem.what}</p>}
          <Line term="Who it affects">{problem.who}</Line>
          <Line term="Root cause">{problem.rootCause}</Line>
        </Part>
      )}

      {(risks.length > 0 || truths.length > 0) && (
        <Part label="Risks and what has to be true">
          {risks.length > 0 && <ul className="flex list-disc flex-col gap-1 pl-5">{risks.map((r, i) => <li key={i}>{r}</li>)}</ul>}
          {truths.length > 0 && (
            <>
              <p className="text-ink-soft">The case rests on these assumptions; the 30-day plan tests them:</p>
              <ul className="flex list-disc flex-col gap-1 pl-5">{truths.map((a, i) => <li key={i}>{a}</li>)}</ul>
            </>
          )}
        </Part>
      )}

      {x.next.length > 0 && (
        <Part label="Next 30 days">
          <ol className="flex list-decimal flex-col gap-2 pl-5">
            {x.next.map((n, i) => (
              <li key={i}>
                <p>{n.action}</p>
                {n.success && <p className="text-ink-soft"><span className="font-semibold">Measure of success: </span>{n.success}</p>}
              </li>
            ))}
          </ol>
        </Part>
      )}
      </Panel>

      {(verdict?.pillars.length > 0 || x.pains.length > 0 || solution || feasibility) && (
        <Panel title="Supporting detail">

          {verdict?.pillars.length > 0 && (
            <Part label="How the case scores">
              {verdict.rationale && <p>{verdict.rationale}</p>}
              <ul aria-label="Scores by pillar" className="flex flex-wrap gap-2">
                {verdict.pillars.map((p) => (
                  <li key={p.name} className="rounded-xs bg-tray px-3 py-1 text-caption text-ink">{p.name} <span className="font-semibold text-heading">{p.score}/10</span></li>
                ))}
              </ul>
            </Part>
          )}

          {x.pains.length > 0 && (
            <Part label="What hurts most">
              <ul className="flex list-disc flex-col gap-1.5 pl-5">
                {x.pains.map((p) => (
                  <li key={p.title}>
                    <span className="font-semibold text-heading">{p.title}</span>
                    {SEVERITY_LABEL[p.severity] && <span className="text-ink-soft"> ({SEVERITY_LABEL[p.severity].toLowerCase()})</span>}
                    {p.description && <>: {p.description}</>}
                  </li>
                ))}
              </ul>
            </Part>
          )}

          {solution && (
            <Part label="Proposed solution">
              <p><span className="font-semibold text-heading">{solution.title}</span>{solution.pitch && <>: {solution.pitch}</>}</p>
              {solution.scope.length > 0 && <Line term="First version">{solution.scope.join('; ')}</Line>}
              <Line term="Success looks like">{solution.signal}</Line>
              {solution.others > 0 && <p className="text-ink-soft">{solution.others} other {solution.others === 1 ? 'option was' : 'options were'} considered; see Pain points & solutions.</p>}
            </Part>
          )}

          {feasibility && (
            <Part label="Feasibility">
              <Line term={`Strongest: ${feasibility.best.name} (${feasibility.best.score}/10)`}>{feasibility.best.rationale || ' '}</Line>
              <Line term={`Weakest: ${feasibility.worst.name} (${feasibility.worst.score}/10)`}>{feasibility.worst.rationale || ' '}</Line>
            </Part>
          )}
        </Panel>
      )}
    </div>
  )
}
