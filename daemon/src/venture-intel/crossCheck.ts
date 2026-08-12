// daemon/src/venture-intel/crossCheck.ts
//
// Historical Venture Flow intelligence — used as evidence, never as an answer.
//
// The failure this guards against is false equivalence: a new problem that
// merely rhymes with an old one, matched to a solution that worked under
// conditions which no longer hold. So every match carries its age, whether the
// conditions may have moved, and what must be revalidated before reuse.

import { similarity } from './detect.js'
import type {
  CrossCheckResult, HistoricalMatch, HistoricalMatchType, VentureProblemStatement,
  VentureSolutionRecord,
} from './types.js'

/** Past this age a precedent is treated as possibly stale regardless of how
 *  well it matches — markets, users and the product all move. */
export const STALE_AFTER_DAYS = 270

const DIRECT = 0.72
const SIMILAR = 0.5
const PARTIAL = 0.32

function matchType(sim: number, sameAudience: boolean, outcome: VentureSolutionRecord['outcome']['status']): HistoricalMatchType {
  // An unsuccessful precedent on the same problem is not a template to copy —
  // it is evidence against the approach, and must be labelled as such.
  if (sim >= SIMILAR && (outcome === 'unsuccessful')) return 'contradictory_evidence'
  if (sim >= DIRECT && sameAudience) return 'direct_match'
  if (sim >= SIMILAR) return 'similar_pattern'
  if (sim >= PARTIAL) return 'partial_match'
  return 'no_relevant_history'
}

export function crossCheck(
  problem: Pick<VentureProblemStatement, 'title' | 'problemSummary' | 'affectedAudience'>,
  history: readonly VentureSolutionRecord[],
  now = Date.now(),
): CrossCheckResult {
  const probeText = `${problem.title} ${problem.problemSummary}`
  const audience = new Set(problem.affectedAudience.map((a) => a.toLowerCase().trim()))

  const matches: HistoricalMatch[] = []
  for (const rec of history) {
    const sim = Math.max(
      similarity(probeText, `${rec.title} ${rec.painPointSummary}`),
      similarity(probeText, rec.solutionApproach),
    )
    const sameAudience = rec.affectedAudience.some((a) => audience.has(a.toLowerCase().trim()))
    const type = matchType(sim, sameAudience, rec.outcome.status)
    if (type === 'no_relevant_history') continue

    const ageDays = Math.max(0, Math.round((now - Date.parse(rec.recordedAt)) / 86_400_000))
    matches.push({
      solutionId: rec.id,
      title: rec.title,
      matchType: type,
      similarity: Math.round(sim * 100) / 100,
      outcomeStatus: rec.outcome.status,
      whatWorked: rec.outcome.status === 'successful' || rec.outcome.status === 'partially_successful'
        ? rec.outcome.lessonsLearned : [],
      whatFailed: rec.outcome.failureReasons ?? [],
      ageDays,
      conditionsMayHaveChanged: ageDays > STALE_AFTER_DAYS,
      // Patterns are only offered as reusable once the user has approved them
      // as guidance. Until then history is history, not advice.
      reusablePatterns: rec.patternsApproved ? rec.solutionPatterns : [],
    })
  }

  matches.sort((a, b) => b.similarity - a.similarity)

  const reusable = new Set<string>()
  const failed = new Set<string>()
  const revalidate = new Set<string>()

  for (const m of matches) {
    if (m.matchType === 'contradictory_evidence') {
      for (const p of m.whatFailed) failed.add(p)
      revalidate.add(`Whether the conditions that sank “${m.title}” still apply`)
      continue
    }
    for (const p of m.reusablePatterns) reusable.add(p)
    for (const p of m.whatFailed) failed.add(p)
    if (m.conditionsMayHaveChanged) {
      revalidate.add(`“${m.title}” is ${m.ageDays} days old — confirm the market, users and technology still match`)
    }
    if (m.outcomeStatus === 'inconclusive') {
      revalidate.add(`“${m.title}” never reached a verdict — do not treat it as proof either way`)
    }
    if (m.outcomeStatus === 'partially_successful') {
      revalidate.add(`“${m.title}” only partly worked — establish which part, before reusing it`)
    }
  }

  // A pattern that both worked somewhere and failed somewhere is not reusable
  // guidance; it is a question. Surfacing it as reusable would hide the
  // contradiction, which the guardrails forbid.
  for (const p of [...reusable]) {
    if (failed.has(p)) {
      reusable.delete(p)
      revalidate.add(`“${p}” has both worked and failed here — establish which conditions decided it`)
    }
  }

  const summary = matches.length === 0
    ? 'No relevant history. This appears to be new ground for Venture Flow, so there is nothing to reuse and nothing to warn against.'
    : buildSummary(matches, reusable.size, failed.size)

  return {
    matches,
    relatedProblemCount: matches.length,
    reusablePatterns: [...reusable],
    failedPatterns: [...failed],
    mustRevalidate: [...revalidate],
    summary,
  }
}

function buildSummary(matches: HistoricalMatch[], reusable: number, failed: number): string {
  const direct = matches.filter((m) => m.matchType === 'direct_match').length
  const against = matches.filter((m) => m.matchType === 'contradictory_evidence')
  const stale = matches.filter((m) => m.conditionsMayHaveChanged).length

  const parts: string[] = []
  parts.push(direct > 0
    ? `${direct} past initiative${direct === 1 ? '' : 's'} addressed substantially this problem for the same audience.`
    : `${matches.length} past initiative${matches.length === 1 ? '' : 's'} resemble this without matching it directly.`)
  if (against.length) {
    parts.push(`${against.length} of them did not work — that is evidence against repeating the approach, not a template.`)
  }
  if (reusable) parts.push(`${reusable} approved pattern${reusable === 1 ? '' : 's'} may be reusable.`)
  if (failed) parts.push(`${failed} known failure mode${failed === 1 ? '' : 's'} to design around.`)
  if (stale) parts.push(`${stale} precedent${stale === 1 ? ' is' : 's are'} old enough that the original conditions need rechecking.`)
  return parts.join(' ')
}
