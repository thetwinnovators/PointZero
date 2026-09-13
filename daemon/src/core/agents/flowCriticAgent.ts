// daemon/src/core/agents/flowCriticAgent.ts
//
// Challenges a conclusion before anything is built on it.
//
// ── Why this is rules-based ──────────────────────────────────────────────────
//
// A critic that asks a language model "is this conclusion sound?" inherits the
// model's agreeableness, and the failure is invisible: it produces a fluent
// review that says "proceed" because that is what reviews tend to say. The
// checks here are mechanical and stated — sample size, disagreement, source
// diversity, confidence calibration — so a "proceed" means specific things were
// checked and passed, and the user can see which.
//
// ── It never overwrites ──────────────────────────────────────────────────────
//
// §23.3: "Flow Critic must not silently overwrite another agent's conclusion.
// It creates an independent review record." So this returns a review; the
// conclusion it examined stays exactly as it was. Where they disagree, both
// remain visible and the user decides.

import type {
  AgentContext, AgentResult, FlowAgentCapability, AgentDefinition, AgentTask,
  CriticRecommendation, FlowEvidence,
} from '../contracts/index.js'
import { looksLikeNavigation } from './flowResearchAgent.js'
import {
  assessCausality, mayClaimCause, containsCausalLanguage, reframe,
  type CausalAssessment,
} from './causal.js'
import {
  alternativeExplanationsFor, confoundersFor, dataQualityLimitsFor, nextBestTestFor,
  type ReviewDetail,
} from './reviewDetail.js'
import { reviewPoschiReport } from '../../integrations/poschi/review.js'
import type { PoschiIntelligenceReport } from '../../integrations/poschi/reports/types.js'

/** Below this many independent sources, a conclusion is provisional whatever
 *  it claims. */
export const MIN_SOURCES = 3
/** Distinct domains below this means the conclusion rests on one voice. */
export const MIN_DISTINCT_DOMAINS = 2
/** A stated confidence above this needs more than web sources behind it. */
export const OVERCONFIDENCE_CEILING = 0.75

export interface CriticFinding {
  check: string
  passed: boolean
  detail: string
}

const domainOf = (url: string): string => {
  try { return new URL(url).host.replace(/^www\./, '') } catch { return url }
}

/**
 * The checks, run in order, each reporting for itself.
 *
 * Exported because these are the substance of the review — a test that asserts
 * the recommendation without asserting which checks produced it would pass
 * against a critic that always says the same thing.
 */
export function runChecks(
  evidence: Array<Pick<FlowEvidence, 'stance' | 'reliability' | 'sourceRef' | 'claim' | 'kind'>>,
  claimedConfidence: number | undefined,
  opts: { claim?: string; hasControlledOutcome?: boolean } = {},
): CriticFinding[] {
  const findings: CriticFinding[] = []

  // Added after a live run promoted a NASA navigation menu into a hypothesis
  // and then an experiment. Every other check here asks how well supported a
  // claim is; none of them asked whether it was a sentence, so a well-sourced
  // piece of nonsense passed cleanly.
  const unreadable = evidence.filter((e) => looksLikeNavigation(e.claim ?? ''))
  findings.push({
    check: 'claims are readable',
    passed: unreadable.length === 0,
    detail: unreadable.length
      ? `${unreadable.length} record(s) are link lists or menus, not claims: "${(unreadable[0]!.claim ?? '').slice(0, 60)}…"`
      : 'Every claim reads as a statement.',
  })

  findings.push({
    check: 'sample size',
    passed: evidence.length >= MIN_SOURCES,
    detail: `${evidence.length} source(s); ${MIN_SOURCES} is the floor for a provisional conclusion.`,
  })

  const domains = new Set(evidence.map((e) => domainOf(e.sourceRef)))
  findings.push({
    check: 'source diversity',
    passed: domains.size >= MIN_DISTINCT_DOMAINS,
    detail: domains.size < MIN_DISTINCT_DOMAINS
      ? `All evidence comes from ${domains.size} domain(s) — the conclusion rests on one voice.`
      : `${domains.size} distinct domains.`,
  })

  const contradicting = evidence.filter((e) => e.stance === 'contradicts')
  findings.push({
    check: 'disagreement sought',
    // Finding no disagreement is itself suspicious: it usually means nobody
    // looked, rather than that none exists.
    passed: contradicting.length > 0 || evidence.length < MIN_SOURCES,
    detail: contradicting.length > 0
      ? `${contradicting.length} source(s) disagree and were kept.`
      : 'No disagreeing source was found, which more often means none was sought.',
  })

  const avgReliability = evidence.length
    ? evidence.reduce((s, e) => s + (e.reliability ?? 0.5), 0) / evidence.length
    : 0
  findings.push({
    check: 'source quality',
    passed: avgReliability >= 0.5,
    detail: `Average estimated reliability ${avgReliability.toFixed(2)}.`,
  })

  findings.push({
    check: 'confidence calibration',
    passed: (claimedConfidence ?? 0) <= OVERCONFIDENCE_CEILING,
    detail: (claimedConfidence ?? 0) > OVERCONFIDENCE_CEILING
      ? `Stated confidence ${claimedConfidence!.toFixed(2)} is higher than ${evidence.length} web source(s) can support.`
      : `Stated confidence ${(claimedConfidence ?? 0).toFixed(2)} is within what the evidence supports.`,
  })

  // The check every other one here assumes has already been asked. The rest
  // measure how well supported a conclusion is; this asks what kind of claim
  // the evidence design can support at all. Twelve clean sources observing the
  // same association support an association twelve times over and a cause not
  // at all — and business analytics is observational however much of it there
  // is, so this is where a Poschi-derived recommendation gets its ceiling.
  const causal = assessCausality(evidence, { hasControlledOutcome: opts.hasControlledOutcome })
  const claimText = String(opts.claim ?? '')
  const overreaches = containsCausalLanguage(claimText) && !mayClaimCause(causal)
  findings.push({
    check: 'causal claim is earned',
    passed: !overreaches,
    detail: overreaches
      ? `The claim is worded as a cause, but the evidence is ${causal.confidence} — `
        + `${causal.reasons[0]} It may be stated as an association, not as a cause.`
      : `Evidence supports a ${causal.framing.replace(/_/g, ' ')} claim (${causal.confidence}).`,
  })

  return findings
}

/**
 * Turn findings into a recommendation.
 *
 * Ordered by severity rather than counted: a conclusion resting on a single
 * domain is not rescued by passing four other checks, because every other check
 * is measuring the same one voice.
 */
export function recommendationFrom(findings: CriticFinding[]): CriticRecommendation {
  const failed = (name: string) => findings.find((f) => f.check === name && !f.passed)

  // Ahead of everything else: if the evidence is not intelligible, nothing
  // measured about how well it is supported means anything.
  if (failed('claims are readable')) return 'research_more'
  // Ranked here deliberately: a claim worded as a cause on observational data
  // is wrong in a way that more sources cannot fix. Sending it to
  // `research_more` would invite a bigger pile of the same kind of evidence.
  if (failed('causal claim is earned')) return 'revise'
  if (failed('source diversity') && failed('sample size')) return 'research_more'
  if (failed('source diversity')) return 'research_more'
  if (failed('confidence calibration')) return 'revise'
  if (failed('sample size')) return 'research_more'
  if (failed('disagreement sought')) return 'test_first'
  if (failed('source quality')) return 'test_first'
  return 'proceed'
}

export const FLOW_CRITIC_DEFINITION: AgentDefinition = {
  id: 'flow-critic',
  name: 'Flow Critic',
  shortName: 'Critic',
  category: 'learning',
  maturity: 'prototype',
  description: 'Challenges conclusions before they affect decisions. Produces an independent review; never overwrites.',
  capabilities: ['evidence review', 'assumption surfacing', 'risk identification', 'confidence calibration'],
  readableScopes: ['evidence', 'decisions', 'experiments', 'graph'],
  writableScopes: ['critic_reviews'],
  requiredPermissionLevel: 'recommendation',
  supportsBackgroundExecution: true,
  canCreateChildTasks: false,
  canCreateMemoryCandidates: false,
  canRequestApproval: false,
  toolIds: [],
  status: 'available',
  statusMessage: 'Runs mechanical checks — sample size, source diversity, disagreement, calibration — so a "proceed" means something specific was verified.',
}

/**
 * Review a Poschi report draft and hand it to the owner.
 *
 * Kept beside the generic path rather than inside it: a report carries its own
 * state machine, and the review has to be attached to the record that travels
 * to the PDF. The judgement is identical — `reviewPoschiReport` calls the same
 * `runChecks` and the same causal ladder.
 *
 * Blocking on no evidence matters more here than elsewhere. A Poschi report
 * whose evidence never persisted would otherwise be reviewed against nothing,
 * pass for lack of anything to fail, and reach the owner looking checked. That
 * is not hypothetical — the evidence WAS silently dropped once, by a scope
 * check that did not recognise a namespaced scope.
 */
function reviewDraft(
  draft: PoschiIntelligenceReport,
  evidence: AgentContext['evidence'],
): AgentResult {
  const records = evidence ?? []
  if (records.length === 0) {
    return {
      status: 'blocked',
      summary: 'Nothing to review — the Poschi draft has no evidence behind it.',
      outputs: { poschiReportDraft: draft },
      shortfall: {
        kind: 'evidence',
        needed: 'Evidence records from the analysis step, persisted against this task.',
        had: '0 evidence records for a draft with '
          + `${draft.observations.length} observation(s)`,
        selfClearing: false,
      },
      nextRecommendedAction: 'Check that the analysis agent may write evidence in its own namespace.',
    }
  }

  const reviewed = reviewPoschiReport({ report: draft, evidence: records })
  if (!reviewed.ok) {
    return {
      status: 'blocked',
      summary: `The Poschi draft could not be reviewed — ${reviewed.rejections[0]!.detail}`,
      outputs: { poschiReportDraft: draft },
      shortfall: {
        kind: 'capability',
        needed: reviewed.rejections.map((r) => r.detail).join('; '),
        had: `a report in state "${draft.state}" with ${draft.observations.length} observation(s)`,
        selfClearing: false,
      },
    }
  }

  const r = reviewed.review
  const failed = r.checks.filter((c) => !c.passed)

  return {
    status: 'completed',
    summary: `Review: ${r.recommendation.replace(/_/g, ' ')} — ${failed.length} of ${r.checks.length} checks `
      + `failed; evidence supports ${r.framing.replace(/_/g, ' ')} (${r.causalConfidence}).`,
    outputs: {
      // The reviewed report replaces the draft under the name everything
      // downstream reads, so an exporter cannot pick up the unreviewed one.
      poschiReportDraft: reviewed.report,
      poschiReport: reviewed.report,
      poschiReviewRecommendation: r.recommendation,
    },
    assumptions: ['The checks measure how well supported a claim is, never whether it is true.'],
    risks: failed.map((c) => `${c.name}: ${c.detail}`),
    confidence: r.confidence,
    nextRecommendedAction: r.recommendation === 'do_not_proceed'
      ? 'Address the failed checks. This report may not be sent as it stands.'
      : 'Read it, then approve an export if you want it delivered.',
  }
}

export function createFlowCriticAgent(): FlowAgentCapability {
  return {
    definition: FLOW_CRITIC_DEFINITION,

    canHandle(task: AgentTask): boolean {
      const text = `${task.type} ${task.objective}`.toLowerCase()
      return /review|critic|challenge|assumption|risk|verify|assess quality/.test(text)
    },

    async execute(context: AgentContext): Promise<AgentResult> {
      const evidence = context.evidence ?? []

      // A Poschi report takes a different path, and the difference is the
      // lifecycle rather than the judgement. The checks below are the same
      // ones; what a report also needs is the state transition that lets it
      // reach the owner, and `mayReachOwner` refuses any report that arrives
      // there without a review attached. So the Critic is the only thing that
      // can open that gate — which is the point of running it.
      const draft = context.priorOutputs?.poschiReportDraft as PoschiIntelligenceReport | undefined
      if (draft) return reviewDraft(draft, evidence)

      const claim = String(context.priorOutputs?.hypothesis ?? context.task.objective)
      const claimedConfidence = context.priorOutputs?.confidence as number | undefined

      if (evidence.length === 0) {
        return {
          status: 'blocked',
          summary: 'Nothing to review — no evidence was passed to the Critic.',
          outputs: {},
          nextRecommendedAction: 'Run research and hypothesis steps first.',
        }
      }

      // Whether the experiment behind any evidence had a control group is a
      // fact about how it was run, and nothing in the records recovers it. It
      // has to be stated upstream; absent, this stays false, which understates
      // a real finding rather than licensing a causal claim nobody earned.
      const hasControlledOutcome = context.priorOutputs?.hasControlledOutcome === true
      const causal = assessCausality(evidence, { hasControlledOutcome })

      const findings = runChecks(evidence, claimedConfidence, { claim, hasControlledOutcome })
      const recommendation = recommendationFrom(findings)
      const failures = findings.filter((f) => !f.passed)

      const contradicting = evidence.filter((e) => e.stance === 'contradicts')
      const fromProductData = evidence.some((e) => e.kind === 'application_data')
      const redactedFields = Number(context.priorOutputs?.redactedValues ?? 0)

      const detail: ReviewDetail = {
        observed: claim,
        // Stated by the step that gathered the data when it knows; otherwise
        // named as unstated, because "all providers" assumed is a claim.
        segment: String(context.priorOutputs?.segment ?? 'not stated — the review cannot tell who this covers'),
        sampleSize: typeof context.priorOutputs?.sampleSize === 'number'
          ? (context.priorOutputs.sampleSize as number)
          : null,
        baseline: context.priorOutputs?.baseline ? String(context.priorOutputs.baseline) : null,
        dataQualityLimits: dataQualityLimitsFor({
          causal: causal.confidence,
          fromProductData,
          redactedFields,
          sampleSize: typeof context.priorOutputs?.sampleSize === 'number'
            ? (context.priorOutputs.sampleSize as number)
            : null,
        }),
        alternativeExplanations: alternativeExplanationsFor(claim, causal.confidence),
        confounders: confoundersFor(claim, causal.confidence),
        causalConfidence: causal.confidence,
        nextBestTest: nextBestTestFor(causal.confidence, claim),
      }

      return {
        status: 'completed',
        summary: `Review: ${recommendation.replace(/_/g, ' ')} — ${failures.length} of ${findings.length} checks failed`
          + `; evidence supports ${causal.framing.replace(/_/g, ' ')} (${causal.confidence}).`,
        outputs: {
          review: {
            claim,
            // The original claim stays exactly as written, beside a restatement
            // at the strength the evidence carries. Softening it in place would
            // leave the reader unable to tell it had been checked.
            claimAsSupported: reframe(claim, causal),
            recommendation,
            findings,
            detail,
            causal,
            supportingEvidence: evidence.filter((e) => e.stance === 'supports').map((e) => e.id),
            contradictingEvidence: contradicting.map((e) => e.id),
          },
        },
        evidenceRefs: evidence.map((e) => e.id),
        assumptions: [
          'Reliability is estimated from source shape, not verified.',
          'These checks test how well-supported a conclusion is, not whether it is true.',
          'The confounders listed are prompts to answer, not confounders detected in the data.',
        ],
        risks: [
          ...failures.map((f) => `${f.check}: ${f.detail}`),
          ...detail.dataQualityLimits,
        ],
        // The Critic's own confidence is in its review, not in the claim.
        confidence: Math.max(0.3, 1 - failures.length / findings.length),
        nextRecommendedAction: recommendation === 'proceed'
          ? detail.nextBestTest
          : recommendation === 'research_more'
            ? 'Gather evidence from more, and more varied, sources.'
            : recommendation === 'revise'
              ? 'Restate the conclusion at a confidence the evidence supports.'
              : 'Test the claim cheaply before committing to it.',
      }
    },
  }
}
