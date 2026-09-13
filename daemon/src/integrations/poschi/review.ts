// daemon/src/integrations/poschi/review.ts
//
// The Critic's pass over a Poschi report, and the gate it opens.
//
// ── Why review is a separate step and not part of analysis ───────────────────
//
// The agent that forms a conclusion is the worst possible judge of it. Keeping
// the review in its own capability means the thing measuring "is this well
// supported" never also decides what the conclusion is — and it means a report
// cannot arrive at the owner having reviewed itself.
//
// ── The gate is the point ────────────────────────────────────────────────────
//
// `ready_for_owner_review` is the state that unlocks export and delivery.
// Reaching it requires a review, enforced here rather than remembered: a report
// with no review looks exactly like a clean one to every downstream step, and
// the PDF would print "no Critic review is recorded" on a document already on
// its way to a client.

import { runChecks, recommendationFrom, type CriticFinding } from '../../core/agents/flowCriticAgent.js'
import { assessCausality, reframe, containsCausalLanguage } from '../../core/agents/causal.js'
import { confoundersFor } from '../../core/agents/reviewDetail.js'
import type { FlowEvidence } from '../../core/contracts/index.js'
import { canTransitionReport, type PoschiIntelligenceReport, type ReportCriticReview } from './reports/types.js'

export type ReviewRejectionCode = 'wrong_state' | 'no_observations' | 'illegal_transition'

export interface ReviewRejection {
  code: ReviewRejectionCode
  detail: string
}

export type ReviewResult =
  | { ok: true; report: PoschiIntelligenceReport; review: ReportCriticReview }
  | { ok: false; rejections: ReviewRejection[] }

/** The claim the review is actually about — the summary, which is what a reader
 *  takes away and therefore what has to survive scrutiny. */
function claimOf(report: PoschiIntelligenceReport): string {
  return report.executiveSummary || report.title
}

/**
 * Review a generated report and, if the lifecycle allows, hand it to the owner.
 *
 * The report is returned with the review attached and the state advanced;
 * nothing is mutated in place, so a caller that discards the result has changed
 * nothing.
 */
export function reviewPoschiReport(input: {
  report: PoschiIntelligenceReport
  evidence: Array<Pick<FlowEvidence, 'stance' | 'reliability' | 'sourceRef' | 'claim' | 'kind'>>
  /** Whether an experiment behind this had a control group. Passed in, never
   *  inferred — no amount of reading result records recovers it, and the safe
   *  default understates rather than licensing a cause nobody earned. */
  hasControlledOutcome?: boolean
  now?: Date
}): ReviewResult {
  const { report, evidence } = input
  const rejections: ReviewRejection[] = []

  if (report.state !== 'generated' && report.state !== 'under_critic_review') {
    rejections.push({
      code: 'wrong_state',
      detail: `report is "${report.state}" — only a generated report is reviewed`,
    })
  }
  if (report.observations.length === 0) {
    rejections.push({
      code: 'no_observations',
      detail: 'there is nothing to review — the report records no observations',
    })
  }
  if (!canTransitionReport(report.state, 'ready_for_owner_review')
    && !canTransitionReport(report.state, 'under_critic_review')) {
    rejections.push({
      code: 'illegal_transition',
      detail: `"${report.state}" has no route to owner review`,
    })
  }
  if (rejections.length > 0) return { ok: false, rejections }

  const claim = claimOf(report)
  const causal = assessCausality(evidence, { hasControlledOutcome: input.hasControlledOutcome })
  const findings: CriticFinding[] = runChecks(
    evidence,
    // The report's own top confidence, so calibration is checked against what
    // the document actually asserts rather than against an average.
    Math.max(0, ...report.observations.map((o) => o.confidence)),
    { claim, hasControlledOutcome: input.hasControlledOutcome },
  )

  const review: ReportCriticReview = {
    recommendation: recommendationFrom(findings) as ReportCriticReview['recommendation'],
    // How sure the review is of itself: the share of checks that passed.
    confidence: findings.length === 0 ? 0 : findings.filter((f) => f.passed).length / findings.length,
    checks: findings.map((f) => ({ name: f.check, passed: f.passed, detail: f.detail })),
    causalConfidence: causal.confidence,
    framing: causal.framing,
    nextBestTest: causal.toStrengthen,
  }

  const now = (input.now ?? new Date()).toISOString()

  return {
    ok: true,
    review,
    report: {
      ...report,
      // Restated at the strength the evidence allows, with the original left
      // visible inside it. Softening it silently would be worse than leaving it
      // strong, because the reader could no longer tell it had been checked.
      executiveSummary: containsCausalLanguage(claim) && causal.framing !== 'likely_cause'
        ? reframe(claim, causal)
        : claim,
      // Raised now rather than at draft time: they are prompts matched against
      // the claim's own wording, and a claim that has not been written cannot
      // be matched against.
      possibleConfounders: confoundersFor(claim, causal.confidence),
      criticReview: review,
      state: 'ready_for_owner_review',
      updatedAt: now,
    },
  }
}

/**
 * Whether a report may be handed to the owner at all.
 *
 * Checked by anything that advances the lifecycle. A state machine that permits
 * the transition and a rule that requires a review are two different things,
 * and only one of them is enforced by the type system.
 */
export function mayReachOwner(report: Pick<PoschiIntelligenceReport, 'criticReview' | 'observations'>): {
  ok: boolean; reason?: string
} {
  if (!report.criticReview) {
    return { ok: false, reason: 'no Critic review is attached — a report cannot review itself into owner review' }
  }
  if (report.observations.length === 0) {
    return { ok: false, reason: 'the report records no observations' }
  }
  return { ok: true }
}

/**
 * Whether a reviewed report may be delivered outside FlowAgent.
 *
 * Separate from `mayReachOwner`, and stricter. A report the Critic told you not
 * to proceed on can still be worth reading — that is what owner review is for —
 * but sending it to the business it describes, over FlowAgent's name, is a
 * different act. The user can still override by approving; this stops it
 * happening without anyone deciding to.
 */
export function mayLeaveFlowAgent(report: Pick<PoschiIntelligenceReport, 'criticReview'>): {
  ok: boolean; reason?: string
} {
  const review = report.criticReview
  if (!review) return { ok: false, reason: 'no Critic review is attached' }
  if (review.recommendation === 'do_not_proceed') {
    return {
      ok: false,
      reason: 'the Critic recommended against proceeding. Honouring that here is what makes running it worth '
        + 'anything — address the failed checks, or send it deliberately with a fresh approval.',
    }
  }
  return { ok: true }
}
