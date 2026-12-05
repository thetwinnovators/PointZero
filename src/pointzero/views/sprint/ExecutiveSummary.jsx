// src/pointzero/views/sprint/ExecutiveSummary.jsx — the Report tab's
// Executive summary, elaborated (user, 2026-12-04: "elaborate"). One column,
// summary first, then the problem, the verdict, what hurts most, the lead
// solution, feasibility, the 30-day plan and the assumptions
// (core/executiveSummary.js puts it together from the stages).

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
  const { problem, verdict, solution, feasibility } = x
  return (
    <div className="flex max-w-[90ch] flex-col gap-6">
      {(x.title || x.summary) && (
        <Part label="Summary">
          {x.title && <p className="text-lead font-semibold text-heading">{x.title}</p>}
          {x.summary && <p>{x.summary}</p>}
        </Part>
      )}

      {(problem.what || problem.who || problem.rootCause) && (
        <Part label="The problem">
          {problem.what && <p>{problem.what}</p>}
          <Line term="Who has it">{problem.who}</Line>
          <Line term="Root cause">{problem.rootCause}</Line>
        </Part>
      )}

      {verdict && (
        <Part label="Verdict">
          <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            {verdict.verdict && <span className="font-semibold text-heading">{verdict.verdict}</span>}
            {verdict.score != null && <span className="text-ink-soft">Score {verdict.score} of 100</span>}
          </p>
          {verdict.rationale && <p>{verdict.rationale}</p>}
          {verdict.pillars.length > 0 && (
            <ul aria-label="Scores by pillar" className="flex flex-wrap gap-2">
              {verdict.pillars.map((p) => (
                <li key={p.name} className="rounded-pill border border-line bg-subtle px-3 py-0.5 text-caption text-ink">{p.name} <span className="font-semibold text-heading">{p.score}/10</span></li>
              ))}
            </ul>
          )}
          {!verdict.rationale && verdict.strongest && verdict.weakest && verdict.strongest.score !== verdict.weakest.score && (
            <p>Strongest on {verdict.strongest.name.toLowerCase()} ({verdict.strongest.score}/10); weakest on {verdict.weakest.name.toLowerCase()} ({verdict.weakest.score}/10), which is where the risk sits.</p>
          )}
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
        <Part label="Lead solution">
          <p><span className="font-semibold text-heading">{solution.title}</span>{solution.pitch && <>: {solution.pitch}</>}</p>
          {solution.scope.length > 0 && <Line term="First version">{solution.scope.join('; ')}</Line>}
          <Line term="Success looks like">{solution.signal}</Line>
          {solution.others > 0 && <p className="text-ink-soft">{solution.others} other {solution.others === 1 ? 'solution is' : 'solutions are'} in Ideation.</p>}
        </Part>
      )}

      {feasibility && (
        <Part label="Feasibility">
          <Line term={`Strongest: ${feasibility.best.name} (${feasibility.best.score}/10)`}>{feasibility.best.rationale || ' '}</Line>
          <Line term={`Weakest: ${feasibility.worst.name} (${feasibility.worst.score}/10)`}>{feasibility.worst.rationale || ' '}</Line>
        </Part>
      )}

      {x.next.length > 0 && (
        <Part label="Next 30 days">
          <ol className="flex list-decimal flex-col gap-2 pl-5">
            {x.next.map((n, i) => (
              <li key={i}>
                <p>{n.action}</p>
                {n.success && <p className="text-ink-soft"><span className="font-semibold">Success: </span>{n.success}</p>}
              </li>
            ))}
          </ol>
        </Part>
      )}

      {x.assumptions.length > 0 && (
        <Part label="Assumptions PointZero made">
          <p className="text-ink-soft">Each has to hold for this to work; test them before you build.</p>
          <ul className="flex list-disc flex-col gap-1 pl-5">{x.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul>
        </Part>
      )}
    </div>
  )
}
