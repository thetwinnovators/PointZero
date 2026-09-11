// Persistence and the guarantees that make it trustworthy.
//
// Written against a real SQLite file rather than a mock, because the things
// worth testing here are the ones a mock would paper over: that the schema
// accepts what the contracts produce, that JSON columns survive a round trip,
// that append-only tables really are append-only, and that an illegal status
// move is refused at the write rather than at the call site that forgot.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FlowOsStore, IllegalTransitionError, RecordNotFoundError } from '../flowOsStore.js'
import { FlowEventBus, MAX_EMIT_DEPTH } from '../../events/eventBus.js'
import { fingerprintAction, readySteps } from '../../contracts/index.js'

describe('FlowOsStore', () => {
  let dir: string
  let store: FlowOsStore

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'flowos-'))
    store = new FlowOsStore(join(dir, 'flow-os.db'))
  })
  afterEach(() => {
    try { store.close() } catch { /* already closed */ }
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* windows lock */ }
  })

  const task = (over: Record<string, any> = {}) =>
    store.createTask({ title: 'T', type: 'research', objective: 'find out', requestedBy: 'user', ...over })

  // ── Goals ──────────────────────────────────────────────────────────────────

  describe('goals', () => {
    it('round-trips a goal including its list column', () => {
      const g = store.createGoal({
        title: 'Increase monthly income', area: 'income', status: 'active',
        priority: 'high', linkedEntityIds: ['node_a', 'node_b'],
        targetMetric: 'monthly revenue', targetValue: 5000, currentValue: 1200, unit: 'GBP',
      })
      const read = store.getGoal(g.id)!
      expect(read.title).toBe('Increase monthly income')
      expect(read.linkedEntityIds).toEqual(['node_a', 'node_b'])
      expect(read.targetValue).toBe(5000)
    })

    it('keeps an optional numeric field absent rather than turning it into zero', () => {
      const g = store.createGoal({
        title: 'Ship v2', area: 'product', status: 'active', priority: 'medium', linkedEntityIds: [],
      })
      const read = store.getGoal(g.id)!
      expect(read.targetValue).toBeUndefined()
      expect(read.currentValue).toBeUndefined()
    })

    it('filters by status', () => {
      store.createGoal({ title: 'A', area: 'income', status: 'active', priority: 'low', linkedEntityIds: [] })
      store.createGoal({ title: 'B', area: 'income', status: 'archived', priority: 'low', linkedEntityIds: [] })
      expect(store.listGoals({ status: 'active' }).map((g) => g.title)).toEqual(['A'])
    })

    it('refuses to update a goal that does not exist', () => {
      expect(() => store.updateGoal('goal_missing', { title: 'x' })).toThrow(RecordNotFoundError)
    })
  })

  // ── Tasks ──────────────────────────────────────────────────────────────────

  describe('tasks', () => {
    it('round-trips inputs and list columns', () => {
      const t = task({ inputs: { query: 'agentic ai', depth: 2 }, goalIds: ['goal_1'] })
      const read = store.getTask(t.id)!
      expect(read.inputs).toEqual({ query: 'agentic ai', depth: 2 })
      expect(read.goalIds).toEqual(['goal_1'])
    })

    it('derives children from parent pointers, so the two cannot disagree', () => {
      const parent = task({ title: 'parent' })
      task({ title: 'child 1', parentTaskId: parent.id })
      task({ title: 'child 2', parentTaskId: parent.id })
      expect(store.getTask(parent.id)!.childTaskIds).toHaveLength(2)
    })

    it('refuses an illegal transition at the write', () => {
      const t = task()
      store.updateTaskStatus(t.id, 'running')
      store.updateTaskStatus(t.id, 'completed')
      expect(() => store.updateTaskStatus(t.id, 'running')).toThrow(IllegalTransitionError)
    })

    it('names both ends of the refused transition', () => {
      const t = task()
      store.updateTaskStatus(t.id, 'cancelled')
      expect(() => store.updateTaskStatus(t.id, 'running')).toThrow(/from cancelled to running/)
    })

    it('allows a no-op restatement of the current status', () => {
      const t = task()
      store.updateTaskStatus(t.id, 'running')
      expect(() => store.updateTaskStatus(t.id, 'running', { progress: 0.5 })).not.toThrow()
      expect(store.getTask(t.id)!.progress).toBe(0.5)
    })

    it('stamps startedAt once and does not move it on a later restatement', () => {
      const t = task()
      const first = store.updateTaskStatus(t.id, 'running').startedAt
      const again = store.updateTaskStatus(t.id, 'running', { progress: 0.2 }).startedAt
      expect(first).toBeTruthy()
      expect(again).toBe(first)
    })

    // The count is what stops an infinite retry.
    it('counts an attempt each time work actually starts', () => {
      const t = task()
      store.updateTaskStatus(t.id, 'running')
      expect(store.getTask(t.id)!.attempts).toBe(1)
      store.updateTaskStatus(t.id, 'failed')
      store.updateTaskStatus(t.id, 'queued')
      store.updateTaskStatus(t.id, 'running')
      expect(store.getTask(t.id)!.attempts).toBe(2)
    })

    it('stamps completedAt on every settled status, including failure', () => {
      for (const s of ['completed', 'failed', 'cancelled'] as const) {
        const t = task()
        store.updateTaskStatus(t.id, 'running')
        expect(store.updateTaskStatus(t.id, s).completedAt, s).toBeTruthy()
      }
    })

    it('stores a structured error rather than a string', () => {
      const t = task()
      store.updateTaskStatus(t.id, 'running')
      store.updateTaskStatus(t.id, 'failed', { error: { message: 'tool refused', recoverable: false } })
      expect(store.getTask(t.id)!.error).toEqual({ message: 'tool refused', recoverable: false })
    })

    // "A task must never remain indefinitely in running because an exception
    // occurred" — the daemon cannot know that from inside the crash, so the
    // sweep happens on the way back up.
    it('finds tasks left mid-flight by a crash', () => {
      const running = task({ title: 'was running' })
      store.updateTaskStatus(running.id, 'running')
      const queued = task({ title: 'never started' })
      store.updateTaskStatus(queued.id, 'planning')
      const done = task({ title: 'finished' })
      store.updateTaskStatus(done.id, 'running')
      store.updateTaskStatus(done.id, 'completed')

      const stranded = store.findStrandedTasks().map((t) => t.title)
      expect(stranded).toContain('was running')
      expect(stranded).toContain('never started')
      expect(stranded).not.toContain('finished')
    })

    it('filters by status and by agent', () => {
      const a = task({ assignedAgentId: 'flow-research' })
      store.updateTaskStatus(a.id, 'running')
      task({ assignedAgentId: 'venture-flow' })
      expect(store.listTasks({ status: 'running' })).toHaveLength(1)
      expect(store.listTasks({ agentId: 'venture-flow' })).toHaveLength(1)
    })
  })

  // ── Plans ──────────────────────────────────────────────────────────────────

  describe('plans', () => {
    const makePlan = () => store.createPlan(
      {
        objective: 'Evaluate an income opportunity',
        goalIds: ['goal_1'], constraints: ['no spending'], requiredApprovals: [], status: 'active',
      },
      [
        { order: 1, objective: 'gather evidence', requiredToolIds: ['web_research'], dependsOnStepIds: [], completionCriteria: ['3 sources'], status: 'pending' },
        { order: 2, objective: 'form hypothesis', requiredToolIds: [], dependsOnStepIds: [], completionCriteria: [], status: 'pending' },
      ],
    )

    it('writes a plan and its steps together', () => {
      const plan = makePlan()
      const read = store.getPlan(plan.id)!
      expect(read.steps).toHaveLength(2)
      expect(read.steps[0]!.requiredToolIds).toEqual(['web_research'])
      expect(read.constraints).toEqual(['no spending'])
    })

    it('returns steps in plan order', () => {
      const plan = store.createPlan(
        { objective: 'o', goalIds: [], constraints: [], requiredApprovals: [], status: 'active' },
        [
          { order: 2, objective: 'second', requiredToolIds: [], dependsOnStepIds: [], completionCriteria: [], status: 'pending' },
          { order: 1, objective: 'first', requiredToolIds: [], dependsOnStepIds: [], completionCriteria: [], status: 'pending' },
        ],
      )
      expect(store.getPlan(plan.id)!.steps.map((s) => s.objective)).toEqual(['first', 'second'])
    })

    it('feeds readySteps, so dependency gating works off stored state', () => {
      const plan = makePlan()
      const [first, second] = store.getPlan(plan.id)!.steps
      store.updateStep(second!.id, { dependsOnStepIds: [first!.id] })
      expect(readySteps(store.getPlan(plan.id)!).map((s) => s.id)).toEqual([first!.id])
      store.updateStep(first!.id, { status: 'completed' })
      expect(readySteps(store.getPlan(plan.id)!).map((s) => s.id)).toEqual([second!.id])
    })

    // An unexplained revision is indistinguishable from the system losing
    // track of what it was doing.
    it('records why a plan changed', () => {
      const plan = makePlan()
      store.revisePlan(plan.id, 'critic asked for another source')
      const read = store.getPlan(plan.id)!
      expect(read.revisions).toHaveLength(1)
      expect(read.revisions[0]!.reason).toMatch(/another source/)
      expect(read.revisions[0]!.at).toBeTruthy()
    })

    it('accumulates revisions rather than replacing them', () => {
      const plan = makePlan()
      store.revisePlan(plan.id, 'first')
      store.revisePlan(plan.id, 'second')
      expect(store.getPlan(plan.id)!.revisions.map((r) => r.reason)).toEqual(['first', 'second'])
    })

    it('refuses to revise a plan that does not exist', () => {
      expect(() => store.revisePlan('plan_nope', 'x')).toThrow(RecordNotFoundError)
    })
  })

  // ── Approvals ──────────────────────────────────────────────────────────────

  describe('approvals', () => {
    const action = { kind: 'send_email', to: 'someone@example.com' }
    const make = (over: Record<string, any> = {}) => store.createApproval({
      title: 'Send an email', description: 'reach out',
      requestedByAgentId: 'venture-flow', relatedGoalIds: [],
      actionType: 'external_communication', riskLevel: 'high',
      proposedAction: action, actionFingerprint: fingerprintAction(action),
      evidenceRefs: [], risks: ['it is public'],
      reasonRequired: 'external communication always needs approval',
      ...over,
    })

    it('starts pending and round-trips the proposed action', () => {
      const a = make()
      const read = store.getApproval(a.id)!
      expect(read.status).toBe('pending')
      expect(read.proposedAction).toEqual(action)
      expect(read.actionFingerprint).toBe(fingerprintAction(action))
    })

    it('resolves a pending request', () => {
      const a = make()
      const r = store.resolveApproval(a.id, 'approved', 'go ahead')
      expect(r.status).toBe('approved')
      expect(store.getApproval(a.id)!.userNote).toBe('go ahead')
    })

    // Re-resolving would let a denial be quietly overturned.
    it('refuses to resolve an already-resolved request', () => {
      const a = make()
      store.resolveApproval(a.id, 'denied')
      expect(() => store.resolveApproval(a.id, 'approved')).toThrow(IllegalTransitionError)
      expect(store.getApproval(a.id)!.status).toBe('denied')
    })

    // A request that sits pending forever is an action silently never taken.
    it('expires stale pending requests and leaves fresh ones alone', () => {
      const stale = make({ expiresAt: '2020-01-01T00:00:00Z' })
      const fresh = make({ expiresAt: '2999-01-01T00:00:00Z' })
      const none = make()
      expect(store.expireStaleApprovals(new Date('2026-01-01T00:00:00Z'))).toBe(1)
      expect(store.getApproval(stale.id)!.status).toBe('expired')
      expect(store.getApproval(fresh.id)!.status).toBe('pending')
      expect(store.getApproval(none.id)!.status).toBe('pending')
    })

    it('does not re-expire something already resolved', () => {
      const a = make({ expiresAt: '2020-01-01T00:00:00Z' })
      store.resolveApproval(a.id, 'approved')
      expect(store.expireStaleApprovals(new Date('2026-01-01T00:00:00Z'))).toBe(0)
      expect(store.getApproval(a.id)!.status).toBe('approved')
    })

    it('lists the pending queue', () => {
      make(); make()
      const a = make()
      store.resolveApproval(a.id, 'approved')
      expect(store.listApprovals({ status: 'pending' })).toHaveLength(2)
    })
  })

  // ── Append-only tables ─────────────────────────────────────────────────────

  describe('events and audit are records, not caches', () => {
    it('exposes no way to change an event once written', () => {
      // Not a style check: the absence of these methods is the guarantee.
      expect((store as any).updateEvent).toBeUndefined()
      expect((store as any).deleteEvent).toBeUndefined()
      expect((store as any).updateAudit).toBeUndefined()
      expect((store as any).deleteAudit).toBeUndefined()
    })

    it('assigns the id and timestamp itself, so an emitter cannot backdate', () => {
      const e = store.appendEvent({
        type: 'task_created', actorType: 'system', actorId: 'orchestrator',
        title: 'created', createdAt: '1999-01-01T00:00:00Z', id: 'evt_forged',
      } as any)
      expect(e.id).not.toBe('evt_forged')
      expect(e.createdAt).not.toBe('1999-01-01T00:00:00Z')
    })

    // An event is permanent, so a secret that reaches the table cannot be
    // taken back out.
    it('redacts secrets out of event metadata on the way in', () => {
      store.appendEvent({
        type: 'tool_called', actorType: 'agent', actorId: 'flow-research',
        title: 'called a tool', metadata: { apiKey: 'sk-live-1', query: 'moats' },
      })
      const [read] = store.listEvents({ types: ['tool_called'] })
      expect((read!.metadata as any).apiKey).toBe('[redacted]')
      expect((read!.metadata as any).query).toBe('moats')
    })

    it('filters events by task and by type', () => {
      const t = task()
      store.appendEvent({ type: 'task_created', actorType: 'user', actorId: 'u', title: 'a', taskId: t.id })
      store.appendEvent({ type: 'tool_called', actorType: 'agent', actorId: 'x', title: 'b' })
      expect(store.listEvents({ taskId: t.id })).toHaveLength(1)
      expect(store.listEvents({ types: ['tool_called'] })).toHaveLength(1)
    })

    it('returns events newest first', () => {
      store.appendEvent({ type: 'task_created', actorType: 'user', actorId: 'u', title: 'first' })
      store.appendEvent({ type: 'task_started', actorType: 'user', actorId: 'u', title: 'second' })
      expect(store.listEvents({ limit: 2 }).map((e) => e.title)).toEqual(['second', 'first'])
    })

    it('writes an audit record with its references', () => {
      const t = task()
      store.appendAudit({
        actorType: 'agent', actorId: 'flow-research', agentId: 'flow-research', taskId: t.id,
        action: 'tool_call', target: 'web_research',
        contextRefs: ['evd_1'], toolsUsed: ['web_research'],
        permissionChecked: 'research.read', approvalDecision: 'not_required',
        result: 'success', retries: 0, memoryCandidateIds: [], graphUpdateIds: [],
      })
      const [rec] = store.listAudit({ taskId: t.id })
      expect(rec!.toolsUsed).toEqual(['web_research'])
      expect(rec!.approvalDecision).toBe('not_required')
    })
  })

  // ── Agent runs and learning records ────────────────────────────────────────

  describe('agent runs', () => {
    it('records a run from start to finish', () => {
      const t = task()
      const run = store.startRun({
        agentId: 'flow-research', taskId: t.id, toolsUsed: [], permissionChecks: [],
        inputSummary: 'find evidence',
      })
      store.finishRun(run.id, {
        status: 'completed', toolsUsed: ['web_research'],
        permissionChecks: ['research.read'], outputSummary: '4 evidence records',
      })
      const [read] = store.listRuns({ taskId: t.id })
      expect(read!.status).toBe('completed')
      expect(read!.toolsUsed).toEqual(['web_research'])
      expect(read!.completedAt).toBeTruthy()
    })

    it('records a failed run with its error', () => {
      const t = task()
      const run = store.startRun({ agentId: 'a', taskId: t.id, toolsUsed: [], permissionChecks: [] })
      store.finishRun(run.id, { status: 'failed', error: 'every engine refused' })
      expect(store.listRuns({ taskId: t.id })[0]!.error).toMatch(/every engine refused/)
    })
  })

  describe('learning records', () => {
    it('stores evidence with its provenance', () => {
      const e = store.createEvidence({
        claim: 'bootstrapped SaaS reaches profit sooner', stance: 'supports', kind: 'web_source',
        sourceRef: 'https://example.com/a', reliability: 0.7,
        relatedEntityIds: [], goalIds: ['goal_1'],
      })
      expect(store.listEvidence()[0]!.id).toBe(e.id)
      expect(store.listEvidence()[0]!.sourceRef).toBe('https://example.com/a')
    })

    it('stores an outcome with its measurements', () => {
      store.createOutcome({
        summary: 'landing page test', actual: '3 signups', verdict: 'worse_than_expected',
        expected: '20 signups',
        measurements: [{ name: 'signups', value: 3 }], goalIds: [],
      })
      expect(store.listOutcomes()[0]!.measurements).toEqual([{ name: 'signups', value: 3 }])
    })

    it('keeps a lesson separate from its supporting count', () => {
      store.createLesson({
        statement: 'cold outreach converts poorly here',
        outcomeIds: ['out_1'], evidenceRefs: [], confidence: 0.4,
        supportingOutcomeCount: 1, goalIds: [], relatedEntityIds: [], status: 'candidate',
      })
      const l = store.listLessons()[0]!
      expect(l.supportingOutcomeCount).toBe(1)
      expect(l.status).toBe('candidate')
    })

    it('moves a memory candidate through its lifecycle', () => {
      const m = store.createMemoryCandidate({
        type: 'lesson', statement: 'x', reason: 'because', evidenceRefs: [],
        createdByActor: 'agent', confidence: 0.6, goalIds: [], relatedEntityIds: [],
        decisionIds: [], lifecycle: 'candidate',
      })
      expect(store.listMemoryCandidates({ lifecycle: 'candidate' })).toHaveLength(1)
      store.setMemoryLifecycle(m.id, 'approved', 'user')
      const approved = store.listMemoryCandidates({ lifecycle: 'approved' })[0]!
      expect(approved.approvedBy).toBe('user')
      expect(approved.approvedAt).toBeTruthy()
    })
  })

  // ── Corruption tolerance ───────────────────────────────────────────────────

  // One bad row must not take down every list query that touches the table.
  it('survives a corrupt JSON column instead of throwing', () => {
    const t = task({ goalIds: ['goal_1'] })
    store.raw().prepare('UPDATE os_tasks SET goal_ids_json = ? WHERE id = ?').run('{not json', t.id)
    expect(store.getTask(t.id)!.goalIds).toEqual([])
  })
})

// ── Event bus ────────────────────────────────────────────────────────────────

describe('FlowEventBus', () => {
  let dir: string
  let store: FlowOsStore
  let bus: FlowEventBus
  let errors: Array<{ label: string; err: unknown }>

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'flowbus-'))
    store = new FlowOsStore(join(dir, 'flow-os.db'))
    errors = []
    bus = new FlowEventBus(store, (label, err) => { errors.push({ label, err }) })
  })
  afterEach(() => {
    try { store.close() } catch { /* already closed */ }
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* windows lock */ }
  })

  const ev = (type: any = 'task_created') =>
    ({ type, actorType: 'system' as const, actorId: 'orchestrator', title: 'something happened' })

  it('delivers to a subscriber', async () => {
    const seen: string[] = []
    bus.subscribe({ label: 'watcher', handler: (e) => { seen.push(e.type) } })
    await bus.emit(ev())
    expect(seen).toEqual(['task_created'])
  })

  it('filters by type', async () => {
    const seen: string[] = []
    bus.subscribe({ label: 'only-failures', types: ['task_failed'], handler: (e) => { seen.push(e.type) } })
    await bus.emit(ev('task_created'))
    await bus.emit(ev('task_failed'))
    expect(seen).toEqual(['task_failed'])
  })

  // A subscriber that reads the store must find the event already there.
  it('persists before it notifies', async () => {
    let visibleDuringHandler = 0
    bus.subscribe({
      label: 'reader',
      handler: () => { visibleDuringHandler = store.listEvents({ types: ['task_created'] }).length },
    })
    await bus.emit(ev('task_created'))
    expect(visibleDuringHandler).toBe(1)
  })

  // The state change already happened; failing the emit would misreport it.
  it('does not let a throwing subscriber fail the emit', async () => {
    bus.subscribe({ label: 'bad', handler: () => { throw new Error('boom') } })
    await expect(bus.emit(ev())).resolves.toBeTruthy()
    expect(errors).toHaveLength(1)
    expect(errors[0]!.label).toBe('bad')
  })

  it('still runs the other subscribers after one throws', async () => {
    const seen: string[] = []
    bus.subscribe({ label: 'bad', handler: () => { throw new Error('boom') } })
    bus.subscribe({ label: 'good', handler: () => { seen.push('ran') } })
    await bus.emit(ev())
    expect(seen).toEqual(['ran'])
  })

  it('records the event even when every subscriber throws', async () => {
    bus.subscribe({ label: 'bad', handler: () => { throw new Error('boom') } })
    await bus.emit(ev())
    expect(store.listEvents()).toHaveLength(1)
  })

  it('awaits async subscribers before returning', async () => {
    let done = false
    bus.subscribe({
      label: 'slow',
      handler: async () => { await new Promise((r) => setTimeout(r, 5)); done = true },
    })
    await bus.emit(ev())
    expect(done).toBe(true)
  })

  it('stops subscribing when unsubscribed', async () => {
    const seen: string[] = []
    const off = bus.subscribe({ label: 'temp', handler: () => { seen.push('x') } })
    await bus.emit(ev())
    off()
    await bus.emit(ev())
    expect(seen).toHaveLength(1)
  })

  // A handler emitting into its own subscription is a loop; the guard turns an
  // unbounded recursion into a reported error.
  it('cuts off a subscriber that emits into its own subscription', async () => {
    bus.subscribe({ label: 'loop', handler: async () => { await bus.emit(ev()) } })
    await bus.emit(ev())
    expect(errors.some((e) => String((e.err as Error).message).includes('event depth'))).toBe(true)
    // Bounded, not infinite.
    expect(store.listEvents({ limit: 1000 }).length).toBeLessThanOrEqual(MAX_EMIT_DEPTH + 2)
  })

  it('allows a shallow legitimate cascade', async () => {
    const seen: string[] = []
    bus.subscribe({
      label: 'cascade',
      types: ['task_completed'],
      handler: async () => { seen.push('reacted'); await bus.emit(ev('outcome_recorded')) },
    })
    await bus.emit(ev('task_completed'))
    expect(seen).toEqual(['reacted'])
    expect(errors).toHaveLength(0)
  })
})
