// daemon/src/core/contracts/agents.ts
//
// What an agent is, what it may do, and how honest the system is about it.
//
// ── Maturity is a promise to the user, not a label ───────────────────────────
//
// The single rule this file exists to enforce: a capability that does not work
// must not read as one that does. `maturity` and `status` answer different
// questions — maturity is "how far can this be trusted", status is "what is it
// doing right now" — and an agent with no implementation registered cannot be
// `active` whatever its definition claims. `assertRegistrable` enforces that at
// registration time rather than leaving it to whoever writes the UI.

export type AgentCategory = 'orchestrator' | 'domain' | 'learning' | 'proactive'

export type PermissionLevel = 'read_only' | 'recommendation' | 'user_approval' | 'restricted'

export type AgentStatus =
  | 'available' | 'working' | 'waiting_for_approval'
  | 'blocked' | 'error' | 'disabled'

export type AgentMaturity =
  | 'planned' | 'prototype' | 'active' | 'validated' | 'restricted' | 'deprecated'

export interface AgentDefinition {
  id: string
  name: string
  shortName: string

  category: AgentCategory
  maturity: AgentMaturity

  description: string
  capabilities: string[]

  readableScopes: string[]
  writableScopes: string[]

  requiredPermissionLevel: PermissionLevel

  supportsBackgroundExecution: boolean
  canCreateChildTasks: boolean
  canCreateMemoryCandidates: boolean
  canRequestApproval: boolean

  toolIds: string[]

  status: AgentStatus
  statusMessage?: string

  createdAt?: string
  updatedAt?: string
}

/** Maturity levels at which the agent claims to do real work, and therefore
 *  must have an executable implementation behind it. */
export const IMPLEMENTED_MATURITIES: readonly AgentMaturity[] = [
  'active', 'validated', 'restricted', 'deprecated',
] as const

/** Maturity levels that describe intent rather than capability. */
export const UNIMPLEMENTED_MATURITIES: readonly AgentMaturity[] = ['planned'] as const

export const MATURITY_MEANING: Readonly<Record<AgentMaturity, string>> = {
  planned:    'Defined in the architecture but not implemented as a working capability',
  prototype:  'Works only in limited paths and requires validation',
  active:     'Supports real tasks in defined scenarios',
  validated:  'Tested, stable, and operating within documented boundaries',
  restricted: 'Available only under strict permission, safety, or policy controls',
  deprecated: 'Preserved for migration compatibility and should not receive new work',
}

/** Maturity levels that may be routed new work. A planned agent has nothing to
 *  route to; a deprecated one is kept only so old records still resolve. */
export function acceptsNewWork(maturity: AgentMaturity): boolean {
  return maturity !== 'planned' && maturity !== 'deprecated'
}

export class AgentRegistrationError extends Error {}

/**
 * Reject a definition that would misrepresent itself.
 *
 * `hasImplementation` is supplied by the registry from whether an executable
 * capability was actually handed in — never from the definition, which is the
 * thing being checked.
 */
export function assertRegistrable(def: AgentDefinition, hasImplementation: boolean): void {
  if (!def.id?.trim()) throw new AgentRegistrationError('agent id is required')
  if (!def.name?.trim()) throw new AgentRegistrationError(`agent ${def.id} needs a name`)

  if (IMPLEMENTED_MATURITIES.includes(def.maturity) && !hasImplementation) {
    throw new AgentRegistrationError(
      `agent ${def.id} is declared "${def.maturity}" but has no implementation — `
      + 'use "planned" until it can actually run a task',
    )
  }

  // The inverse is allowed on purpose: a working capability may be held at
  // "prototype" deliberately while it is being proven. Understating is honest;
  // overstating is not.

  if (def.requiredPermissionLevel === 'read_only' && def.writableScopes.length > 0) {
    throw new AgentRegistrationError(
      `agent ${def.id} is read_only but declares writable scopes: ${def.writableScopes.join(', ')}`,
    )
  }
}

// ── Agent runs ───────────────────────────────────────────────────────────────

export type AgentRunStatus =
  | 'queued' | 'running' | 'waiting_for_approval'
  | 'completed' | 'failed' | 'blocked' | 'cancelled'

/** Run statuses that mean the agent itself went wrong.
 *
 *  `blocked` is deliberately not among them. A run blocked because the web
 *  search was down is not a failing agent, and recording it as one makes the
 *  agent show as errored in Agent Watch while the actual fault sits in a tool.
 *  The distinction is the same one tasks draw between blocked and failed. */
export const FAILED_RUN_STATUSES: readonly AgentRunStatus[] = ['failed'] as const

// ── What an agent was short of ───────────────────────────────────────────────
//
// A task reports where work *stopped*. That is almost never where it *broke*.
//
// Flow Lab blocks because the hypothesis is not testable. True, and useless:
// the hypothesis is untestable because Venture Flow had one evidence record to
// work from, and it had one because Flow Research kept one source out of
// twenty-five. Three agents, and only the last one is blocked. Reading the
// blocked agent tells you the least interesting fact in the chain.
//
// The fix is not for the orchestrator to be cleverer. Inferring "that run was
// thin" from a summary string means parsing prose written for a human, which
// breaks the first time someone rewords a sentence. So the agent that noticed
// says so, in a shape that survives being read by code — including when it
// COMPLETED. A run that completes having kept 1 of 25 sources is a success by
// status and the origin of everything that goes wrong afterwards.

/** What the shortfall was about. A closed set, because the report groups on it
 *  and a free-text kind would splinter into synonyms within a month. */
export type ShortfallKind =
  /** Not enough sources, records or observations. */
  | 'evidence'
  /** Evidence exists but does not name who or what the claim is about. */
  | 'subject'
  /** A tool that was needed and was not reachable. */
  | 'tool_access'
  /** A connected source returned nothing usable. */
  | 'data'
  /** Waiting on a person. */
  | 'approval'
  /** No agent can do this kind of work yet. */
  | 'capability'

export interface AgentShortfall {
  kind: ShortfallKind

  /** What was needed, in one sentence somebody could act on. */
  needed: string

  /** What there actually was. Carries the counts where counts exist — "kept 1
   *  of 25 sources" and "thin evidence" are the same fact, and only one of them
   *  tells you whether to widen the search or fix the filter. */
  had: string

  /**
   * Whether waiting could fix this.
   *
   * A CAPTCHA'd search clears on its own; an untestable hypothesis never does,
   * because nothing re-runs upstream between attempts. The driver's backoff
   * assumes the first case for everything, which is why a deterministic block
   * burns three retry cycles proving it is still deterministic.
   */
  selfClearing: boolean
}

export interface AgentRun {
  id: string

  agentId: string
  taskId: string
  parentRunId?: string

  status: AgentRunStatus

  startedAt: string
  completedAt?: string

  toolsUsed: string[]
  permissionChecks: string[]

  inputSummary?: string
  outputSummary?: string

  /** Recorded on completed runs too — see AgentShortfall. This is the field the
   *  blockage report walks backwards over. */
  shortfall?: AgentShortfall

  error?: string
}

// ── The contract every capability implements ─────────────────────────────────

export interface AgentToolAccess {
  toolId: string
  label: string
  description: string
  access: 'available' | 'connected' | 'requires_permission' | 'unavailable'
  actions: string[]
  lastUsedAt?: string
  error?: string
}

export type AgentResultStatus = 'completed' | 'waiting_for_approval' | 'blocked' | 'failed'

/**
 * What an agent hands back.
 *
 * Note what these fields are: *proposals*. `createdTasks`, `memoryCandidates`,
 * `approvalRequests` and `emittedEvents` are things the agent would like to
 * happen, returned for the orchestrator to enact through the proper service.
 * An agent that writes them itself is the hidden side effect §6.5 forbids, and
 * the reason the contract is shaped this way rather than handing agents the
 * repositories.
 */
export interface AgentResult {
  status: AgentResultStatus

  summary: string

  outputs: Record<string, unknown>

  /** Ids of evidence already in the store. */
  evidenceRefs?: string[]
  /** Evidence the agent gathered during this run, for the orchestrator to
   *  persist. Proposed rather than written, like everything else here — an
   *  agent holding the store is the hidden side effect §6.5 forbids. */
  evidenceCandidates?: Array<Omit<import('./learning.js').FlowEvidence, 'id' | 'createdAt'>>
  /** Relationships the agent believes it has observed. The orchestrator hands
   *  these to the Context Graph, whose own autosave policy decides whether they
   *  land or wait for review — reusing that gate rather than adding a second
   *  one that could disagree with it. */
  graphProposals?: Array<{
    node: { type: string; label: string; description?: string; tags?: string[] }
    relatesTo?: { type: string; label: string; relation: string; explanation: string }
    detail: string
    stance?: 'supports' | 'contradicts'
    reliability?: number
  }>
  assumptions?: string[]
  risks?: string[]
  /** 0-1. Omit rather than guess — a fabricated confidence is worse than none. */
  confidence?: number

  /**
   * What this run did not have enough of.
   *
   * Set it on a `blocked` result, and — the part that matters — on a
   * `completed` one that only just managed. The orchestrator walks these to
   * find where a chain actually broke, and a thin-but-successful run that stays
   * quiet is invisible to that walk. See AgentShortfall.
   */
  shortfall?: AgentShortfall

  createdTasks?: Array<Partial<import('./tasks.js').AgentTask>>
  emittedEvents?: Array<Partial<import('./events.js').FlowEvent>>

  decisionCandidates?: Array<Partial<import('./learning.js').FlowDecision>>
  memoryCandidates?: Array<Record<string, unknown>>
  approvalRequests?: Array<Partial<import('./approvals.js').ApprovalRequest>>

  nextRecommendedAction?: string
}

export interface AgentContext {
  task: import('./tasks.js').AgentTask

  /**
   * What the whole task is for.
   *
   * While a plan step is running, `task.objective` carries that step's
   * instruction instead — what to do now, which agents route on. The task's own
   * objective is overwritten there and this is the only place it survives.
   * The distinction matters: "Gather evidence about the opportunity space from
   * approved sources" describes the job, and an agent that searches it is
   * searching for a description of its own work.
   */
  taskObjective: string

  goals: import('./goals.js').FlowGoal[]
  plan?: import('./tasks.js').FlowPlan

  relevantMemoryIds: string[]
  relevantGraphEntityIds: string[]
  relevantEvidenceIds: string[]

  /** The evidence records themselves, not just their ids. This is the join
   *  that makes a plan a pipeline rather than four unrelated runs: step two
   *  weighs what step one found. Passing ids alone would force every agent to
   *  reach for the store, which is exactly what they are not given. */
  evidence: import('./learning.js').FlowEvidence[]

  /** What earlier steps of this task produced, merged newest-last. A later
   *  step reads the hypothesis, the confidence and the critic's verdict from
   *  here. */
  priorOutputs: Record<string, unknown>

  permissions: string[]

  tools: AgentToolAccess[]

  constraints: string[]
}

export interface FlowAgentCapability {
  definition: AgentDefinition

  canHandle(task: import('./tasks.js').AgentTask): boolean

  execute(context: AgentContext): Promise<AgentResult>
}
