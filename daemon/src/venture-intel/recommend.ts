// daemon/src/venture-intel/recommend.ts
//
// Choosing the next step.
//
// The whole point of the loop is that "start a sprint" is one of ten answers
// and rarely the right one. This maps evidence to the cheapest action that
// would move the decision forward — more evidence when thin, user validation
// when the pain is unconfirmed, historical review when precedent exists, and a
// sprint only when the problem is genuinely established.

import { gapToNext, type ClusterStats } from './detect.js'
import type {
  CrossCheckResult, IntelConfidence, Maturity, RecommendedNextStep,
  Urgency, VentureRecommendation,
} from './types.js'

export interface RecommendationInput {
  maturity: Maturity
  confidence: IntelConfidence
  stats: ClusterStats
  urgency: Urgency
  opportunityScore: number
  contradictions: readonly string[]
  crossCheck: CrossCheckResult
  /** Subjects the user already told us to drop. */
  dismissed?: boolean
}

export interface RecommendationDecision {
  recommendation: VentureRecommendation
  nextStep: RecommendedNextStep
  reasons: string[]
  risks: string[]
  openQuestions: string[]
}

export function decide(input: RecommendationInput): RecommendationDecision {
  const { maturity, confidence, stats, urgency, crossCheck: cc, contradictions } = input
  const reasons: string[] = []
  const risks: string[] = []
  const openQuestions: string[] = []

  const gap = gapToNext(stats)
  if (gap.missing.length) openQuestions.push(`To reach ${gap.next}: ${gap.missing.join('; ')}`)
  for (const r of cc.mustRevalidate) openQuestions.push(r)
  for (const c of contradictions) risks.push(`Contradicting evidence on file: ${c}`)
  if (cc.failedPatterns.length) risks.push(`Known failure modes here: ${cc.failedPatterns.join('; ')}`)

  if (input.dismissed) {
    reasons.push('You previously asked not to see this subject again.')
    return { recommendation: 'do_not_pursue', nextStep: 'monitor', reasons, risks, openQuestions }
  }

  // A single observation is never a problem, whatever it looks like.
  if (maturity === 'single_observation') {
    reasons.push(`Seen ${stats.signalCount} time(s) on ${stats.distinctDays} day(s) — one observation is not a pattern.`)
    return { recommendation: 'monitor_signal', nextStep: 'monitor', reasons, risks, openQuestions }
  }

  if (maturity === 'recurring_signal') {
    reasons.push(`Recurring: ${stats.signalCount} signals across ${stats.distinctDays} days.`)
    reasons.push(`Corroborated by ${stats.sourceFamilies.length} independent source type(s) — ${stats.sourceFamilies.join(', ')}.`)
    // Recurring but narrow means the next cheap move is widening the evidence,
    // not committing anyone's time to a solution.
    if (stats.sourceFamilies.length < 2) {
      reasons.push('All of it comes from one kind of source, which could be one subsystem repeating itself.')
      return { recommendation: 'collect_more_evidence', nextStep: 'research', reasons, risks, openQuestions }
    }
    return { recommendation: 'collect_more_evidence', nextStep: 'research', reasons, risks, openQuestions }
  }

  // Contradictions outrank enthusiasm at every level above recurring.
  if (contradictions.length >= 2) {
    reasons.push(`${contradictions.length} pieces of evidence point the other way — resolve those before investing.`)
    return { recommendation: 'collect_more_evidence', nextStep: 'research', reasons, risks, openQuestions }
  }

  if (maturity === 'validated_pain_point') {
    reasons.push(`Validated: ${stats.signalCount} signals over ${stats.distinctDays} days from ${stats.sourceFamilies.length} independent source types.`)
    if (!stats.contradictionSearched) {
      reasons.push('Nobody has looked for evidence against this yet.')
      return { recommendation: 'collect_more_evidence', nextStep: 'research', reasons, risks, openQuestions }
    }
    if (cc.matches.length > 0) {
      reasons.push(cc.summary)
      return { recommendation: 'review_historical_solutions', nextStep: 'research', reasons, risks, openQuestions }
    }
    // Established that it recurs; not yet established that it matters to the
    // people affected. Ask them before scoping anything.
    reasons.push('The pattern is established, but the cost to the people affected is still inferred rather than confirmed.')
    return { recommendation: 'validate_with_users', nextStep: 'validate_with_users', reasons, risks, openQuestions }
  }

  // high_confidence_problem or confirmed_opportunity
  reasons.push(`${confidence.level.replace('_', ' ')} at ${confidence.score.toFixed(2)} — ${confidence.explanation}`)
  if (cc.matches.some((m) => m.matchType === 'contradictory_evidence')) {
    reasons.push('A closely-related past attempt failed, so the approach needs rethinking rather than repeating.')
    return { recommendation: 'validate_with_users', nextStep: 'validate_with_users', reasons, risks, openQuestions }
  }
  if (cc.mustRevalidate.length > 0) {
    reasons.push('There is usable precedent, but its conditions need rechecking before reuse.')
    return { recommendation: 'review_historical_solutions', nextStep: 'create_innovation_brief', reasons, risks, openQuestions }
  }
  if (urgency === 'time_sensitive' && input.opportunityScore >= 60) {
    reasons.push('Time-sensitive and well evidenced.')
    return { recommendation: 'start_innovation_sprint', nextStep: 'start_innovation_sprint', reasons, risks, openQuestions }
  }
  reasons.push('Well evidenced and not time-critical — a brief is the cheapest way to scope it properly.')
  return { recommendation: 'create_problem_brief', nextStep: 'create_innovation_brief', reasons, risks, openQuestions }
}

/** The spec's plain-text problem-statement format. Rendered from structured
 *  data so the document and the record can never disagree. */
export function renderProblemStatement(p: {
  title: string; problemSummary: string; affectedAudience: string[]
  evidence: { supportingEvidence: string[]; contradictoryEvidence: string[] }
  impact: { userImpact: string; businessImpact: string }
  currentBehavior: string; desiredOutcome: string
  unknowns: string[]; recommendedNextStep: string; confidence: IntelConfidence
}): string {
  const list = (xs: string[]) => (xs.length ? xs.map((x) => `- ${x}`).join('\n') : '- (none recorded)')
  const NEXT_STEP_LABEL: Record<string, string> = {
    monitor: 'Monitor',
    research: 'Research',
    validate_with_users: 'User validation',
    create_innovation_brief: 'Create an innovation brief',
    start_innovation_sprint: 'Start an innovation sprint',
  }
  return [
    `Problem Title:\n${p.title}`,
    `Problem:\n${p.problemSummary}`,
    `Affected Audience:\n${p.affectedAudience.join(', ') || '(not yet identified)'}`,
    `Evidence:\n${list(p.evidence.supportingEvidence)}`,
    // Contradictions are printed in the statement itself, not tucked into an
    // appendix — hiding them is explicitly forbidden.
    p.evidence.contradictoryEvidence.length
      ? `Contradictory Evidence:\n${list(p.evidence.contradictoryEvidence)}`
      : 'Contradictory Evidence:\n- None found in the evidence searched',
    `Impact:\nUser impact ${p.impact.userImpact}; business impact ${p.impact.businessImpact}.`,
    `Current Workaround:\n${p.currentBehavior || '(not yet observed)'}`,
    `Opportunity:\n${p.desiredOutcome}`,
    `Unknowns:\n${list(p.unknowns)}`,
    `Recommended Next Step:\n${NEXT_STEP_LABEL[p.recommendedNextStep] ?? p.recommendedNextStep}`,
    `Confidence:\n${p.confidence.level.replace('_', ' ')} — ${p.confidence.explanation}`,
  ].join('\n\n')
}
