// daemon/src/core/agents/ventureFlowAgent.ts
//
// Frames a problem and forms an opportunity hypothesis from evidence.
//
// ── The rule that shapes this ────────────────────────────────────────────────
//
// §22.3: "Do not generate generic startup ideas without evidence. Recommend
// `monitor` or `do_not_pursue` when evidence is weak."
//
// So this capability refuses to produce a hypothesis at all when there is no
// evidence behind it. That refusal is the feature. A venture agent that always
// returns something is an idea generator, and an idea generator attached to a
// scoring system produces confident numbers about nothing — which is exactly
// how Venture Flow ended up recombining the same pool into 61-76 scoring ideas.
//
// It also weighs disagreement rather than ignoring it. Evidence that
// contradicts the premise lowers the verdict, and enough of it turns a
// `pursue` into a `monitor`.

import type {
  AgentContext, AgentResult, FlowAgentCapability, AgentDefinition, AgentTask,
  FlowEvidence,
} from '../contracts/index.js'
import type { AgentDeps } from './deps.js'

/** Below this, there is not enough behind a hypothesis to state one. */
export const MIN_EVIDENCE_FOR_HYPOTHESIS = 2
/** Share of contradicting evidence at or above which the verdict drops to
 *  monitor. */
export const CONTRA_SHARE_FOR_MONITOR = 0.4

/**
 * Slack for the threshold comparisons below.
 *
 * A case landing exactly on a documented threshold must behave as documented,
 * and binary floating point will not cooperate: reliabilities of 0.6, 0.6 and
 * 0.3 give a contradicting share of 0.39999999999999997, which is not >= 0.4.
 * Without this, the boundary the constant describes is off by a rounding error
 * — and the wrong side of it is "pursue".
 */
const EPSILON = 1e-9

export type VentureVerdict = 'pursue' | 'monitor' | 'do_not_pursue'

export interface VentureAssessment {
  verdict: VentureVerdict
  confidence: number
  supporting: number
  contradicting: number
  reason: string
}

/**
 * Weigh the evidence into a verdict.
 *
 * Weighted by reliability rather than counted, so three weak blog posts do not
 * outvote one strong source. Pure and exported so the judgement can be tested
 * without a database.
 */
export function assess(evidence: Array<Pick<FlowEvidence, 'stance' | 'reliability'>>): VentureAssessment {
  const supporting = evidence.filter((e) => e.stance === 'supports')
  const contradicting = evidence.filter((e) => e.stance === 'contradicts')

  if (evidence.length < MIN_EVIDENCE_FOR_HYPOTHESIS) {
    return {
      verdict: 'monitor',
      confidence: 0.2,
      supporting: supporting.length,
      contradicting: contradicting.length,
      reason: `Only ${evidence.length} evidence record(s) — too little to state a hypothesis on.`,
    }
  }

  const weight = (list: typeof evidence) => list.reduce((sum, e) => sum + (e.reliability ?? 0.5), 0)
  const supportWeight = weight(supporting)
  const contraWeight = weight(contradicting)
  const total = supportWeight + contraWeight
  const contraShare = total > 0 ? contraWeight / total : 0

  if (contraShare >= 0.7 - EPSILON) {
    return {
      verdict: 'do_not_pursue',
      confidence: Math.min(0.75, 0.4 + contraShare * 0.4),
      supporting: supporting.length,
      contradicting: contradicting.length,
      reason: `Most of the weight of evidence argues against it (${Math.round(contraShare * 100)}%).`,
    }
  }
  if (contraShare >= CONTRA_SHARE_FOR_MONITOR - EPSILON) {
    return {
      verdict: 'monitor',
      confidence: 0.4,
      supporting: supporting.length,
      contradicting: contradicting.length,
      reason: `${Math.round(contraShare * 100)}% of the evidence weight disagrees — worth watching, not yet worth building.`,
    }
  }

  // Capped well below certainty. A handful of web sources is never proof, and
  // the number here is read downstream as though it meant something.
  return {
    verdict: 'pursue',
    confidence: Math.min(0.65, 0.35 + (supportWeight / Math.max(1, total)) * 0.3),
    supporting: supporting.length,
    contradicting: contradicting.length,
    reason: `${supporting.length} supporting source(s) against ${contradicting.length} disagreeing.`,
  }
}

/** A problem statement from the evidence, in the evidence's own words. */
export function frameProblem(objective: string, evidence: Array<Pick<FlowEvidence, 'claim'>>): string {
  const first = evidence[0]?.claim?.trim()
  if (!first) return objective
  return first.length > 30 ? first : `${objective} — ${first}`
}

export const VENTURE_FLOW_DEFINITION: AgentDefinition = {
  id: 'venture-flow',
  name: 'Venture Flow',
  shortName: 'Venture',
  category: 'domain',
  maturity: 'prototype',
  description: 'Frames problems and forms evidence-backed opportunity hypotheses.',
  capabilities: ['problem framing', 'hypothesis formation', 'evidence weighing', 'readiness assessment'],
  readableScopes: ['venture_items', 'signals', 'graph', 'knowledge', 'evidence'],
  writableScopes: ['memory_candidates'],
  requiredPermissionLevel: 'user_approval',
  supportsBackgroundExecution: true,
  canCreateChildTasks: true,
  canCreateMemoryCandidates: true,
  canRequestApproval: true,
  toolIds: ['knowledge_base', 'context_graph'],
  status: 'available',
  statusMessage: 'Forms hypotheses from gathered evidence. Refuses to state one when the evidence is too thin.',
}

export function createVentureFlowAgent(deps: AgentDeps): FlowAgentCapability {
  return {
    definition: VENTURE_FLOW_DEFINITION,

    canHandle(task: AgentTask): boolean {
      const text = `${task.type} ${task.objective}`.toLowerCase()
      return /venture|opportunit|hypothes|problem|frame|idea|market/.test(text)
    },

    async execute(context: AgentContext): Promise<AgentResult> {
      // Evidence gathered by earlier steps of the same task. This is the join
      // that makes the plan a pipeline rather than four unrelated runs.
      const available = context.evidence ?? []
      const evidence = available.map((e) => e.id)

      if (available.length === 0) {
        return {
          status: 'blocked',
          summary: 'No evidence has been gathered yet, so there is nothing to form a hypothesis from.',
          outputs: {},
          nextRecommendedAction: 'Run a research step first.',
        }
      }

      const assessment = assess(available)
      const existing = deps.listVentureItems?.() ?? []
      const similar = existing.filter((i) =>
        String(i.title ?? '').toLowerCase().split(' ').some((w) =>
          w.length > 4 && context.task.objective.toLowerCase().includes(w)))

      const problem = frameProblem(context.task.objective, available)

      // The refusal that is the point of this capability.
      if (assessment.verdict === 'do_not_pursue') {
        return {
          status: 'completed',
          summary: `Not worth pursuing — ${assessment.reason}`,
          outputs: { ...assessment },
          evidenceRefs: evidence,
          assumptions: ['Judged on the evidence gathered in this run only.'],
          risks: ['The disagreeing sources may be about a different framing of the problem.'],
          confidence: assessment.confidence,
          nextRecommendedAction: 'Reframe the problem, or research a different angle.',
        }
      }

      const hypothesis = assessment.verdict === 'pursue'
        ? `There is an addressable problem here: ${problem}`
        : `There may be a problem here, but the evidence is mixed: ${problem}`

      return {
        status: 'completed',
        summary: `${assessment.verdict === 'pursue' ? 'Hypothesis formed' : 'Held for monitoring'} — ${assessment.reason}`,
        outputs: {
          ...assessment,
          hypothesis,
          problem,
          similarExistingIdeas: similar.map((s) => s.title),
        },
        evidenceRefs: evidence,
        graphProposals: [{
          node: { type: 'problem', label: problem.slice(0, 90) },
          relatesTo: context.task.goalIds.length
            ? undefined
            : { type: 'venture_opportunity', label: context.task.title.slice(0, 90), relation: 'solves', explanation: hypothesis.slice(0, 200) },
          detail: `Framed from ${available.length} evidence record(s); verdict ${assessment.verdict}.`,
          stance: 'supports',
          reliability: assessment.confidence,
        }],
        assumptions: [
          'The evidence gathered is representative of the problem space.',
          similar.length > 0
            ? `${similar.length} similar idea(s) already exist in Venture Flow and may cover this.`
            : 'No similar existing idea was found, so this is treated as new.',
        ],
        risks: assessment.contradicting > 0
          ? [`${assessment.contradicting} source(s) disagree with the premise.`]
          : ['Only supporting evidence was found, which is itself a reason for caution.'],
        confidence: assessment.confidence,
        memoryCandidates: [{
          type: 'hypothesis',
          statement: hypothesis,
          reason: `Formed from ${available.length} evidence record(s) during "${context.task.title}".`,
          confidence: assessment.confidence,
        }],
        nextRecommendedAction: 'Have the Critic review this before designing an experiment.',
      }
    },
  }
}
