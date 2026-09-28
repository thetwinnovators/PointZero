// daemon/src/core/landscape.ts
//
// One assembled view of the runtime, for the operations landscape.
//
// ── Why one endpoint ─────────────────────────────────────────────────────────
//
// The landscape shows every agent, its current work, its tools, the handoffs
// between agents, pending approvals and recent activity — all at once. Fetching
// those separately means six round trips whose results are from six slightly
// different moments, and a scene assembled from those can show an agent working
// on a task that another response already says finished. One read, one moment.
//
// It also keeps the page cheap: nothing here loads a task's full history, its
// audit trail or its event log. Those are fetched when a drawer opens.

import type { FlowOs } from './bootstrap.js'
import { LEARNING_EVENT_TYPES, isLearningEvent, isFailureEvent, type AgentTask } from './contracts/index.js'
import { computeMetrics, healthSummary } from './observability/metrics.js'
import type { BlockageReport } from './orchestrator/blockage.js'
import { retriesExhausted, RETRYABLE_STATUSES } from './driver/taskDriver.js'

export interface HandoffEdge {
  fromAgentId: string
  toAgentId: string
  /** What passed between them, named for the step that produced it. */
  label: string
  /** True when any task on this route is mid-handoff right now — the upstream
   *  step finished and the downstream one is running. The scene uses this to
   *  decide whether a packet moves, and motion not tied to a real handoff is
   *  the thing the spec forbids most clearly. */
  active: boolean
  /** Every task currently routing through this pair. One route per pair, not
   *  one per task: five tasks sharing a route drew five identical curves, and
   *  the overdraw made a shared route look busier than a private one for
   *  reasons that had nothing to do with the runtime. */
  taskIds: string[]
  /** What opening this route shows — the task actually handing over if there
   *  is one, otherwise the first. */
  primaryTaskId: string
  primaryTaskTitle: string
}

/** How far back the learning counts look.
 *
 *  A day, because that is the unit somebody actually asks in — "what did it
 *  learn today". Long enough that an idle afternoon does not blank the board,
 *  short enough that the number still means something happened. */
export const LEARNING_WINDOW_HOURS = 24

export interface LandscapeAgent {
  id: string
  name: string
  shortName: string
  category: string
  maturity: string
  description: string
  statusMessage?: string
  status: string
  hasImplementation: boolean
  requiredPermissionLevel: string
  readableScopes: string[]
  writableScopes: string[]
  capabilities: string[]

  currentTaskId?: string
  currentTaskTitle?: string
  currentTaskProgress?: number
  currentStep?: { order: number; total: number; objective: string }
  /** The goal the current work serves, resolved so the label can say why. */
  currentGoalTitle?: string

  completedTaskCount: number
  /** The most recent of this agent's run starts and the events it emitted.
   *  Undefined when it has done neither. */
  lastActivityAt?: string
  lastError?: string

  /** Tools this agent may use, with their real state. */
  tools: Array<{
    toolId: string
    label: string
    description: string
    access: string
    actions: string[]
    lastUsedAt?: string
    error?: string
    /** True while this agent has a run in flight that declared the tool. */
    inUse: boolean
  }>

  pendingApprovalIds: string[]
  /** Learning records this agent produced inside the window named by
   *  `system.learningWindowHours`. */
  recentLearningCount: number
}

export interface LandscapeView {
  agents: LandscapeAgent[]
  handoffs: HandoffEdge[]
  approvals: Array<{
    id: string
    title: string
    description: string
    requestedByAgentId: string
    relatedTaskId?: string
    actionType: string
    riskLevel: string
    reasonRequired: string
    expectedOutcome?: string
    risks: string[]
    proposedAction: Record<string, unknown>
    requestedAt: string
  }>
  activity: Array<{
    id: string
    type: string
    actorId: string
    actorType: string
    title: string
    summary?: string
    taskId?: string
    createdAt: string
    kind: 'learning' | 'failure' | 'normal'
  }>
  activeTasks: Array<{
    id: string
    title: string
    objective: string
    status: string
    /** Why the task is in this state. For a blocked or failed task this is the
     *  only place the reason is recorded — the agent snapshot does not carry
     *  one, so a card that does not read this has nothing to say about why an
     *  agent stopped. */
    statusMessage?: string
    assignedAgentId?: string
    goalTitle?: string
    planId?: string
    stepsTotal: number
    stepsDone: number
    progress: number | null
    /**
     * Blocked, and nothing will change without somebody doing something.
     *
     * Distinct from `status === 'blocked'`, and the distinction is the point.
     * A search blocked on a CAPTCHA is paused mid-flight and will resume, so
     * its progress is still a live measurement. A task blocked because the
     * evidence upstream cannot support a hypothesis is not paused — it is
     * finished until someone intervenes, and a progress bar over it claims work
     * is underway that nothing is going to continue.
     *
     * False when a shortfall said the block may clear, and false when nothing
     * said either way: asserting a task is dead on missing information is the
     * failure this whole chain of work exists to remove.
     */
    stalled: boolean
  }>
  system: {
    health: { state: 'healthy' | 'warning' | 'error' | 'unknown'; message: string }
    activeGoal?: { id: string; title: string }
    activeTaskCount: number
    pendingApprovalCount: number
    learningEventCount: number
    /** The window both learning counts are taken over. Stated rather than
     *  assumed, so the page can say what the number means instead of calling
     *  it "recent" and leaving a reader to guess. */
    learningWindowHours: number
    /** Blocked and still waiting on something that could change. Does not
     *  include work held for a decision — see `setAsideCount`. */
    blockedCount: number
    /** Blocked in a way no retry can move, held for a person to decide. Split
     *  out because counting it as blocked left the board reading "warning" for
     *  as long as nobody answered, which is how a number stops being read. */
    setAsideCount: number
    failedCount: number
    driver: { running: boolean; paused: boolean }
    nextAction: { action: string; taskId?: string; approvalId?: string }
    /**
     * Why the blocked task `nextAction` points at actually stopped.
     *
     * Null when nothing is blocked. Served alongside rather than folded into
     * `nextAction` because the two answer different questions: `nextAction` is
     * one line at the top of the screen, and this is the chain behind it —
     * which agent ran short, of what, and whether waiting would help.
     */
    blockage: BlockageReport | null
  }
  /** Server time, so the client can age timestamps without trusting its clock
   *  to agree with the daemon's. */
  now: string
}

/**
 * Which step objective produced what, for handoff labels. Derived from the step
 * text rather than invented, so a renamed plan step renames the label.
 *
 * Order matters, and it is specific-before-general. A review step reads
 * "Review the hypothesis for evidence quality, assumptions and risks" — it
 * mentions both evidence and hypothesis, but what it hands downstream is a
 * review. Testing evidence first labelled every critic handoff "Evidence",
 * which named the input instead of the output.
 */
export function handoffLabel(objective: string): string {
  const t = objective.toLowerCase()
  if (t.includes('review') || t.includes('critiqu') || t.includes('critic')) return 'Review'
  if (t.includes('experiment') || t.includes('validat')) return 'Experiment'
  if (t.includes('hypothes') || t.includes('frame the problem')) return 'Hypothesis'
  if (t.includes('evidence') || t.includes('gather') || t.includes('research')) return 'Evidence'
  return 'Result'
}

export function buildLandscape(os: FlowOs, now: Date = new Date()): LandscapeView {
  const { store, agents, tools, orchestrator, driver } = os

  // ── Two kinds of blocked, worked out once ────────────────────────────────
  //
  // A task waiting on something that could change — an engine suspension
  // lifting, a report being attached — is a live blockage, and the board should
  // say so. A task whose blockage no attempt can change is a question addressed
  // to a person: it is held, not stuck, and the agent holding it is free.
  //
  // Counting them together held FlowAgent at "warning" indefinitely. Measured
  // here: six blocked, four of which no retry could move — one on its fiftieth
  // attempt, another on its fortieth, both against conditions retrying cannot
  // reach ("the hypothesis is not testable", "no Poschi report is attached").
  // The header said "6 blocked" and would have said it for ever, and a number
  // that never changes is a number people stop reading.
  //
  // Computed here, before anything uses it, and passed to everything that
  // needs it — the agent statuses, the counts and the health message — so they
  // cannot end up disagreeing about which kind a task is. It is the same test
  // each card's own `stalled` flag uses.
  const setAsideIds = new Set(
    store.listTasks({ status: ['blocked'], limit: 200 })
      .filter((t) => orchestrator.blockageReport(t.id)?.selfClearing === false)
      .map((t) => t.id),
  )

  const snapshots = agents.snapshotAll({ setAsideTaskIds: setAsideIds })
  const pending = store.listApprovals({ status: 'pending', limit: 100 })
  const events = store.listEvents({ limit: 60 })

  // ── Learning, over a window somebody can interpret ──
  //
  // These counts used to be taken from the 60 most recent events system-wide,
  // which is not a window at all. The badge decayed without the agent doing
  // anything — another agent gets busy, older events fall out of the slice, and
  // the number drops — and two agents with identical histories showed different
  // numbers depending on how noisy their neighbours were. A reader cannot
  // interpret "within the last 60 things that happened anywhere", and the label
  // said "recent", which reads as time.
  //
  // Queried by type as well as by time, so unrelated traffic cannot crowd the
  // count out. The limit is far above what a day of this produces; the window
  // is what decides the number.
  const learningSince = new Date(now.getTime() - LEARNING_WINDOW_HOURS * 3_600_000).toISOString()
  const learningEvents = store.listEvents({
    types: [...LEARNING_EVENT_TYPES],
    since: learningSince,
    limit: 1000,
  })
  const goals = store.listGoals({ status: 'active' })
  const metrics = computeMetrics(store, snapshots.map((a) => a.id), now)

  const live = store.listTasks({
    status: ['running', 'planning', 'queued', 'waiting_for_approval', 'blocked'],
    limit: 100,
  })

  // Runs still open, so a tool can be shown in use only while one actually is.
  const openRuns = store.listRuns({ limit: 100 }).filter((r) => r.status === 'running')
  const toolsInUse = new Set(openRuns.flatMap((r) => r.permissionChecks ?? []))

  const goalTitle = (t: AgentTask) =>
    t.goalIds.map((id) => store.getGoal(id)?.title).filter(Boolean)[0] as string | undefined

  const landscapeAgents: LandscapeAgent[] = snapshots.map((a) => {
    const current = a.currentTaskId ? store.getTask(a.currentTaskId) : null
    return {
      id: a.id,
      name: a.name,
      shortName: a.shortName,
      category: a.category,
      maturity: a.maturity,
      description: a.description,
      statusMessage: a.statusMessage,
      status: a.status,
      hasImplementation: a.hasImplementation,
      requiredPermissionLevel: a.requiredPermissionLevel,
      readableScopes: a.readableScopes,
      writableScopes: a.writableScopes,
      capabilities: a.capabilities,
      currentTaskId: a.currentTaskId,
      currentTaskTitle: a.currentTaskTitle,
      currentTaskProgress: a.currentTaskProgress,
      currentStep: a.currentStep,
      currentGoalTitle: current ? goalTitle(current) : undefined,
      completedTaskCount: a.completedTaskCount,
      lastActivityAt: a.lastActivityAt,
      lastError: a.lastError,
      tools: tools.accessFor(a.id).map((t) => ({
        ...t,
        // Only while a run of THIS agent declared it. A tool another agent is
        // using must not light up here.
        inUse: toolsInUse.has(t.toolId)
          && openRuns.some((r) => r.agentId === a.id && (r.permissionChecks ?? []).includes(t.toolId)),
      })),
      pendingApprovalIds: pending.filter((p) => p.requestedByAgentId === a.id).map((p) => p.id),
      recentLearningCount: learningEvents.filter((e) => e.actorId === a.id).length,
    }
  })

  // Handoffs come from plan steps, which is where a real sequence between
  // agents is actually recorded. Nothing is inferred from proximity or from
  // which agents happen to be busy.
  //
  // Collapsed to one edge per (from, to, label): five tasks running the same
  // plan shape produced five identical curves stacked on each other, and the
  // stroke that resulted was five times denser for a reason the user could not
  // see and that said nothing about the work.
  const edges = new Map<string, HandoffEdge>()
  for (const task of live) {
    if (!task.planId) continue
    const plan = store.getPlan(task.planId)
    if (!plan) continue
    const ordered = [...plan.steps].sort((a, b) => a.order - b.order)
    for (let i = 0; i < ordered.length - 1; i++) {
      const from = ordered[i]!
      const to = ordered[i + 1]!
      if (!from.assignedAgentId || !to.assignedAgentId) continue
      if (from.assignedAgentId === to.assignedAgentId) continue

      const label = handoffLabel(from.objective)
      // The packet moves only when the handoff is genuinely happening: the
      // upstream step finished and the downstream one is running now.
      const active = from.status === 'completed' && to.status === 'running'
      const key = `${from.assignedAgentId}>${to.assignedAgentId}>${label}`

      const existing = edges.get(key)
      if (!existing) {
        edges.set(key, {
          fromAgentId: from.assignedAgentId,
          toAgentId: to.assignedAgentId,
          label,
          active,
          taskIds: [task.id],
          primaryTaskId: task.id,
          primaryTaskTitle: task.title,
        })
        continue
      }
      existing.taskIds.push(task.id)
      // The first genuinely-handing-over task claims the route, so clicking a
      // live packet opens the task that is moving, not whichever plan the
      // store happened to return first.
      if (active && !existing.active) {
        existing.primaryTaskId = task.id
        existing.primaryTaskTitle = task.title
      }
      existing.active ||= active
    }
  }
  const handoffs: HandoffEdge[] = [...edges.values()]

  // Split with the set worked out at the top, so the counts, the health message
  // and each agent's status all answer from one judgement.
  const blockedAll = live.filter((t) => t.status === 'blocked')
  const blocked = blockedAll.filter((t) => !setAsideIds.has(t.id))
  const setAsideLive = blockedAll.filter((t) => setAsideIds.has(t.id))
  const failedTasks = store.listTasks({ status: ['failed'], limit: 100 })

  // Computed once and reused for the blockage below. Asking twice would let the
  // two disagree if a task changed status between the calls, and the failure
  // would be an explanation attached to the wrong instruction.
  const nextAction = orchestrator.determineNextAction()
  const nextActionBlockedId = nextAction.taskId
    && store.getTask(nextAction.taskId)?.status === 'blocked'
    ? nextAction.taskId
    : null

  const summary = healthSummary(metrics, {
    blocked: blocked.length,
    setAside: setAsideLive.length,
  })

  // Set-aside work is named in the message but does not colour the state. The
  // state answers "is FlowAgent working", and it is: nothing is retrying, no
  // agent is stuck. The message answers "is there anything for me", and it says
  // so in the same breath, so nothing is hidden by the distinction.
  const health: LandscapeView['system']['health'] =
    metrics.tasks.total === 0
      ? { state: 'unknown', message: 'Nothing has run yet.' }
      : failedTasks.length > 0
        ? { state: 'error', message: summary }
        : (blocked.length > 0 || pending.length > 0)
          ? { state: 'warning', message: summary }
          : { state: 'healthy', message: summary }

  return {
    agents: landscapeAgents,
    handoffs,
    approvals: pending.map((p) => ({
      id: p.id,
      title: p.title,
      description: p.description,
      requestedByAgentId: p.requestedByAgentId,
      relatedTaskId: p.relatedTaskId,
      actionType: p.actionType,
      riskLevel: p.riskLevel,
      reasonRequired: p.reasonRequired,
      expectedOutcome: p.expectedOutcome,
      risks: p.risks,
      proposedAction: p.proposedAction,
      requestedAt: p.requestedAt,
    })),
    activity: events.slice(0, 40).map((e) => ({
      id: e.id,
      type: e.type,
      actorId: e.actorId,
      actorType: e.actorType,
      title: e.title,
      summary: e.summary,
      taskId: e.taskId,
      createdAt: e.createdAt,
      kind: isLearningEvent(e.type) ? 'learning' : isFailureEvent(e.type) ? 'failure' : 'normal',
    })),
    activeTasks: live.map((t) => {
      const plan = t.planId ? store.getPlan(t.planId) : null
      const stepsTotal = plan?.steps.length ?? 0
      const stepsDone = plan?.steps.filter((s) => s.status === 'completed' || s.status === 'skipped').length ?? 0
      return {
        id: t.id,
        title: t.title,
        objective: t.objective,
        status: t.status,
        statusMessage: t.statusMessage,
        assignedAgentId: t.assignedAgentId,
        goalTitle: goalTitle(t),
        planId: t.planId,
        stepsTotal,
        stepsDone,
        // Null rather than 0 when there is nothing to measure — the same
        // distinction the progress bar keeps.
        progress: typeof t.progress === 'number'
          ? t.progress
          : stepsTotal > 0 ? stepsDone / stepsTotal : null,
        // Only computed for blocked tasks — for anything else the answer is no
        // by definition, and walking the runs would be work done to learn that.
        stalled: t.status === 'blocked'
          && orchestrator.blockageReport(t.id)?.selfClearing === false,
        // How many goes it has had, and whether the driver has stopped giving
        // it more. Sent as well as the flag because "stopped" is a claim the
        // reader should be able to check: 2 of 2 says why, where a bare
        // "stopped" invites the question this field answers.
        attempts: t.attempts,
        maxAttempts: driver.status().config.maxAttempts,
        // Deliberately NOT folded into `stalled`. That one means no attempt can
        // change the answer; this one means we stopped attempting. The card
        // says different things about them, because a person's options differ:
        // a stalled task wants setting aside, this one might just want another
        // go.
        retriesExhausted: RETRYABLE_STATUSES.includes(t.status)
          && retriesExhausted(t, driver.status().config),
      }
    }),
    system: {
      health,
      activeGoal: goals[0] ? { id: goals[0].id, title: goals[0].title } : undefined,
      activeTaskCount: live.filter((t) => t.status === 'running' || t.status === 'planning').length,
      pendingApprovalCount: pending.length,
      learningEventCount: learningEvents.length,
      learningWindowHours: LEARNING_WINDOW_HOURS,
      blockedCount: blocked.length,
      setAsideCount: setAsideLive.length,
      failedCount: failedTasks.length,
      driver: { running: driver.status().running, paused: driver.status().paused },
      nextAction,
      // The chain behind whatever `nextAction` names, and only when that task
      // is actually blocked — derived from the same computed value rather than
      // by asking again, so the explanation and the instruction can never end
      // up describing two different tasks.
      blockage: nextActionBlockedId ? orchestrator.blockageReport(nextActionBlockedId) : null,
    },
    now: now.toISOString(),
  }
}
