// src/pointzero/core/scoutToPrd.js
//
// Scouted idea → scored → gated → PRD.
//
// The four pieces existed separately: the scout proposes ideas from the owner's
// own research, the runner scores one out of 100, the gate refuses a PRD below
// 80, and the PRD renders to PDF. Nothing joined them, so getting from "here
// are three ideas" to "here is a document I can build from" was four manual
// steps with a judgement call in the middle that the gate was supposed to make.
//
// ── The rejections are the output, as much as the PRD is ─────────────────────
//
// A pipeline that returns only what cleared 80 would misrepresent itself
// completely. If nine ideas in ten score below the bar, that is the single most
// useful thing it can tell you — it is the difference between "the scout is
// working and ideas are hard" and "the scout is producing noise". So every
// candidate comes back with its score and its reason, and the summary counts
// all four outcomes rather than the happy one.
//
// ── A failed run is not a score of zero ──────────────────────────────────────
//
// Six local-model calls per idea; any of them can time out. An idea whose run
// threw has NO score, which is a different fact from scoring badly, and the two
// must not end up adjacent in a list as 0 and 12. `notScored` is its own
// outcome.
//
// ── One at a time ────────────────────────────────────────────────────────────
//
// Sequential on purpose. Each score is six calls to a local model; three in
// parallel would thrash a machine that is also running the app, and the abort
// signal could not stop work already in flight.

import { buildPrdMarkdown, PRD_MIN_SCORE } from './prd.js'

/** What happened to one candidate. */
export const OUTCOME = {
  PRD: 'prd',               // cleared the bar, document produced
  BELOW: 'below_threshold', // scored, not high enough
  NO_SOLUTION: 'no_solution', // scored well, nothing designed to specify
  NOT_SCORED: 'not_scored', // the run failed; no score exists
}

/**
 * Run the chain over a set of scouted ideas.
 *
 * Every dependency is injected so this can be tested without a model: the
 * pipeline's job is the sequencing and the honesty of the report, and neither
 * needs an LLM to verify.
 *
 * @param candidates  venture items, typically `status: 'proposed'` from the scout
 * @param deps.score  (item, onProgress, signal) => scored item, with compositeScore
 * @param deps.onStep progress, one call per candidate per phase
 */
export async function runScoutToPrd(candidates, deps, { signal } = {}) {
  const { score, onStep } = deps
  const results = []

  for (const [i, candidate] of (candidates ?? []).entries()) {
    if (signal?.aborted) break

    const label = candidate?.title ?? `candidate ${i + 1}`
    onStep?.({ phase: 'scoring', index: i, total: candidates.length, title: label })

    let scored
    try {
      scored = await score(candidate, undefined, signal)
    } catch (e) {
      if (signal?.aborted) break
      // No score, rather than a bad one. An idea whose run timed out has not
      // been judged, and filing it beside a genuine low scorer would invent a
      // verdict the system never reached.
      results.push({
        id: candidate?.id, title: label,
        outcome: OUTCOME.NOT_SCORED, score: null,
        reason: `The evaluation did not finish: ${String(e?.message ?? e).slice(0, 140)}. `
          + 'This idea has not been judged — it did not score badly.',
      })
      continue
    }

    onStep?.({ phase: 'gating', index: i, total: candidates.length, title: label })

    const prd = buildPrdMarkdown(scored)
    if (prd.ok) {
      results.push({
        id: scored?.id ?? candidate?.id, title: prd.name,
        outcome: OUTCOME.PRD, score: prd.score,
        markdown: prd.markdown, item: scored,
      })
    } else {
      results.push({
        id: scored?.id ?? candidate?.id, title: label,
        outcome: prd.code === 'no_solution' ? OUTCOME.NO_SOLUTION : OUTCOME.BELOW,
        score: prd.score ?? null,
        reason: prd.reason,
        item: scored,
      })
    }
  }

  return { results, summary: summarise(results, candidates?.length ?? 0, Boolean(signal?.aborted)) }
}

/**
 * What the run actually showed.
 *
 * Counts every outcome, not just the wins, and says so in a sentence — because
 * "1 of 6 cleared 80" is the finding, and a UI showing one PRD with no
 * denominator would read as "the pipeline found you an idea" when the truer
 * statement is "it looked at six and five were not good enough".
 */
export function summarise(results, requested, stopped = false) {
  const count = (o) => results.filter((r) => r.outcome === o).length
  const passed = count(OUTCOME.PRD)
  const below = count(OUTCOME.BELOW)
  const noSolution = count(OUTCOME.NO_SOLUTION)
  const notScored = count(OUTCOME.NOT_SCORED)
  const judged = passed + below + noSolution

  const parts = [`${passed} of ${judged || 0} scored idea(s) cleared ${PRD_MIN_SCORE}.`]
  if (below) parts.push(`${below} scored below it.`)
  if (noSolution) parts.push(`${noSolution} scored well but had no solution designed to specify.`)
  // Kept out of the denominator deliberately: an unfinished run is not evidence
  // about the idea, and counting it as a miss would make the scout look worse
  // than it is.
  if (notScored) {
    parts.push(`${notScored} could not be evaluated and ${notScored === 1 ? 'is' : 'are'} not counted either way.`)
  }
  if (stopped && results.length < requested) {
    parts.push(`Stopped after ${results.length} of ${requested}.`)
  }
  if (judged > 0 && passed === 0) {
    parts.push('Nothing here is ready to build, which is a result rather than a failure of the run.')
  }

  return {
    requested, passed, below, noSolution, notScored, judged, stopped,
    text: parts.join(' '),
  }
}

/** The candidates this chain is for: scouted, still awaiting a verdict. */
export function scoutCandidates(items) {
  return (items ?? []).filter((i) => i?.source === 'idea_scout' && i?.status === 'proposed')
}
