// src/pointzero/views/sprint/ExecutiveSummary.jsx — the Report tab's
// Executive summary, written for leadership (user, 2026-12-05: "should sound
// executive leadership-facing"). Bottom line first: the recommendation and
// the decision asked for, then the opportunity, the problem, what has to be
// true, and the 30-day plan with how success is measured. The analysis
// behind it (scores, pains, the solution, feasibility) follows as supporting
// detail. core/executiveSummary.js puts it together from the stages.

import { executiveSummary } from '../../core/executiveSummary.js'

function Part({ label, children }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-body font-semibold text-heading">{label}</h3>
      <div className="flex flex-col gap-2 text-body text-ink">{children}</div>
    </div>
  )
}

function Line({ term, children }) {
  if (!children) return null
  return <p><span className="font-semibold text-heading">{term}: </span>{children}</p>
}

const SEVERITY_LABEL = { critical: 'Critical', significant: 'Significant', moderate: 'Moderate', minor: 'Minor' }

export default function ExecutiveSummary({ item }) {
  const x = executiveSummary(item)
  const { problem, verdict, solution, feasibility, recommendation: rec } = x
  // What has to be true: the analysis's own risks, else the weakest scores, then the assumptions.
  const derived = [
    verdict?.weakest && `${verdict.weakest.name} is the weakest part of the case (${verdict.weakest.score}/10).`,
    feasibility && `${feasibility.worst.name} is the hardest part to deliver (${feasibility.worst.score}/10)${feasibility.worst.rationale ? `: ${feasibility.worst.rationale.replace(/\.$/, '')}` : ''}.`,
  ].filter(Boolean)
  const risks = x.risks.length ? x.risks : derived
  const truths = x.assumptions.slice(0, 3)

  return (
    <div className="flex max-w-[90ch] flex-col gap-6">
      {rec && (
        <div className="flex flex-col gap-2 rounded-md border border-line bg-subtle p-4">
          <p className="text-caption text-ink-soft">Recommendation</p>
          <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-h3 text-heading">{rec.headline}</span>
            {verdict?.score != null && <span className="rounded-pill border border-line bg-page px-2 text-caption text-ink">Score {verdict.score} of 100</span>}
          </p>
          <p className="text-body text-ink">{rec.why}</p>
          <p className="text-body text-ink"><span className="font-semibold text-heading">Decision needed: </span>{rec.ask}</p>
        </div>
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

      {(verdict?.pillars.length > 0 || x.pains.length > 0 || solution || feasibility) && (
        <div className="flex flex-col gap-6 border-t border-line pt-6">
          <h3 className="text-caption text-ink-soft">Supporting detail</h3>

          {verdict?.pillars.length > 0 && (
            <Part label="How the case scores">
              {verdict.rationale && <p>{verdict.rationale}</p>}
              <ul aria-label="Scores by pillar" className="flex flex-wrap gap-2">
                {verdict.pillars.map((p) => (
                  <li key={p.name} className="rounded-pill border border-line bg-subtle px-3 py-0.5 text-caption text-ink">{p.name} <span className="font-semibold text-heading">{p.score}/10</span></li>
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
              {solution.others > 0 && <p className="text-ink-soft">{solution.others} other {solution.others === 1 ? 'option was' : 'options were'} considered; see Ideation.</p>}
            </Part>
          )}

          {feasibility && (
            <Part label="Feasibility">
              <Line term={`Strongest: ${feasibility.best.name} (${feasibility.best.score}/10)`}>{feasibility.best.rationale || ' '}</Line>
              <Line term={`Weakest: ${feasibility.worst.name} (${feasibility.worst.score}/10)`}>{feasibility.worst.rationale || ' '}</Line>
            </Part>
          )}
        </div>
      )}
    </div>
  )
}
