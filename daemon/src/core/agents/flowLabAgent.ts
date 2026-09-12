// daemon/src/core/agents/flowLabAgent.ts
//
// Turns a hypothesis into an experiment that could actually fail.
//
// ── The one rule ─────────────────────────────────────────────────────────────
//
// An experiment without failure criteria is not a test. It is a plan to look
// for confirmation, and when the result arrives there is nothing to stop it
// being read as a success. `experimentIsWellFormed` refuses to emit one, and
// this capability returns `blocked` rather than a half-formed experiment.
//
// ── Why it always requests approval ──────────────────────────────────────────
//
// §20.3 lists "starting an external experiment" among the actions requiring
// approval, and §22.3 requires it before spending money or contacting people.
// The design here is that Flow Lab never runs an experiment — it designs one
// and asks. The gap between designing and running is where the user sits.

import type {
  AgentContext, AgentResult, FlowAgentCapability, AgentDefinition, AgentTask,
  ExperimentDomain,
} from '../contracts/index.js'
import { experimentIsWellFormed } from '../contracts/index.js'

export interface ExperimentDraft {
  title: string
  domain: ExperimentDomain
  hypothesis: string
  expectedOutcome: string
  variables: string[]
  constraints: string[]
  successCriteria: string[]
  failureCriteria: string[]
  executionPlan: string[]
  measurements: string[]
}

/** Which domain a task belongs to, from what it is about. */
export function domainOf(task: Pick<AgentTask, 'type' | 'objective'>): ExperimentDomain {
  const text = `${task.type} ${task.objective}`.toLowerCase()
  if (/trade|market|strategy|position/.test(text)) return 'trade'
  if (/money|income|expense|budget|saving/.test(text)) return 'money'
  if (/venture|opportunit|product|customer/.test(text)) return 'venture'
  if (/task|workflow|process|checklist/.test(text)) return 'operations'
  return 'research'
}

/**
 * A cheap, reversible validation experiment.
 *
 * Deliberately small: the point of a first experiment is to be wrong quickly
 * and at no cost, not to be conclusive. Every draft is designed to need no
 * money and no outreach so it can be approved without much at stake — and the
 * constraints say so explicitly rather than leaving it implied.
 */
export function draftExperiment(
  hypothesis: string,
  domain: ExperimentDomain,
  title: string,
): ExperimentDraft {
  return {
    title: `Cheap validation: ${title}`.slice(0, 120),
    domain,
    hypothesis,
    expectedOutcome: 'Enough signal to tell whether the hypothesis is worth a larger test.',
    variables: ['The claim under test', 'The audience or data the test is run against'],
    constraints: [
      'No money is spent.',
      'Nobody is contacted without separate approval.',
      'Reversible — nothing is published or committed to.',
    ],
    successCriteria: [
      'A measurable result is obtained within the stated window.',
      'The result points the same way as the hypothesis.',
    ],
    // The half that makes it a test rather than a search for confirmation.
    failureCriteria: [
      'No measurable result within the window.',
      'The result points against the hypothesis.',
      'The measurement turns out not to test the hypothesis at all.',
    ],
    executionPlan: [
      'State precisely what would count as the hypothesis being wrong.',
      'Pick the smallest measurement that could show that.',
      'Run it once, unchanged, and record what happened.',
      'Record the outcome whichever way it goes.',
    ],
    measurements: ['Observed result', 'Whether it met the success criteria', 'What it ruled out'],
  }
}

export const FLOW_LAB_DEFINITION: AgentDefinition = {
  id: 'flow-lab',
  name: 'Flow Lab',
  shortName: 'Lab',
  category: 'learning',
  maturity: 'prototype',
  description: 'Designs measurable experiments with explicit failure criteria. Never runs one without approval.',
  capabilities: ['experiment design', 'measurement definition', 'failure criteria'],
  readableScopes: ['hypotheses', 'outcomes', 'evidence'],
  writableScopes: ['experiments'],
  requiredPermissionLevel: 'user_approval',
  supportsBackgroundExecution: false,
  canCreateChildTasks: false,
  canCreateMemoryCandidates: false,
  canRequestApproval: true,
  toolIds: [],
  status: 'available',
  statusMessage: 'Designs experiments and asks before any of them runs.',
}

export function createFlowLabAgent(): FlowAgentCapability {
  return {
    definition: FLOW_LAB_DEFINITION,

    canHandle(task: AgentTask): boolean {
      const text = `${task.type} ${task.objective}`.toLowerCase()
      return /experiment|validat|test|measure|trial/.test(text)
    },

    async execute(context: AgentContext): Promise<AgentResult> {
      const hypothesis = String(
        context.priorOutputs?.hypothesis
        ?? context.priorOutputs?.problem
        ?? '',
      ).trim()

      if (!hypothesis) {
        return {
          status: 'blocked',
          summary: 'No hypothesis to test — an experiment needs something that could be wrong.',
          outputs: {},
          // Nothing upstream produced a hypothesis at all, and no amount of
          // waiting will produce one, so the report says so rather than leaving
          // the driver to discover it by retrying three times.
          shortfall: {
            kind: 'subject',
            needed: 'A hypothesis from Venture Flow — something specific enough that a result could contradict it.',
            had: 'no hypothesis in the prior step outputs',
            selfClearing: false,
          },
          nextRecommendedAction: 'Form a hypothesis first.',
        }
      }

      // A hypothesis nothing could falsify gives an experiment nothing to
      // measure. Designing one anyway produces a test that always passes.
      const detail = context.priorOutputs?.hypothesisDetail as { testable?: boolean; gaps?: string[] } | undefined
      if (detail && detail.testable === false) {
        return {
          status: 'blocked',
          summary: 'The hypothesis is not testable, so there is nothing to design an experiment around.',
          outputs: { gaps: detail.gaps ?? [] },
          // The gap is upstream and deterministic: nothing re-runs the research
          // between attempts, so the same evidence produces the same
          // untestable hypothesis every time this is retried.
          shortfall: {
            kind: 'subject',
            needed: detail.gaps?.[0] ?? 'A hypothesis that names who has the problem.',
            had: `a hypothesis with ${detail.gaps?.length ?? 0} unfilled gap(s)`,
            selfClearing: false,
          },
          nextRecommendedAction: detail.gaps?.[0] ?? 'Form a hypothesis that names who has the problem.',
        }
      }

      // A review that said "do not proceed" is not a suggestion to design
      // around. Honouring it here is what makes the Critic worth running.
      const criticRec = (context.priorOutputs?.review as any)?.recommendation as string | undefined
      if (criticRec === 'do_not_proceed') {
        return {
          status: 'blocked',
          summary: 'The Critic recommended against proceeding, so no experiment was designed.',
          outputs: { criticRecommendation: criticRec },
          shortfall: {
            kind: 'evidence',
            needed: 'Answers to the Critic\'s findings, or a different hypothesis.',
            had: 'a review recommending against proceeding',
            selfClearing: false,
          },
          nextRecommendedAction: 'Address the Critic\'s findings, or drop the hypothesis.',
        }
      }

      const domain = domainOf(context.task)
      const draft = draftExperiment(hypothesis, domain, context.task.title)

      if (!experimentIsWellFormed(draft)) {
        // Should not happen with the draft above; kept because an experiment
        // that cannot fail must never reach the user as though it could.
        return {
          status: 'failed',
          summary: 'Draft experiment had no failure criteria, so it was not a test.',
          outputs: { draft },
        }
      }

      return {
        status: 'waiting_for_approval',
        summary: `Designed a ${domain} experiment with ${draft.successCriteria.length} success and ${draft.failureCriteria.length} failure criteria.`,
        outputs: { experiment: draft },
        assumptions: ['The hypothesis as stated is what the measurement will actually test.'],
        risks: [
          'A cheap test can be wrong in both directions — it narrows the question, it does not settle it.',
        ],
        confidence: 0.5,
        approvalRequests: [{
          title: `Run this experiment: ${draft.title}`,
          description: `${draft.hypothesis}\n\nFails if: ${draft.failureCriteria[0]}`,
          actionType: 'experiment_execution',
          riskLevel: 'low',
          proposedAction: { experiment: draft },
          reasonRequired: 'Starting an experiment needs approval, even a cheap one — it is the point at which the system would begin acting rather than reading.',
          expectedOutcome: draft.expectedOutcome,
          risks: draft.constraints,
        }],
        nextRecommendedAction: 'Approve to run, or decline and revise the hypothesis.',
      }
    },
  }
}
