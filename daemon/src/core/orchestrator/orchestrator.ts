// daemon/src/core/orchestrator/orchestrator.ts
//
// Coordination: intake, planning, routing, authority, results, replanning.
//
// ── What this is not ─────────────────────────────────────────────────────────
//
// "The orchestrator must not become a giant agent containing all domain logic."
// Nothing here knows what a venture is, how a trade works, or what makes a good
// research source. It knows how to find something that does, check whether it
// is allowed to, let it run, and record what happened.
//
// ── The rule that shapes the code ────────────────────────────────────────────
//
// §6.5: an agent must never silently change anything. So agents do not get the
// store. They return an `AgentResult` describing what they would like to have
// happen — tasks to create, memory to promote, approvals to request — and
// `recordAgentResult` is the only thing that enacts any of it, through the
// proper service, with an audit record. An agent that wants to promote memory
// gets a candidate in `pending` and an approval request, not a durable memory.

import {
  newId, nowIso,
  alwaysNeedsApproval, blocksTheTask, fingerprintAction, approvalStillValid,
  canTransition, isTerminal, readySteps, planIsComplete, findDependencyCycle,
  mayAutosave, mayLearnFrom, supersessionInvalidatesRecords,
  type AgentTask, type TaskStatus, type TaskRequester, type TaskPriority,
  type AgentResult, type AgentContext, type FlowEventType,
  type ApprovalRequest, type ApprovalActionType, type RiskLevel,
  type SupersessionCode, type TaskSupersession,
  type FlowGoal,
} from '../contracts/index.js'
import type { FlowOsStore } from '../store/flowOsStore.js'
import type { FlowEventBus } from '../events/eventBus.js'
import type { AgentRegistry } from '../registry/agentRegistry.js'
import type { ToolRegistry } from '../registry/toolRegistry.js'
import { buildPlan, needsPlan, resolveDependencies } from '../planner/planner.js'
import { explainBlockage, type BlockageReport } from './blockage.js'

export class OrchestratorError extends Error {}

export interface SubmitRequest {
  title: string
  objective: string
  type: string
  requestedBy?: TaskRequester
  priority?: TaskPriority
  goalIds?: string[]
  inputs?: Record<string, unknown>
  parentTaskId?: string
}

/**
 * How many times a task may ever be executed. Bounded because an unrecoverable
 * failure retried forever is indistinguishable from work in progress.
 *
 * This is the ONLY ceiling. The driver imports it as its own default rather
 * than declaring a second one, because two limits on the same thing eventually
 * disagree, and the one that loses is invisible — a task stopping at a number
 * nothing on screen mentions. Two is deliberate: one go, and one more in case
 * the first hit something transient.
 */
export const MAX_ATTEMPTS = 2

export class FlowOrchestrator {
  constructor(
    private readonly store: FlowOsStore,
    private readonly bus: FlowEventBus,
    private readonly agents: AgentRegistry,
    private readonly tools: ToolRegistry,
    /** Writes a proposal into the Context Graph. Optional: without it the OS
     *  still runs, and graph proposals are simply not recorded rather than
     *  failing the run that produced them. */
    private readonly graph?: (input: unknown) => { nodeId?: string; edgeId?: string; pending?: boolean },
  ) {}

  // ── Intake ─────────────────────────────────────────────────────────────────

  /**
   * Take in work and get it ready to run.
   *
   * Creates the task, plans it if the work warrants a plan, and stops. It does
   * not execute: intake and execution are separated so that a request is
   * recorded even if nothing can run right now, and so the user sees the plan
   * before the work begins.
   */
  async submitRequest(req: SubmitRequest): Promise<AgentTask> {
    let task = this.store.createTask({
      title: req.title,
      type: req.type,
      objective: req.objective,
      requestedBy: req.requestedBy ?? 'user',
      priority: req.priority ?? 'medium',
      goalIds: req.goalIds ?? [],
      inputs: req.inputs ?? {},
      parentTaskId: req.parentTaskId,
    })

    await this.emit('task_created', {
      actorType: req.requestedBy === 'user' ? 'user' : 'system',
      actorId: req.requestedBy ?? 'user',
      taskId: task.id,
      title: task.title,
      summary: task.objective,
    })

    if (needsPlan(task)) {
      task = await this.planTask(task)
    }
    return task
  }

  /** Build and attach a plan. Separated so `replan` can reuse it. */
  private async planTask(task: AgentTask): Promise<AgentTask> {
    const built = buildPlan(task)
    if (!built) return task

    const planning = this.store.updateTaskStatus(task.id, 'planning')

    const plan = this.store.createPlan(
      {
        objective: built.objective,
        goalIds: built.goalIds,
        taskId: planning.id,
        expectedOutcome: built.expectedOutcome,
        constraints: built.constraints,
        requiredApprovals: built.requiredApprovals,
        status: built.status,
      },
      built.steps,
    )

    // Second pass: the store has assigned ids, so positional dependencies can
    // become real references.
    for (const { id, dependsOnStepIds } of resolveDependencies(plan.steps)) {
      this.store.updateStep(id, { dependsOnStepIds })
    }

    const stored = this.store.getPlan(plan.id)!
    const cycle = findDependencyCycle(stored.steps)
    if (cycle) {
      // A plan that cannot run must say so now. Left alone it presents as work
      // that is merely taking a long time.
      this.store.revisePlan(plan.id, `dependency cycle: ${cycle.join(' → ')}`, 'blocked')
      const blocked = this.store.updateTaskStatus(task.id, 'blocked', {
        planId: plan.id,
        statusMessage: `plan has a dependency cycle: ${cycle.join(' → ')}`,
      })
      await this.emit('task_blocked', {
        actorType: 'system', actorId: 'flow-orchestrator', taskId: task.id,
        title: 'Plan could not run', summary: `dependency cycle: ${cycle.join(' → ')}`,
      })
      return blocked
    }

    await this.emit('plan_created', {
      actorType: 'system', actorId: 'flow-orchestrator', taskId: task.id,
      title: `Planned ${stored.steps.length} steps`,
      summary: built.expectedOutcome,
      metadata: { planId: plan.id },
    })

    return this.store.updateTaskStatus(task.id, 'queued', { planId: plan.id })
  }

  // ── Routing ────────────────────────────────────────────────────────────────

  /**
   * Run one unit of work and return the task as it now stands.
   *
   * For a planned task this advances exactly one ready step. One step per call
   * keeps every transition observable and interruptible — a loop that ran a
   * whole plan internally would make "waiting for approval" mid-plan
   * impossible to represent.
   */
  async advance(taskId: string): Promise<AgentTask> {
    const task = this.store.getTask(taskId)
    if (!task) throw new OrchestratorError(`no task ${taskId}`)
    if (isTerminal(task.status)) return task

    if (task.status === 'waiting_for_approval') {
      return task     // resumeAfterApproval drives this one
    }

    return task.planId ? this.advancePlannedTask(task) : this.runTask(task, task.objective)
  }

  private async advancePlannedTask(task: AgentTask): Promise<AgentTask> {
    let plan = this.store.getPlan(task.planId!)
    if (!plan) throw new OrchestratorError(`task ${task.id} references missing plan ${task.planId}`)

    // Advancing a blocked task is an explicit retry, so its blocked steps go
    // back to pending and become eligible again. Without this the backoff was
    // decorative for planned work: a step marked `blocked` is never `ready`,
    // so a retry would find nothing runnable and block again on a different
    // message — which is exactly what the live driver did. Blocked means "could
    // not be attempted", and the whole premise of retrying is that the obstacle
    // may have cleared.
    if (task.status === 'blocked') {
      const stuck = plan.steps.filter((s) => s.status === 'blocked')
      for (const step of stuck) this.store.updateStep(step.id, { status: 'pending' })
      if (stuck.length > 0) {
        plan = this.store.getPlan(task.planId!)!
        this.store.revisePlan(task.planId!, `retrying ${stuck.length} blocked step(s)`, 'active')
      }
    }

    if (planIsComplete(plan)) {
      return this.completeTask(task.id, { planCompleted: true })
    }

    const [next] = readySteps(plan)
    if (!next) {
      // Nothing ready and nothing complete: every remaining step is waiting on
      // something that will not arrive. Blocked, not failed — no work was
      // attempted and the obstacle may yet clear.
      const blocked = this.store.updateTaskStatus(task.id, 'blocked', {
        statusMessage: 'no plan step is ready — every remaining step is waiting on one that did not complete',
      })
      await this.emit('task_blocked', {
        actorType: 'system', actorId: 'flow-orchestrator', taskId: task.id,
        title: 'No step can run', summary: blocked.statusMessage,
      })
      return blocked
    }

    this.store.updateStep(next.id, { status: 'running' })
    const withStep = this.store.updateTaskStatus(
      task.status === 'running' ? task.id : task.id,
      task.status === 'blocked' ? 'running' : (task.status === 'queued' || task.status === 'planning' ? 'running' : task.status),
      { currentStepId: next.id },
    )

    const after = await this.runTask(withStep, next.objective, next.assignedAgentId, next.requiredToolIds)

    // Reflect the outcome onto the step, so the plan reads back as a record of
    // what happened rather than only what was intended.
    if (after.status === 'running' || after.status === 'completed') {
      this.store.updateStep(next.id, {
        status: 'completed',
        taskId: after.id,
        resultSummary: after.statusMessage,
      })
      const refreshed = this.store.getPlan(task.planId!)!
      if (planIsComplete(refreshed)) return this.completeTask(task.id, { planCompleted: true })
      // More steps remain — leave the task running so the next call advances it.
      return this.store.getTask(task.id)!
    }

    this.store.updateStep(next.id, {
      status: after.status === 'waiting_for_approval' ? 'waiting_for_approval' : 'blocked',
      taskId: after.id,
    })
    return after
  }

  /**
   * Route one objective to an agent and record what it did.
   *
   * Every exit from here leaves the task in a settled state. There is no path
   * that returns with the task still `running` because something threw — that
   * is the "task must never remain indefinitely in running" rule, enforced by
   * the try/catch rather than by hoping.
   */
  private async runTask(
    task: AgentTask,
    objective: string,
    preferredAgentId?: string,
    requiredToolIds: string[] = [],
  ): Promise<AgentTask> {
    const eligible = this.agents.selectEligible({ ...task, objective })
    const chosen = preferredAgentId
      ? eligible.find((a) => a.definition.id === preferredAgentId) ?? eligible[0]
      : eligible[0]

    if (!chosen) {
      const blocked = this.store.updateTaskStatus(task.id, 'blocked', {
        statusMessage: preferredAgentId
          ? `no agent can take this step — "${preferredAgentId}" is not registered with a working implementation`
          : 'no registered agent can handle this task',
      })
      await this.emit('task_blocked', {
        actorType: 'system', actorId: 'flow-orchestrator', taskId: task.id,
        title: 'No agent available', summary: blocked.statusMessage,
      })
      return blocked
    }

    const agentId = chosen.definition.id

    // Authority is checked before the agent runs, not inside it.
    const toolDenial = this.checkRequiredTools(agentId, requiredToolIds)
    if (toolDenial) {
      const blocked = this.store.updateTaskStatus(task.id, 'blocked', {
        assignedAgentId: agentId, statusMessage: toolDenial,
      })
      this.store.appendAudit({
        actorType: 'system', actorId: 'flow-orchestrator', agentId, taskId: task.id,
        action: 'tool_access_check', contextRefs: [], toolsUsed: requiredToolIds,
        permissionChecked: requiredToolIds.join(','), result: 'blocked',
        error: toolDenial, retries: 0, memoryCandidateIds: [], graphUpdateIds: [],
      })
      await this.emit('task_blocked', {
        actorType: 'system', actorId: 'flow-orchestrator', taskId: task.id,
        title: 'Tool access refused', summary: toolDenial,
      })
      return blocked
    }

    const running = this.store.updateTaskStatus(task.id, 'running', { assignedAgentId: agentId })
    const run = this.store.startRun({
      agentId, taskId: task.id, toolsUsed: [], permissionChecks: requiredToolIds,
      inputSummary: objective,
    })
    await this.emit('agent_run_started', {
      actorType: 'agent', actorId: agentId, taskId: task.id,
      title: `${chosen.definition.name} started`, summary: objective,
      metadata: { runId: run.id },
    })

    // Everything earlier steps of this task produced. Without these two fields
    // a plan is four unrelated runs: the Critic would have no evidence to check
    // and Flow Lab no hypothesis to test.
    const evidence = this.store.listEvidence({ taskId: running.id })
    const priorOutputs = (running.outputs ?? {}) as Record<string, unknown>

    const context: AgentContext = {
      task: { ...running, objective },
      // `objective` above is the step's when a plan is running. The task's own
      // objective is the subject the work is actually about, and it would
      // otherwise be lost to the agent entirely.
      taskObjective: running.objective,
      goals: running.goalIds.map((id) => this.store.getGoal(id)).filter((g): g is FlowGoal => Boolean(g)),
      plan: running.planId ? this.store.getPlan(running.planId) ?? undefined : undefined,
      relevantMemoryIds: [],
      relevantGraphEntityIds: running.relatedEntityIds,
      relevantEvidenceIds: evidence.map((e) => e.id),
      evidence,
      priorOutputs,
      permissions: chosen.definition.writableScopes,
      tools: this.tools.accessFor(agentId),
      constraints: running.planId ? (this.store.getPlan(running.planId)?.constraints ?? []) : [],
    }

    try {
      const result = await chosen.capability!.execute(context)
      return await this.recordAgentResult(running.id, run.id, agentId, result)
    } catch (err: any) {
      const message = String(err?.message ?? err).slice(0, 500)
      this.store.finishRun(run.id, { status: 'failed', error: message })
      this.store.appendAudit({
        actorType: 'agent', actorId: agentId, agentId, taskId: task.id, agentRunId: run.id,
        action: 'agent_execute', contextRefs: [], toolsUsed: [],
        result: 'failure', error: message, retries: running.attempts,
        memoryCandidateIds: [], graphUpdateIds: [],
      })
      const failed = this.store.updateTaskStatus(task.id, 'failed', {
        error: { message, recoverable: true },
        statusMessage: message,
      })
      await this.emit('task_failed', {
        actorType: 'agent', actorId: agentId, taskId: task.id,
        title: 'Agent threw', summary: message,
      })
      return failed
    }
  }

  private checkRequiredTools(agentId: string, toolIds: string[]): string | null {
    for (const toolId of toolIds) {
      // "use" is the generic action; a capability needing a narrower one checks
      // it itself before calling.
      const tool = this.tools.get(toolId)
      const decision = this.tools.check(agentId, toolId, tool?.supportedActions[0] ?? 'use')
      if (!decision.allowed) return decision.reason
    }
    return null
  }

  // ── Results ────────────────────────────────────────────────────────────────

  /**
   * Enact what an agent proposed.
   *
   * The only place an agent's proposals become real. Each kind goes through the
   * service that owns it, and anything high-impact becomes an approval request
   * rather than an action.
   */
  async recordAgentResult(
    taskId: string,
    runId: string,
    agentId: string,
    result: AgentResult,
  ): Promise<AgentTask> {
    const task = this.store.getTask(taskId)!
    const memoryCandidateIds: string[] = []
    const approvalIds: string[] = []
    /** The subset that actually halts this task — see `blocksTheTask`. */
    const blockingApprovalIds: string[] = []
    const graphUpdateIds: string[] = []

    // Evidence first — everything below can reference it.
    //
    // The permission check is hoisted and namespace-aware, and both of those
    // are fixes. It read `writableScopes.includes('evidence')` inside the loop
    // and `break` on failure, which meant a namespaced scope — `business:poschi
    // .evidence`, exactly what domain isolation requires — was not recognised,
    // and every candidate was dropped in silence. No event, no audit, no error:
    // the agent reported proposing three evidence records, none existed, and
    // the Critic downstream had nothing to review. Found by uploading a real
    // report and counting the rows.
    const writableScopes = this.agents.get(agentId)?.definition.writableScopes ?? []
    const mayWriteEvidence = writableScopes.some((s) => s === 'evidence' || s.endsWith('.evidence'))
    const proposedEvidence = result.evidenceCandidates ?? []

    const newEvidenceIds: string[] = []
    if (proposedEvidence.length > 0 && !mayWriteEvidence) {
      // A refusal that leaves no trace is indistinguishable from an agent that
      // proposed nothing, and the two need completely different fixes.
      this.store.appendAudit({
        actorType: 'system', actorId: 'flow-orchestrator', agentId, taskId: task.id, agentRunId: runId,
        action: 'evidence_write_refused', contextRefs: [], toolsUsed: [],
        permissionChecked: 'evidence', result: 'blocked',
        error: `${agentId} proposed ${proposedEvidence.length} evidence record(s) but declares no evidence `
          + `scope (has: ${writableScopes.join(', ') || 'none'})`,
        retries: 0, memoryCandidateIds: [], graphUpdateIds: [],
      })
    }
    if (mayWriteEvidence) {
      for (const candidate of proposedEvidence) {
        const stored = this.store.createEvidence({ ...candidate, taskId: task.id, createdByAgentId: agentId })
        newEvidenceIds.push(stored.id)
        await this.emit('research_evidence_created', {
          actorType: 'agent', actorId: agentId, taskId: task.id,
          title: stored.claim.slice(0, 120),
          summary: `${stored.stance} · ${stored.sourceRef}`,
          metadata: { evidenceId: stored.id, reliability: stored.reliability },
        })
      }
    }

    // Graph proposals go through the Context Graph's own gate, which decides
    // for itself whether a relationship lands or waits for review. Adding a
    // second gate here could only disagree with that one.
    for (const proposal of result.graphProposals ?? []) {
      try {
        const out = this.graph?.({
          node: proposal.node,
          relatesTo: proposal.relatesTo,
          evidence: {
            sourceType: 'flowai',
            sourceId: task.id,
            detail: proposal.detail,
            stance: proposal.stance ?? 'supports',
            reliability: proposal.reliability ?? 0.6,
          },
          origin: 'flowai',
          createdBy: 'flowai',
        })
        if (out?.nodeId) graphUpdateIds.push(out.nodeId)
        if (out?.edgeId) {
          graphUpdateIds.push(out.edgeId)
          await this.emit('graph_edge_created', {
            actorType: 'agent', actorId: agentId, taskId: task.id,
            title: `${proposal.node.label} → ${proposal.relatesTo?.label ?? ''}`.trim(),
            summary: proposal.relatesTo?.explanation ?? proposal.detail,
            metadata: { edgeId: out.edgeId, pending: out.pending },
          })
        } else if (out?.nodeId) {
          await this.emit('graph_node_created', {
            actorType: 'agent', actorId: agentId, taskId: task.id,
            title: proposal.node.label, summary: proposal.detail,
            metadata: { nodeId: out.nodeId, pending: out.pending },
          })
        }
      } catch (e: any) {
        // A graph write failing must not lose the agent's actual work.
        console.warn(`[os] graph proposal failed for ${agentId}:`, e?.message ?? e)
      }
    }

    // A critic review is an independent record, never an edit of what it
    // examined (§23.3).
    const review = (result.outputs?.review as any) ?? null
    if (review?.recommendation) {
      const stored = this.store.createCriticReview({
        claim: String(review.claim ?? task.objective),
        supportingEvidence: review.supportingEvidence ?? [],
        contradictingEvidence: review.contradictingEvidence ?? [],
        assumptions: result.assumptions ?? [],
        risks: result.risks ?? [],
        alternativeExplanations: review.alternativeExplanations ?? [],
        confidence: result.confidence ?? 0.5,
        recommendation: review.recommendation,
        recommendedNextTest: result.nextRecommendedAction,
        subjectType: 'opportunity',
        subjectId: task.id,
      })
      await this.emit('decision_created', {
        actorType: 'agent', actorId: agentId, taskId: task.id,
        title: `Review: ${review.recommendation.replace(/_/g, ' ')}`,
        summary: result.summary,
        metadata: { reviewId: stored.id },
      })
    }

    // An experiment design becomes a record so its failure criteria survive
    // past the approval prompt — otherwise "what would have counted as failure"
    // is lost the moment the dialog closes.
    const draft = (result.outputs?.experiment as any) ?? null
    if (draft?.hypothesis) {
      const stored = this.store.createExperiment({
        ...draft,
        status: 'awaiting_approval',
        linkedGoalIds: task.goalIds,
        linkedTaskIds: [task.id],
      })
      await this.emit('experiment_created', {
        actorType: 'agent', actorId: agentId, taskId: task.id,
        title: stored.title, summary: stored.hypothesis,
        metadata: { experimentId: stored.id },
      })
    }

    // Child tasks.
    for (const child of result.createdTasks ?? []) {
      if (!this.agents.get(agentId)?.definition.canCreateChildTasks) break
      const created = this.store.createTask({
        title: child.title ?? 'Follow-up',
        type: child.type ?? task.type,
        objective: child.objective ?? child.title ?? 'follow-up work',
        requestedBy: 'agent',
        parentTaskId: task.id,
        goalIds: child.goalIds ?? task.goalIds,
        inputs: child.inputs ?? {},
        priority: child.priority ?? task.priority,
      })
      await this.emit('task_created', {
        actorType: 'agent', actorId: agentId, taskId: created.id,
        title: created.title, summary: created.objective,
      })
    }

    // Memory candidates. Never durable memory — a candidate plus, where policy
    // requires it, an approval request.
    for (const raw of result.memoryCandidates ?? []) {
      if (!this.agents.get(agentId)?.definition.canCreateMemoryCandidates) break
      // Belt and braces. A superseded task is terminal and should never reach
      // here — but a candidate from an invalidated run is the one artefact that
      // survives to ask the user for approval on its own, so the gate is worth
      // stating at the point of creation as well as at supersession.
      if (!mayLearnFrom(task)) break
      const candidate = this.store.createMemoryCandidate({
        type: (raw.type as any) ?? 'knowledge',
        statement: String(raw.statement ?? ''),
        reason: String(raw.reason ?? 'proposed by an agent'),
        evidenceRefs: (raw.evidenceRefs as string[]) ?? result.evidenceRefs ?? [],
        createdByAgentId: agentId,
        createdByActor: 'agent',
        taskId: task.id,
        confidence: Number(raw.confidence ?? result.confidence ?? 0.5),
        goalIds: task.goalIds,
        relatedEntityIds: task.relatedEntityIds,
        decisionIds: [],
        lifecycle: 'candidate',
      })
      memoryCandidateIds.push(candidate.id)
      await this.emit('memory_candidate_created', {
        actorType: 'agent', actorId: agentId, taskId: task.id,
        title: 'Proposed something to remember', summary: candidate.statement,
        metadata: { candidateId: candidate.id },
      })

      if (mayAutosave(candidate)) {
        this.store.setMemoryLifecycle(candidate.id, 'approved', 'policy')
        await this.emit('memory_approved', {
          actorType: 'system', actorId: 'memory-policy', taskId: task.id,
          title: 'Saved under policy', summary: candidate.statement,
          metadata: { candidateId: candidate.id },
        })
      } else {
        const approval = await this.requestApproval({
          title: 'Save this to memory?',
          description: candidate.statement,
          requestedByAgentId: agentId,
          relatedTaskId: task.id,
          actionType: 'memory_promotion',
          riskLevel: 'low',
          proposedAction: { candidateId: candidate.id, statement: candidate.statement },
          reasonRequired: 'durable memory is only written with approval outside the autosave policy',
          evidenceRefs: candidate.evidenceRefs,
        })
        approvalIds.push(approval.id)
        if (blocksTheTask(approval.actionType)) blockingApprovalIds.push(approval.id)
      }
    }

    // Explicit approval requests from the agent.
    for (const req of result.approvalRequests ?? []) {
      if (!this.agents.get(agentId)?.definition.canRequestApproval) break
      const approval = await this.requestApproval({
        title: req.title ?? 'Approval required',
        description: req.description ?? '',
        requestedByAgentId: agentId,
        relatedTaskId: task.id,
        actionType: (req.actionType as ApprovalActionType) ?? 'restricted_action',
        riskLevel: (req.riskLevel as RiskLevel) ?? 'medium',
        proposedAction: req.proposedAction ?? {},
        reasonRequired: req.reasonRequired ?? 'the agent asked for approval',
        evidenceRefs: req.evidenceRefs ?? [],
        risks: req.risks ?? result.risks ?? [],
        expectedOutcome: req.expectedOutcome,
      })
      approvalIds.push(approval.id)
      if (blocksTheTask(approval.actionType)) blockingApprovalIds.push(approval.id)
    }

    // Events the agent asked to have recorded. Emitted here rather than by the
    // agent for the same reason as everything else on the result: an agent that
    // writes to the log directly can write anything, including things that did
    // not happen.
    for (const proposed of result.emittedEvents ?? []) {
      if (!proposed?.type || !proposed?.title) continue
      await this.emit(proposed.type, {
        actorType: proposed.actorType ?? 'agent',
        actorId: proposed.actorId ?? agentId,
        taskId: task.id,
        title: proposed.title,
        summary: proposed.summary,
        metadata: proposed.metadata,
      })
    }

    this.store.finishRun(runId, {
      // Mirrors the agent's own verdict rather than collapsing everything that
      // is not success into failure. A run blocked by a dead tool is not a
      // failing agent.
      status: result.status === 'completed' ? 'completed'
        : result.status === 'waiting_for_approval' ? 'waiting_for_approval'
        : result.status === 'blocked' ? 'blocked' : 'failed',
      outputSummary: result.summary,
      toolsUsed: (result.outputs?.toolsUsed as string[]) ?? [],
      // Kept on completed runs as well as blocked ones. A run that succeeded on
      // one source out of twenty-five is where the trouble starts, and it never
      // appears in the chain if only failures are allowed to record one.
      shortfall: result.shortfall,
      error: result.status === 'failed' ? result.summary : undefined,
    })

    this.store.appendAudit({
      actorType: 'agent', actorId: agentId, agentId, taskId: task.id, agentRunId: runId,
      action: 'agent_result', target: task.type,
      contextRefs: result.evidenceRefs ?? [],
      toolsUsed: (result.outputs?.toolsUsed as string[]) ?? [],
      approvalDecision: approvalIds.length ? undefined : 'not_required',
      result: result.status === 'failed' ? 'failure' : result.status === 'blocked' ? 'blocked' : 'success',
      error: result.status === 'failed' ? result.summary : undefined,
      retries: task.attempts,
      memoryCandidateIds, graphUpdateIds,
    })

    await this.emit('agent_run_completed', {
      actorType: 'agent', actorId: agentId, taskId: task.id,
      title: result.summary.slice(0, 120), summary: result.nextRecommendedAction,
      metadata: { runId, confidence: result.confidence },
    })

    // Only a BLOCKING approval outranks a "completed" self-report. A memory
    // promotion is a side-question — the user can answer it whenever, and the
    // plan carries on meanwhile.
    if (blockingApprovalIds.length > 0) {
      return this.store.updateTaskStatus(task.id, 'waiting_for_approval', {
        approvalRequestId: blockingApprovalIds[0],
        outputs: { ...(task.outputs ?? {}), ...result.outputs },
        statusMessage: result.summary,
      })
    }

    switch (result.status) {
      case 'completed':
        return this.store.updateTaskStatus(task.id, task.planId ? 'running' : 'completed', {
          // Merged, not replaced. A later step needs what earlier ones
          // produced, and overwriting would silently drop the hypothesis
          // between forming it and testing it.
          outputs: { ...(task.outputs ?? {}), ...result.outputs },
          statusMessage: result.summary,
          progress: task.planId ? task.progress : 1,
        })
      case 'blocked': {
        const blocked = this.store.updateTaskStatus(task.id, 'blocked', { statusMessage: result.summary })
        // An agent-returned block used to emit nothing at all — the status
        // message went into a column and no event reached the rail, so the only
        // way to discover it was to open that agent's drawer and read it. Every
        // other kind of block (no agent, tool refused, no step ready) has
        // announced itself since the beginning; this one was the gap.
        //
        // The summary carries the ORIGIN, not the agent that gave up. Reporting
        // the last link is what sent people looking in the wrong place.
        const report = this.blockageReport(task.id)
        await this.emit('task_blocked', {
          actorType: 'agent', actorId: agentId, taskId: task.id,
          title: result.summary.slice(0, 120),
          summary: report?.headline,
          metadata: {
            runId,
            originAgentId: report?.origin?.agentId,
            shortfallKind: report?.origin?.shortfall?.kind,
            selfClearing: report?.selfClearing,
            nextAction: report?.nextAction || result.nextRecommendedAction,
          },
        })
        return blocked
      }
      case 'waiting_for_approval':
        return this.store.updateTaskStatus(task.id, 'waiting_for_approval', { statusMessage: result.summary })
      case 'failed':
      default:
        return this.store.updateTaskStatus(task.id, 'failed', {
          statusMessage: result.summary,
          error: { message: result.summary, recoverable: true },
        })
    }
  }

  // ── Approvals ──────────────────────────────────────────────────────────────

  async requestApproval(input: {
    title: string
    description: string
    requestedByAgentId: string
    relatedTaskId?: string
    actionType: ApprovalActionType
    riskLevel: RiskLevel
    proposedAction: Record<string, unknown>
    reasonRequired: string
    evidenceRefs?: string[]
    risks?: string[]
    expectedOutcome?: string
    expiresAt?: string
    /**
     * Bind the approval to a hash the caller computed.
     *
     * Default is a hash of the whole `proposedAction`, which is right when the
     * proposal IS the action. It is wrong when the caller binds over a specific
     * named field list — Poschi delivery hashes ten named fields and
     * deliberately excludes the Drive link, which cannot exist yet. Hashing the
     * whole object there would produce a fingerprint the delivery gates could
     * never match, so every send would be refused as "changed after approval"
     * however untouched it was.
     */
    actionFingerprint?: string
  }): Promise<ApprovalRequest> {
    const approval = this.store.createApproval({
      title: input.title,
      description: input.description,
      requestedByAgentId: input.requestedByAgentId,
      relatedTaskId: input.relatedTaskId,
      relatedGoalIds: input.relatedTaskId ? (this.store.getTask(input.relatedTaskId)?.goalIds ?? []) : [],
      actionType: input.actionType,
      riskLevel: input.riskLevel,
      proposedAction: input.proposedAction,
      actionFingerprint: input.actionFingerprint ?? fingerprintAction(input.proposedAction),
      evidenceRefs: input.evidenceRefs ?? [],
      expectedOutcome: input.expectedOutcome,
      risks: input.risks ?? [],
      reasonRequired: input.reasonRequired,
      expiresAt: input.expiresAt,
    })
    await this.emit('approval_requested', {
      actorType: 'agent', actorId: input.requestedByAgentId,
      taskId: input.relatedTaskId,
      title: approval.title, summary: approval.reasonRequired,
      metadata: { approvalId: approval.id, riskLevel: approval.riskLevel },
    })
    return approval
  }

  /**
   * Answer an approval and pick the work back up.
   *
   * The fingerprint is re-checked here even though nothing has had a chance to
   * change the action yet, because this is the function that will still be
   * called when something does.
   */
  async resolveApproval(
    approvalId: string,
    decision: 'approved' | 'denied',
    userNote?: string,
  ): Promise<AgentTask | null> {
    const approval = this.store.getApproval(approvalId)
    if (!approval) throw new OrchestratorError(`no approval ${approvalId}`)

    this.store.resolveApproval(approvalId, decision, userNote)

    this.store.appendAudit({
      actorType: 'user', actorId: 'user',
      agentId: approval.requestedByAgentId, taskId: approval.relatedTaskId,
      action: 'approval_decision', target: approval.actionType,
      contextRefs: approval.evidenceRefs, toolsUsed: [],
      approvalDecision: decision === 'approved' ? 'granted' : 'denied',
      result: 'success', retries: 0, memoryCandidateIds: [], graphUpdateIds: [],
    })

    await this.emit(decision === 'approved' ? 'approval_granted' : 'approval_denied', {
      actorType: 'user', actorId: 'user', taskId: approval.relatedTaskId,
      title: approval.title, summary: userNote,
      metadata: { approvalId },
    })

    // A memory promotion is enacted here, after the answer, never before it.
    if (approval.actionType === 'memory_promotion') {
      const candidateId = String(approval.proposedAction.candidateId ?? '')
      const check = approvalStillValid(
        { ...approval, status: 'approved' },
        approval.proposedAction,
      )
      if (decision === 'approved' && candidateId && check.ok) {
        this.store.setMemoryLifecycle(candidateId, 'approved', 'user')
        await this.emit('memory_approved', {
          actorType: 'user', actorId: 'user', taskId: approval.relatedTaskId,
          title: 'Saved to memory', summary: approval.description,
          metadata: { candidateId },
        })
      } else if (candidateId) {
        this.store.setMemoryLifecycle(candidateId, 'rejected')
        await this.emit('memory_rejected', {
          actorType: 'user', actorId: 'user', taskId: approval.relatedTaskId,
          title: 'Not saved', summary: approval.description,
          metadata: { candidateId },
        })
      }
    }

    // An approved experiment becomes active; a declined one is cancelled. The
    // record either way keeps its failure criteria, which is the part that
    // would otherwise be lost the moment the prompt closed.
    if (approval.actionType === 'experiment_execution') {
      const draft = (approval.proposedAction as any)?.experiment
      if (draft?.title) {
        this.store.raw()
          .prepare('UPDATE flow_experiments SET status = ?, updated_at = ? WHERE title = ?')
          .run(decision === 'approved' ? 'active' : 'cancelled', nowIso(), draft.title)
        if (decision === 'approved') {
          await this.emit('experiment_completed', {
            actorType: 'user', actorId: 'user', taskId: approval.relatedTaskId,
            title: `Approved: ${draft.title}`,
            summary: 'The experiment may now run. Its result is recorded when it does.',
          })
        }
      }
    }

    if (!approval.relatedTaskId) return null
    const task = this.store.getTask(approval.relatedTaskId)
    if (!task || task.status !== 'waiting_for_approval') return task ?? null

    if (decision === 'denied') {
      // Denial settles the task rather than failing it: nothing went wrong, the
      // user said no. Blocked keeps it recoverable if they change their mind.
      return this.store.updateTaskStatus(task.id, 'blocked', {
        statusMessage: `not approved${userNote ? `: ${userNote}` : ''}`,
      })
    }

    // Approved — mark the waiting step done and let the next call advance.
    if (task.currentStepId) {
      this.store.updateStep(task.currentStepId, { status: 'completed', taskId: task.id })
    }
    const resumed = this.store.updateTaskStatus(task.id, 'running', { approvalRequestId: undefined })
    const plan = task.planId ? this.store.getPlan(task.planId) : null
    if (plan && planIsComplete(plan)) return this.completeTask(task.id, { planCompleted: true })
    return resumed
  }

  // ── Lifecycle ──────────────────────────────────────────────────────────────

  async completeTask(taskId: string, outputs: Record<string, unknown> = {}): Promise<AgentTask> {
    const task = this.store.getTask(taskId)
    if (!task) throw new OrchestratorError(`no task ${taskId}`)
    if (isTerminal(task.status)) return task

    const done = this.store.updateTaskStatus(taskId, 'completed', {
      outputs: { ...(task.outputs ?? {}), ...outputs },
      progress: 1,
    })
    if (task.planId) this.store.revisePlan(task.planId, 'completed', 'completed')
    await this.emit('task_completed', {
      actorType: 'system', actorId: 'flow-orchestrator', taskId,
      title: task.title, summary: task.statusMessage,
    })

    await this.recordOutcomeAndLesson(done)
    return done
  }

  /**
   * Close the learning chain: what was expected, what happened, what it teaches.
   *
   * Recorded when the work finishes rather than when an experiment is approved,
   * because approving an experiment is not a result — the experiment has not
   * run. Writing an outcome at approval time would be recording a finding the
   * system does not have.
   *
   * The lesson is always a `candidate` with a count of one. That is the same
   * discipline the trading scorecard applies to strategy promotion: a single
   * result is an anecdote, and a system that turns one into a rule will keep
   * doing so. `lessonIsSupported` is what eventually promotes it, once more
   * outcomes agree.
   */
  private async recordOutcomeAndLesson(task: AgentTask): Promise<void> {
    // A task whose records were invalidated teaches nothing about the world.
    // An outcome drawn from it would be a finding about a defect wearing the
    // clothes of a finding about the subject, and downstream there is no way
    // to tell those apart — `lessonIsSupported` counts outcomes, it does not
    // ask where they came from.
    if (!mayLearnFrom(task)) {
      await this.emit('task_cancelled', {
        actorType: 'system', actorId: 'flow-orchestrator', taskId: task.id,
        title: 'No lesson drawn',
        summary: `Records superseded as ${task.supersession!.code} — nothing is learned from this run.`,
        metadata: { supersession: task.supersession },
      })
      return
    }

    const plan = task.planId ? this.store.getPlan(task.planId) : null
    const evidence = this.store.listEvidence({ taskId: task.id })
    const runs = this.store.listRuns({ taskId: task.id })
    const outputs = (task.outputs ?? {}) as Record<string, any>

    const expected = plan?.expectedOutcome
    const actual = task.statusMessage
      ?? `${runs.length} agent run(s), ${evidence.length} evidence record(s).`

    // Compared against the plan's own stated expectation where there is one, so
    // the verdict is a judgement about this work rather than a mood.
    const verdict = plan
      ? (plan.steps.every((st) => st.status === 'completed') ? 'as_expected' : 'worse_than_expected')
      : 'inconclusive'

    const outcome = this.store.createOutcome({
      taskId: task.id,
      summary: `"${task.title}" finished: ${actual}`.slice(0, 400),
      expected,
      actual,
      verdict,
      measurements: [
        { name: 'evidence records', value: evidence.length },
        { name: 'agent runs', value: runs.length },
        { name: 'attempts', value: task.attempts },
      ],
      goalIds: task.goalIds,
    })
    await this.emit('outcome_recorded', {
      actorType: 'system', actorId: 'flow-orchestrator', taskId: task.id,
      title: outcome.summary.slice(0, 120), summary: `verdict: ${verdict}`,
      metadata: { outcomeId: outcome.id },
    })

    // What the run appears to teach, stated at the confidence one run earns.
    const statement = outputs.hypothesis
      ? `On "${task.title}": ${String(outputs.hypothesis).slice(0, 200)}`
      : `"${task.title}" produced ${evidence.length} evidence record(s) across ${runs.length} run(s).`

    const lesson = this.store.createLesson({
      statement,
      outcomeIds: [outcome.id],
      evidenceRefs: evidence.map((e) => e.id),
      // Deliberately low. One outcome cannot earn more, whatever it showed.
      confidence: Math.min(0.4, Number(outputs.confidence ?? 0.3)),
      supportingOutcomeCount: 1,
      goalIds: task.goalIds,
      relatedEntityIds: task.relatedEntityIds,
      status: 'candidate',
    })
    await this.emit('lesson_created', {
      actorType: 'system', actorId: 'flow-orchestrator', taskId: task.id,
      title: statement.slice(0, 120),
      summary: 'From a single outcome — held as a candidate, not a rule.',
      metadata: { lessonId: lesson.id, outcomeId: outcome.id },
    })
  }

  async cancelTask(taskId: string, reason: string): Promise<AgentTask> {
    const task = this.store.getTask(taskId)
    if (!task) throw new OrchestratorError(`no task ${taskId}`)
    if (isTerminal(task.status)) return task
    const cancelled = this.store.updateTaskStatus(taskId, 'cancelled', { statusMessage: reason })
    await this.emit('task_cancelled', {
      actorType: 'user', actorId: 'user', taskId, title: task.title, summary: reason,
    })
    return cancelled
  }

  /**
   * Set a task aside without pretending it never happened.
   *
   * Cancelling records that work stopped. This records *why*, in a form the
   * learning chain can read: nine tasks are blocked here on evidence gathered
   * by a search that was querying the agent's own instructions, and the
   * difference between "we decided not to finish this" and "what this produced
   * is unsound" is the whole question for everything downstream.
   *
   * Nothing is deleted. The task, its runs, its evidence and its audit trail
   * stay exactly as they were — a record of what the system did while it was
   * broken is worth keeping, and erasing it would make the same bug harder to
   * recognise next time. What changes is that the records are marked unusable
   * and anything already derived from them is withdrawn.
   */
  async supersedeTask(
    taskId: string,
    input: { code: SupersessionCode; detail: string; replacementTaskId?: string },
  ): Promise<{ task: AgentTask; withdrawnCandidates: number; supersededLessons: number }> {
    const task = this.store.getTask(taskId)
    if (!task) throw new OrchestratorError(`no task ${taskId}`)
    if (task.supersession) return { task, withdrawnCandidates: 0, supersededLessons: 0 }

    const invalidatesRecords = supersessionInvalidatesRecords(input.code)
    const supersession: TaskSupersession = {
      code: input.code,
      detail: input.detail,
      invalidatesRecords,
      supersededAt: nowIso(),
      replacementTaskId: input.replacementTaskId,
    }

    // A task still in flight is stopped first; one already finished keeps the
    // status it ended with, because superseding is a judgement about the work
    // and not a new outcome for it.
    const next = isTerminal(task.status)
      ? this.store.patchTask(taskId, { supersession })
      : this.store.updateTaskStatus(taskId, 'cancelled', {
          supersession,
          statusMessage: `Superseded (${input.code}): ${input.detail}`.slice(0, 400),
        })

    // Withdraw what was already derived. Stopping future derivation is not
    // enough on its own: a candidate from an invalidated run still reaches the
    // user asking for approval, and a lesson from one is already being counted
    // toward promotion.
    let withdrawnCandidates = 0
    let supersededLessons = 0
    if (invalidatesRecords) {
      for (const c of this.store.listMemoryCandidates({ limit: 500 })) {
        if (c.taskId !== taskId) continue
        if (c.lifecycle !== 'candidate') continue
        this.store.setMemoryLifecycle(c.id, 'rejected', 'policy')
        withdrawnCandidates++
      }

      // A lesson reaches back to its task through the outcomes it rests on.
      // Retired only when *every* supporting outcome came from invalidated
      // work — a lesson that also rests on sound outcomes is weakened, not
      // false, and silently deleting it would lose the sound half.
      const invalidOutcomeIds = new Set(
        this.store.listOutcomes(500).filter((o) => o.taskId === taskId).map((o) => o.id),
      )
      if (invalidOutcomeIds.size > 0) {
        for (const lesson of this.store.listLessons(500)) {
          if (lesson.status === 'superseded' || lesson.status === 'rejected') continue
          if (lesson.outcomeIds.length === 0) continue
          if (!lesson.outcomeIds.every((id) => invalidOutcomeIds.has(id))) continue
          this.store.setLessonStatus(lesson.id, 'superseded')
          supersededLessons++
        }
      }
    }

    this.store.appendAudit({
      actorType: 'user', actorId: 'user', taskId,
      action: 'task_superseded', contextRefs: [], toolsUsed: [],
      result: 'success',
      retries: task.attempts, memoryCandidateIds: [], graphUpdateIds: [],
    })
    await this.emit('task_cancelled', {
      actorType: 'user', actorId: 'user', taskId, title: task.title,
      summary: `Superseded (${input.code}): ${input.detail}`,
      metadata: {
        supersession,
        withdrawnCandidates,
        supersededLessons,
        // Named so the event log says plainly that nothing may be learned here.
        recordsUsable: !invalidatesRecords,
      },
    })
    return { task: next, withdrawnCandidates, supersededLessons }
  }

  /**
   * Retry a failed task, if retrying could plausibly help.
   *
   * Refused for an unrecoverable error or past the attempt ceiling. Retrying a
   * permission denial forever is not persistence, it is a loop.
   */
  async retryTask(taskId: string): Promise<AgentTask> {
    const task = this.store.getTask(taskId)
    if (!task) throw new OrchestratorError(`no task ${taskId}`)
    if (task.status !== 'failed') return task
    if (task.error && !task.error.recoverable) {
      throw new OrchestratorError(`task ${taskId} failed unrecoverably: ${task.error.message}`)
    }
    if (task.attempts >= MAX_ATTEMPTS) {
      throw new OrchestratorError(`task ${taskId} has already been attempted ${task.attempts} times`)
    }
    return this.store.updateTaskStatus(taskId, 'queued', { statusMessage: 'retrying' })
  }

  /**
   * Rebuild a plan when the situation changed.
   *
   * Only reached deliberately. The reason is recorded on the old plan before
   * the new one replaces it, so the history reads as a sequence of decisions
   * rather than a plan that silently became a different plan.
   */
  async replan(taskId: string, reason: string): Promise<AgentTask> {
    const task = this.store.getTask(taskId)
    if (!task) throw new OrchestratorError(`no task ${taskId}`)
    if (isTerminal(task.status)) return task
    if (task.planId) this.store.revisePlan(task.planId, `superseded: ${reason}`, 'cancelled')

    await this.emit('plan_updated', {
      actorType: 'system', actorId: 'flow-orchestrator', taskId,
      title: 'Replanned', summary: reason,
    })

    const reset = this.store.updateTaskStatus(taskId, 'queued', { planId: undefined, currentStepId: undefined })
    return this.planTask(reset)
  }

  /**
   * Bring tasks left mid-flight by a crash back to a truthful state.
   *
   * Run on boot. A task stuck in `running` from a process that no longer exists
   * is not running, and leaving it that way makes the system look busy forever.
   */
  async recoverStrandedTasks(): Promise<number> {
    const stranded = this.store.findStrandedTasks()
    for (const task of stranded) {
      this.store.updateTaskStatus(task.id, 'failed', {
        statusMessage: 'interrupted — the daemon restarted while this was running',
        error: { message: 'daemon restarted mid-task', recoverable: true },
      })
      await this.emit('task_failed', {
        actorType: 'system', actorId: 'flow-orchestrator', taskId: task.id,
        title: 'Interrupted by a restart',
        summary: 'left running when the daemon stopped; marked failed so it can be retried',
      })
    }
    return stranded.length
  }

  // ── Reading back ───────────────────────────────────────────────────────────

  /** Everything that happened to a task, oldest first — what the detail view
   *  renders. */
  getTaskTimeline(taskId: string) {
    return {
      task: this.store.getTask(taskId),
      plan: (() => {
        const t = this.store.getTask(taskId)
        return t?.planId ? this.store.getPlan(t.planId) : null
      })(),
      runs: this.store.listRuns({ taskId }),
      events: this.store.listEvents({ taskId, limit: 200 }).reverse(),
      audit: this.store.listAudit({ taskId, limit: 200 }),
      evidence: this.store.listEvidence({ taskId }),
      approvals: this.store.listApprovals({ limit: 200 }).filter((a) => a.relatedTaskId === taskId),
      children: this.store.listTasks({ limit: 500 }).filter((t) => t.parentTaskId === taskId),
    }
  }

  /**
   * Why a task stopped, and where the chain actually broke.
   *
   * Reads records only — runs and the task — so calling it is free of side
   * effects and safe from anywhere, including inside the blocked branch that
   * emits the event.
   */
  blockageReport(taskId: string): BlockageReport | null {
    const task = this.store.getTask(taskId)
    if (!task) return null
    return explainBlockage(
      { id: task.id, title: task.title, status: task.status, statusMessage: task.statusMessage },
      // Reversed to oldest-first, which `chainOf` requires. `listRuns` returns
      // newest-first and breaks same-millisecond ties on rowid; reversing keeps
      // that ordering intact, and two runs started in the same millisecond is
      // the normal case rather than an edge one.
      this.store.listRuns({ taskId, limit: 200 }).reverse(),
      // Display names, so the report reads "Flow Research" rather than
      // "flow-research" in a sentence meant for a person.
      (id) => this.agents.get(id)?.definition.name ?? id,
    )
  }

  /**
   * What the user should do next.
   *
   * Ordered by what actually blocks progress: a pending approval stops work
   * dead, so it outranks a failure, which outranks work merely waiting to run.
   */
  determineNextAction(): { action: string; taskId?: string; approvalId?: string } {
    const pending = this.store.listApprovals({ status: 'pending', limit: 1 })[0]
    if (pending) {
      return { action: `Answer: ${pending.title}`, taskId: pending.relatedTaskId, approvalId: pending.id }
    }
    const failed = this.store.listTasks({ status: ['failed'], limit: 1 })[0]
    if (failed) return { action: `Review the failure on "${failed.title}"`, taskId: failed.id }

    const blocked = this.store.listTasks({ status: ['blocked'], limit: 1 })[0]
    if (blocked) {
      // The shortfall's own `needed` where one was recorded: it names what would
      // move the task, where the status message only names what stopped it.
      const report = this.blockageReport(blocked.id)
      const what = report?.nextAction || blocked.statusMessage || ''
      return { action: `Unblock "${blocked.title}": ${what}`.trim(), taskId: blocked.id }
    }

    const queued = this.store.listTasks({ status: ['queued'], limit: 1 })[0]
    if (queued) return { action: `Run "${queued.title}"`, taskId: queued.id }

    return { action: 'Nothing is waiting.' }
  }

  private emit(
    type: FlowEventType,
    rest: Omit<Parameters<FlowEventBus['emit']>[0], 'type'>,
  ) {
    return this.bus.emit({ type, ...rest })
  }
}
