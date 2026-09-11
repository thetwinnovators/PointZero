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
  evidence: Array<Pick<FlowEvidence, 'stance' | 'reliability' | 'sourceRef' | 'claim'>>,
  claimedConfidence: number | undefined,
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

export function createFlowCriticAgent(): FlowAgentCapability {
  return {
    definition: FLOW_CRITIC_DEFINITION,

    canHandle(task: AgentTask): boolean {
      const text = `${task.type} ${task.objective}`.toLowerCase()
      return /review|critic|challenge|assumption|risk|verify|assess quality/.test(text)
    },

    async execute(context: AgentContext): Promise<AgentResult> {
      const evidence = context.evidence ?? []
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

      const findings = runChecks(evidence, claimedConfidence)
      const recommendation = recommendationFrom(findings)
      const failures = findings.filter((f) => !f.passed)

      const contradicting = evidence.filter((e) => e.stance === 'contradicts')

      return {
        status: 'completed',
        summary: `Review: ${recommendation.replace(/_/g, ' ')} — ${failures.length} of ${findings.length} checks failed.`,
        outputs: {
          review: {
            claim,
            recommendation,
            findings,
            supportingEvidence: evidence.filter((e) => e.stance === 'supports').map((e) => e.id),
            contradictingEvidence: contradicting.map((e) => e.id),
          },
        },
        evidenceRefs: evidence.map((e) => e.id),
        assumptions: [
          'Reliability is estimated from source shape, not verified.',
          'These checks test how well-supported a conclusion is, not whether it is true.',
        ],
        risks: failures.map((f) => `${f.check}: ${f.detail}`),
        // The Critic's own confidence is in its review, not in the claim.
        confidence: Math.max(0.3, 1 - failures.length / findings.length),
        nextRecommendedAction: recommendation === 'proceed'
          ? 'Design a validation experiment.'
          : recommendation === 'research_more'
            ? 'Gather evidence from more, and more varied, sources.'
            : recommendation === 'revise'
              ? 'Restate the conclusion at a confidence the evidence supports.'
              : 'Test the claim cheaply before committing to it.',
      }
    },
  }
}
