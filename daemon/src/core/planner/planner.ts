// daemon/src/core/planner/planner.ts
//
// Turning an objective into an inspectable multi-step plan.
//
// ── Rules-first, not model-first ─────────────────────────────────────────────
//
// The planner is deterministic. Given the same objective and the same
// registered agents it produces the same plan, every time, with no model call.
//
// That is a deliberate choice and not only a philosophical one. The local model
// runs at a 4096-token context ceiling on this machine — a hard VRAM limit,
// exceeding it hangs every AI feature — and a planner that needs a model is a
// planner that can fail, stall, or quietly produce a different shape of work on
// each run. Plans are the thing the user reads to understand what the system
// intends; they have to be stable. A model can enrich a step's objective text
// later without being load-bearing for the plan's existence.
//
// ── Not over-planning ────────────────────────────────────────────────────────
//
// "Avoid over-planning simple requests." A single-step plan is worse than no
// plan: it adds ceremony, a second record to keep in sync, and a progress bar
// with one segment. `needsPlan` is the gate, and work that does not need a plan
// runs as a plain task.

import {
  type AgentTask, type FlowPlanStep, type PlanStatus,
} from '../contracts/index.js'

export interface PlanTemplate {
  /** Task types this shape applies to. */
  taskTypes: string[]
  expectedOutcome: string
  constraints: string[]
  steps: Array<{
    objective: string
    /** Agent that should take this step, by id. The orchestrator still checks
     *  the registry — this is a preference, not an assignment. */
    preferredAgentId?: string
    requiredToolIds?: string[]
    /** Indexes into this same array, resolved to real step ids at build time.
     *  Declared positionally because a template has no ids yet. */
    dependsOn?: number[]
    completionCriteria: string[]
    /** Actions on this step that will need user approval. Surfaced on the plan
     *  up front, so "this will ask you for something" is visible before the
     *  work starts rather than as an interruption three steps in. */
    requiresApprovalFor?: string[]
  }>
}

/**
 * The shapes of work the system knows how to do.
 *
 * Each is a real sequence with real dependencies, not a generic
 * "research → analyse → report" skeleton applied to everything.
 */
export const PLAN_TEMPLATES: PlanTemplate[] = [
  {
    taskTypes: ['venture_opportunity_evaluation'],
    expectedOutcome: 'An evidence-backed opportunity with a critic review and a validation experiment the user can approve or decline.',
    constraints: [
      'No money is spent and nobody is contacted without approval.',
      'An opportunity with weak evidence is reported as weak, not padded.',
    ],
    steps: [
      {
        objective: 'Gather evidence about the opportunity space from approved sources',
        preferredAgentId: 'flow-research',
        requiredToolIds: ['web_research'],
        completionCriteria: ['At least 3 evidence records with provenance', 'Contradicting evidence recorded, not discarded'],
      },
      {
        objective: 'Frame the problem and form an opportunity hypothesis',
        preferredAgentId: 'venture-flow',
        dependsOn: [0],
        completionCriteria: ['A hypothesis that names who has the problem and why it matters', 'Linked to at least one goal'],
      },
      {
        objective: 'Review the hypothesis for evidence quality, assumptions and risks',
        preferredAgentId: 'flow-critic',
        dependsOn: [1],
        completionCriteria: ['An independent review record', 'An explicit recommendation'],
      },
      {
        objective: 'Design a low-cost validation experiment with success and failure criteria',
        preferredAgentId: 'flow-lab',
        dependsOn: [2],
        completionCriteria: ['Both success and failure criteria stated', 'Measurements named'],
        requiresApprovalFor: ['experiment_execution'],
      },
    ],
  },
  {
    // Two steps, and the second is not optional. The analysis agent produces a
    // report in `generated`; only the Critic can move it to owner review, and
    // `mayReachOwner` refuses a report with no review attached. Without this
    // plan the draft simply sat there — correct, and useless.
    taskTypes: ['poschi_report_analysis'],
    expectedOutcome: 'A Poschi intelligence report that has been reviewed, with its claim strength labelled, '
      + 'sitting in owner review. Nothing is sent anywhere.',
    constraints: [
      'Everything stays inside the business:poschi namespace.',
      'No email, no Drive upload, no publication happens here — those need their own approval.',
      'A finding from product data is never worded as a cause.',
    ],
    steps: [
      {
        objective: 'Analyse the validated Poschi report and draft findings',
        preferredAgentId: 'poschi-intelligence',
        completionCriteria: [
          'One observation per supplied metric',
          'Evidence records with provenance back to the report and resource',
        ],
      },
      {
        objective: 'Review the Poschi report for claim strength, confounders and data quality',
        preferredAgentId: 'flow-critic',
        dependsOn: [0],
        completionCriteria: [
          'A causal ceiling the report may not be worded past',
          'Confounders raised against the claim as written',
        ],
      },
    ],
  },
  {
    // ── Two steps, and the first one only asks ──
    //
    // The orchestrator resumes an approved task by completing the step that was
    // waiting and advancing to the next one. So a single-step "ask, then read"
    // would come back to the top and ask again, forever. Splitting it gives the
    // approval somewhere to land: step one is the request, step two is the read
    // that the approval unlocked.
    taskTypes: ['mailbox_lookup'],
    expectedOutcome: 'What the mailbox holds for this question, with the first few messages summarised, '
      + 'read only after the user approved the search.',
    constraints: [
      'Nothing is sent, drafted, deleted, or marked read.',
      'Message text is opened only to summarise it, and is not stored. Attachments are never opened.',
      'A summary is written by a model and is labelled as such, never presented as read from the message.',
      'The search does not run until the user approves the exact query.',
    ],
    steps: [
      {
        objective: 'Ask permission to search the mailbox',
        preferredAgentId: 'flow-inbox',
        completionCriteria: ['The exact search is named in the request, not just "your mail"'],
        requiresApprovalFor: ['mailbox_read'],
      },
      {
        objective: 'Search the mailbox and report what is there',
        preferredAgentId: 'flow-inbox',
        dependsOn: [0],
        requiredToolIds: ['mailbox'],
        completionCriteria: ['No match is reported as an answer, not as a failure to look'],
      },
    ],
  },
  {
    taskTypes: ['research_question'],
    expectedOutcome: 'A researched answer with sources, contradictions surfaced, and candidate knowledge proposed rather than saved.',
    constraints: ['Research results are not promoted to durable memory without approval.'],
    steps: [
      {
        objective: 'Retrieve and compare sources',
        preferredAgentId: 'flow-research',
        requiredToolIds: ['web_research'],
        completionCriteria: ['Sources compared, not just listed'],
      },
      {
        objective: 'Extract evidence and propose candidate knowledge',
        preferredAgentId: 'flow-research',
        dependsOn: [0],
        completionCriteria: ['Evidence carries provenance', 'Candidates are marked candidate, not approved'],
        requiresApprovalFor: ['memory_promotion'],
      },
    ],
  },
]

/**
 * Whether this work is worth a plan.
 *
 * Two ways to earn one: the task type has a template, or the task explicitly
 * says it is multi-step. Everything else runs as a plain task — a plan with one
 * step is ceremony, not clarity.
 */
export function needsPlan(task: Pick<AgentTask, 'type' | 'inputs'>): boolean {
  if (findTemplate(task.type)) return true
  return task.inputs?.multiStep === true
}

export function findTemplate(taskType: string): PlanTemplate | undefined {
  return PLAN_TEMPLATES.find((t) => t.taskTypes.includes(taskType))
}

export interface BuiltPlan {
  objective: string
  goalIds: string[]
  expectedOutcome?: string
  constraints: string[]
  requiredApprovals: string[]
  status: PlanStatus
  steps: Array<Omit<FlowPlanStep, 'id' | 'createdAt' | 'updatedAt'>>
}

/**
 * Build the plan for a task.
 *
 * Positional `dependsOn` indexes survive as positional here; the store assigns
 * step ids at insert time, so the orchestrator resolves them immediately after
 * creation (`resolveDependencies`). Doing it in two passes is what lets the
 * template be written without inventing ids.
 */
export function buildPlan(task: AgentTask): BuiltPlan | null {
  const template = findTemplate(task.type)
  if (!template) return null

  const requiredApprovals = [...new Set(
    template.steps.flatMap((s) => s.requiresApprovalFor ?? []),
  )]

  return {
    objective: task.objective,
    goalIds: task.goalIds,
    expectedOutcome: template.expectedOutcome,
    constraints: template.constraints,
    requiredApprovals,
    status: 'active',
    steps: template.steps.map((s, i) => ({
      order: i + 1,
      objective: s.objective,
      assignedAgentId: s.preferredAgentId,
      requiredToolIds: s.requiredToolIds ?? [],
      // Positional for now — resolved to real ids by the caller.
      dependsOnStepIds: (s.dependsOn ?? []).map(String),
      completionCriteria: s.completionCriteria,
      status: 'pending' as const,
    })),
  }
}

/**
 * Turn the positional dependency indexes into real step ids.
 *
 * Called once, right after the store has assigned ids. An index that points
 * outside the plan is dropped rather than kept as a dangling id — a step
 * waiting forever on something that does not exist looks identical to a step
 * that is merely slow.
 */
export function resolveDependencies(steps: FlowPlanStep[]): Array<{ id: string; dependsOnStepIds: string[] }> {
  const byOrder = new Map(steps.map((s) => [s.order - 1, s.id]))
  return steps.map((s) => ({
    id: s.id,
    dependsOnStepIds: s.dependsOnStepIds
      .map((idx) => byOrder.get(Number(idx)))
      .filter((v): v is string => Boolean(v)),
  }))
}
