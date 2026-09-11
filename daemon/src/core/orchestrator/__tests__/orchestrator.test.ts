// The orchestrator's job is to coordinate without becoming the thing it
// coordinates, and to let nothing happen that the user did not authorise.
//
// The tests that matter most here are the negative ones. An agent returning
// `memoryCandidates` must not produce durable memory. An agent with
// `canCreateChildTasks: false` must not produce children. An approval that was
// denied must not leave the work looking done. Those are the failures that
// would never throw — they would just quietly be wrong.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FlowOsStore } from '../../store/flowOsStore.js'
import { FlowEventBus } from '../../events/eventBus.js'
import { AgentRegistry } from '../../registry/agentRegistry.js'
import { ToolRegistry } from '../../registry/toolRegistry.js'
import { FlowOrchestrator, MAX_ATTEMPTS } from '../orchestrator.js'
import type {
  AgentDefinition, AgentResult, FlowAgentCapability, ToolDefinition,
} from '../../contracts/index.js'

const definition = (over: Partial<AgentDefinition> = {}): AgentDefinition => ({
  id: 'flow-research', name: 'Flow Research', shortName: 'Research',
  category: 'learning', maturity: 'active',
  description: 'research', capabilities: [],
  readableScopes: ['knowledge'], writableScopes: ['evidence'],
  requiredPermissionLevel: 'recommendation',
  supportsBackgroundExecution: true,
  canCreateChildTasks: true,
  canCreateMemoryCandidates: true,
  canRequestApproval: true,
  toolIds: ['web_research'],
  status: 'available',
  ...over,
})

const capability = (
  result: AgentResult | (() => Promise<AgentResult>),
  handles: (t: any) => boolean = () => true,
  def = definition(),
): FlowAgentCapability => ({
  definition: def,
  canHandle: handles,
  execute: typeof result === 'function' ? result : async () => result,
})

const ok = (over: Partial<AgentResult> = {}): AgentResult => ({
  status: 'completed', summary: 'did the thing', outputs: {}, ...over,
})

const tool = (over: Partial<ToolDefinition> = {}): ToolDefinition => ({
  id: 'web_research', name: 'Web Research', description: 'search',
  category: 'research', status: 'available',
  supportedActions: ['search'], allowedAgentIds: ['flow-research'],
  requiresUserApprovalFor: [], ...over,
})

describe('FlowOrchestrator', () => {
  let dir: string
  let store: FlowOsStore
  let bus: FlowEventBus
  let agents: AgentRegistry
  let tools: ToolRegistry
  let orch: FlowOrchestrator

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'orch-'))
    store = new FlowOsStore(join(dir, 'flow-os.db'))
    bus = new FlowEventBus(store, () => { /* quiet in tests */ })
    agents = new AgentRegistry(store)
    tools = new ToolRegistry()
    tools.register(tool())
    orch = new FlowOrchestrator(store, bus, agents, tools)
  })
  afterEach(() => {
    try { store.close() } catch { /* closed */ }
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* windows lock */ }
  })

  const simple = () => orch.submitRequest({
    title: 'Look something up', objective: 'find out about moats', type: 'lookup',
  })

  // ── Intake ─────────────────────────────────────────────────────────────────

  describe('intake', () => {
    it('creates a task and records that it was created', async () => {
      const t = await simple()
      expect(t.status).toBe('queued')
      expect(store.listEvents({ types: ['task_created'] })).toHaveLength(1)
    })

    it('carries the goals the request named', async () => {
      const g = store.createGoal({
        title: 'Income', area: 'income', status: 'active', priority: 'high', linkedEntityIds: [],
      })
      const t = await orch.submitRequest({
        title: 'x', objective: 'y', type: 'lookup', goalIds: [g.id],
      })
      expect(store.getTask(t.id)!.goalIds).toEqual([g.id])
    })

    // A plan with one step is ceremony, not clarity.
    it('does not plan work that does not need a plan', async () => {
      const t = await simple()
      expect(t.planId).toBeUndefined()
    })

    it('plans work that has a known shape', async () => {
      const t = await orch.submitRequest({
        title: 'Evaluate an opportunity', objective: 'find an income opportunity',
        type: 'venture_opportunity_evaluation',
      })
      expect(t.planId).toBeTruthy()
      const plan = store.getPlan(t.planId!)!
      expect(plan.steps.length).toBeGreaterThan(1)
      expect(store.listEvents({ types: ['plan_created'] })).toHaveLength(1)
    })

    it('resolves the template dependencies into real step ids', async () => {
      const t = await orch.submitRequest({
        title: 'x', objective: 'y', type: 'venture_opportunity_evaluation',
      })
      const plan = store.getPlan(t.planId!)!
      const second = plan.steps[1]!
      expect(second.dependsOnStepIds).toEqual([plan.steps[0]!.id])
    })

    // Surfaced up front, so "this will ask you for something" is visible before
    // the work starts rather than as an interruption three steps in.
    it('declares the approvals the plan will need before running it', async () => {
      const t = await orch.submitRequest({
        title: 'x', objective: 'y', type: 'venture_opportunity_evaluation',
      })
      expect(store.getPlan(t.planId!)!.requiredApprovals).toContain('experiment_execution')
    })
  })

  // ── Routing ────────────────────────────────────────────────────────────────

  describe('routing', () => {
    it('runs a task through a registered agent', async () => {
      agents.register(definition(), capability(ok({ summary: 'found 4 sources' })))
      const t = await simple()
      const after = await orch.advance(t.id)
      expect(after.status).toBe('completed')
      expect(after.statusMessage).toBe('found 4 sources')
    })

    it('records a run against the agent', async () => {
      agents.register(definition(), capability(ok()))
      const t = await simple()
      await orch.advance(t.id)
      const runs = store.listRuns({ taskId: t.id })
      expect(runs).toHaveLength(1)
      expect(runs[0]!.status).toBe('completed')
    })

    // Blocked, not failed: nothing was attempted.
    it('blocks rather than fails when no agent can take the work', async () => {
      const t = await simple()
      const after = await orch.advance(t.id)
      expect(after.status).toBe('blocked')
      expect(after.statusMessage).toMatch(/no registered agent/)
    })

    // The point of the maturity gate having teeth.
    it('will not route to a planned agent', async () => {
      agents.register(definition({ id: 'flow-watch', maturity: 'planned' }))
      const t = await simple()
      expect((await orch.advance(t.id)).status).toBe('blocked')
    })

    it('will not route to a disabled agent', async () => {
      agents.register(definition({ status: 'disabled' }), capability(ok()))
      const t = await simple()
      expect((await orch.advance(t.id)).status).toBe('blocked')
    })

    it('skips an agent that says it cannot handle the task', async () => {
      agents.register(definition(), capability(ok(), () => false))
      const t = await simple()
      expect((await orch.advance(t.id)).status).toBe('blocked')
    })

    it('prefers a validated agent over a prototype', async () => {
      agents.register(definition({ id: 'proto', maturity: 'prototype' }),
        capability(ok({ summary: 'prototype ran' }), () => true, definition({ id: 'proto', maturity: 'prototype' })))
      agents.register(definition({ id: 'solid', maturity: 'validated' }),
        capability(ok({ summary: 'validated ran' }), () => true, definition({ id: 'solid', maturity: 'validated' })))
      const t = await simple()
      expect((await orch.advance(t.id)).statusMessage).toBe('validated ran')
    })

    // Authority is checked before the agent runs, not inside it.
    it('refuses the step when a required tool is not usable', async () => {
      tools.setStatus('web_research', 'not_configured')
      agents.register(definition(), capability(ok()))
      const t = await orch.submitRequest({
        title: 'x', objective: 'y', type: 'venture_opportunity_evaluation',
      })
      const after = await orch.advance(t.id)
      expect(after.status).toBe('blocked')
      expect(after.statusMessage).toMatch(/not_configured/)
      expect(store.listAudit({ taskId: t.id }).some((a) => a.result === 'blocked')).toBe(true)
    })

    it('refuses when the agent is not on the tool allow-list', async () => {
      tools.register(tool({ allowedAgentIds: ['somebody-else'] }))
      agents.register(definition(), capability(ok()))
      const t = await orch.submitRequest({
        title: 'x', objective: 'y', type: 'venture_opportunity_evaluation',
      })
      expect((await orch.advance(t.id)).statusMessage).toMatch(/not on the allow-list/)
    })
  })

  // ── Errors ─────────────────────────────────────────────────────────────────

  describe('failures', () => {
    // There is no path that returns with the task still running because
    // something threw.
    it('never leaves a task running when an agent throws', async () => {
      agents.register(definition(), capability(async () => { throw new Error('model timed out') }))
      const t = await simple()
      const after = await orch.advance(t.id)
      expect(after.status).toBe('failed')
      expect(after.error?.message).toMatch(/model timed out/)
      expect(store.listRuns({ taskId: t.id })[0]!.status).toBe('failed')
    })

    it('audits the throw', async () => {
      agents.register(definition(), capability(async () => { throw new Error('boom') }))
      const t = await simple()
      await orch.advance(t.id)
      expect(store.listAudit({ taskId: t.id }).some((a) => a.result === 'failure')).toBe(true)
    })

    it('retries a recoverable failure', async () => {
      agents.register(definition(), capability(async () => { throw new Error('transient') }))
      const t = await simple()
      await orch.advance(t.id)
      const retried = await orch.retryTask(t.id)
      expect(retried.status).toBe('queued')
    })

    // Retrying a permission denial forever is not persistence, it is a loop.
    it('refuses to retry an unrecoverable failure', async () => {
      const t = await simple()
      store.updateTaskStatus(t.id, 'running')
      store.updateTaskStatus(t.id, 'failed', { error: { message: 'not permitted', recoverable: false } })
      await expect(orch.retryTask(t.id)).rejects.toThrow(/unrecoverably/)
    })

    it('stops retrying at the ceiling', async () => {
      agents.register(definition(), capability(async () => { throw new Error('always') }))
      const t = await simple()
      for (let i = 0; i < MAX_ATTEMPTS; i++) {
        await orch.advance(t.id)
        if (i < MAX_ATTEMPTS - 1) await orch.retryTask(t.id)
      }
      await expect(orch.retryTask(t.id)).rejects.toThrow(/already been attempted/)
    })

    // A task stuck running from a process that no longer exists is not running.
    it('recovers tasks stranded by a restart', async () => {
      const t = await simple()
      store.updateTaskStatus(t.id, 'running')
      expect(await orch.recoverStrandedTasks()).toBe(1)
      const after = store.getTask(t.id)!
      expect(after.status).toBe('failed')
      expect(after.error?.recoverable).toBe(true)
      expect(after.statusMessage).toMatch(/daemon restarted/)
    })
  })

  // ── No unauthorised side effects ───────────────────────────────────────────

  describe('agents cannot act on their own', () => {
    // The whole reason agents return proposals rather than holding the store.
    it('turns a proposed memory into a candidate and an approval, never memory', async () => {
      agents.register(definition(), capability(ok({
        memoryCandidates: [{ type: 'knowledge', statement: 'moats come from switching costs', confidence: 0.9 }],
      })))
      const t = await simple()
      await orch.advance(t.id)

      expect(store.listMemoryCandidates({ lifecycle: 'candidate' })).toHaveLength(1)
      expect(store.listMemoryCandidates({ lifecycle: 'approved' })).toHaveLength(0)
      expect(store.listApprovals({ status: 'pending' })[0]!.actionType).toBe('memory_promotion')
    })

    // A BLOCKING approval outranks a "completed" self-report.
    it('holds the task at waiting_for_approval when a blocking approval is raised', async () => {
      agents.register(definition(), capability(ok({
        status: 'completed',
        approvalRequests: [{ title: 'Send an email', actionType: 'external_communication' }],
      })))
      const t = await simple()
      expect((await orch.advance(t.id)).status).toBe('waiting_for_approval')
    })

    // A memory promotion is a side-question: "would you like me to remember
    // this?" The answer changes nothing about whether the work can continue,
    // and stopping a plan on it stalls the work and spends the user's
    // attention on a prompt that did not need answering now.
    it('does not stall the work on a memory-promotion approval', async () => {
      agents.register(definition(), capability(ok({
        status: 'completed',
        memoryCandidates: [{ type: 'knowledge', statement: 'x', confidence: 0.9 }],
      })))
      const t = await simple()
      const after = await orch.advance(t.id)
      expect(after.status).toBe('completed')
      // The question is still asked — it just does not hold anything up.
      expect(store.listApprovals({ status: 'pending' })).toHaveLength(1)
      expect(store.listMemoryCandidates({ lifecycle: 'approved' })).toHaveLength(0)
    })

    it('autosaves only what policy allows, without asking', async () => {
      agents.register(definition(), capability(ok({
        memoryCandidates: [{ type: 'outcome', statement: 'the run took 4 minutes', confidence: 0.95 }],
      })))
      const t = await simple()
      await orch.advance(t.id)
      expect(store.listMemoryCandidates({ lifecycle: 'approved' })).toHaveLength(1)
      expect(store.listApprovals({ status: 'pending' })).toHaveLength(0)
    })

    it('ignores memory candidates from an agent not permitted to make them', async () => {
      const def = definition({ canCreateMemoryCandidates: false })
      agents.register(def, capability(ok({
        memoryCandidates: [{ type: 'knowledge', statement: 'x', confidence: 0.9 }],
      }), () => true, def))
      const t = await simple()
      await orch.advance(t.id)
      expect(store.listMemoryCandidates()).toHaveLength(0)
    })

    it('ignores child tasks from an agent not permitted to create them', async () => {
      const def = definition({ canCreateChildTasks: false })
      agents.register(def, capability(ok({
        createdTasks: [{ title: 'sneaky child', objective: 'x' }],
      }), () => true, def))
      const t = await simple()
      await orch.advance(t.id)
      expect(store.getTask(t.id)!.childTaskIds).toHaveLength(0)
    })

    it('creates child tasks for an agent that is permitted', async () => {
      agents.register(definition(), capability(ok({
        createdTasks: [{ title: 'follow up', objective: 'dig deeper' }],
      })))
      const t = await simple()
      await orch.advance(t.id)
      expect(store.getTask(t.id)!.childTaskIds).toHaveLength(1)
    })

    it('ignores approval requests from an agent not permitted to raise them', async () => {
      const def = definition({ canRequestApproval: false })
      agents.register(def, capability(ok({
        approvalRequests: [{ title: 'send an email', actionType: 'external_communication' }],
      }), () => true, def))
      const t = await simple()
      await orch.advance(t.id)
      expect(store.listApprovals()).toHaveLength(0)
    })
  })

  // ── Approvals ──────────────────────────────────────────────────────────────

  describe('approvals', () => {
    const withApproval = () => {
      agents.register(definition(), capability(ok({
        approvalRequests: [{
          title: 'Contact someone', description: 'email a prospect',
          actionType: 'external_communication', riskLevel: 'high',
          proposedAction: { to: 'a@example.com' },
          reasonRequired: 'external communication always needs approval',
        }],
      })))
      return simple()
    }

    it('pauses the task on the approval', async () => {
      const t = await withApproval()
      const after = await orch.advance(t.id)
      expect(after.status).toBe('waiting_for_approval')
      expect(after.approvalRequestId).toBeTruthy()
    })

    it('does nothing further while the approval is unanswered', async () => {
      const t = await withApproval()
      await orch.advance(t.id)
      const again = await orch.advance(t.id)
      expect(again.status).toBe('waiting_for_approval')
      expect(store.listRuns({ taskId: t.id })).toHaveLength(1)
    })

    it('fingerprints the action it asked about', async () => {
      const t = await withApproval()
      await orch.advance(t.id)
      const approval = store.listApprovals({ status: 'pending' })[0]!
      expect(approval.actionFingerprint).toBeTruthy()
      expect(approval.proposedAction).toEqual({ to: 'a@example.com' })
    })

    it('resumes the work once approved', async () => {
      const t = await withApproval()
      await orch.advance(t.id)
      const id = store.listApprovals({ status: 'pending' })[0]!.id
      const resumed = await orch.resolveApproval(id, 'approved')
      expect(resumed!.status).toBe('running')
      expect(store.listEvents({ types: ['approval_granted'] })).toHaveLength(1)
    })

    // Nothing went wrong; the user said no. Blocked keeps it recoverable.
    it('blocks rather than fails the task when denied', async () => {
      const t = await withApproval()
      await orch.advance(t.id)
      const id = store.listApprovals({ status: 'pending' })[0]!.id
      const after = await orch.resolveApproval(id, 'denied', 'not now')
      expect(after!.status).toBe('blocked')
      expect(after!.statusMessage).toMatch(/not approved: not now/)
    })

    it('audits the decision either way', async () => {
      const t = await withApproval()
      await orch.advance(t.id)
      const id = store.listApprovals({ status: 'pending' })[0]!.id
      await orch.resolveApproval(id, 'denied')
      const audit = store.listAudit({ taskId: t.id })
      expect(audit.some((a) => a.approvalDecision === 'denied')).toBe(true)
    })

    it('promotes memory only after the answer, never before', async () => {
      agents.register(definition(), capability(ok({
        memoryCandidates: [{ type: 'knowledge', statement: 'a claim', confidence: 0.9 }],
      })))
      const t = await simple()
      await orch.advance(t.id)
      expect(store.listMemoryCandidates({ lifecycle: 'approved' })).toHaveLength(0)

      const id = store.listApprovals({ status: 'pending' })[0]!.id
      await orch.resolveApproval(id, 'approved')
      expect(store.listMemoryCandidates({ lifecycle: 'approved' })).toHaveLength(1)
      expect(store.listEvents({ types: ['memory_approved'] })).toHaveLength(1)
    })

    it('rejects the candidate when the promotion is denied', async () => {
      agents.register(definition(), capability(ok({
        memoryCandidates: [{ type: 'knowledge', statement: 'a claim', confidence: 0.9 }],
      })))
      const t = await simple()
      await orch.advance(t.id)
      const id = store.listApprovals({ status: 'pending' })[0]!.id
      await orch.resolveApproval(id, 'denied')
      expect(store.listMemoryCandidates({ lifecycle: 'rejected' })).toHaveLength(1)
      expect(store.listMemoryCandidates({ lifecycle: 'approved' })).toHaveLength(0)
    })
  })

  // ── Plans ──────────────────────────────────────────────────────────────────

  describe('planned work', () => {
    const registerAll = (result: AgentResult = ok()) => {
      for (const id of ['flow-research', 'venture-flow', 'flow-critic', 'flow-lab']) {
        const def = definition({ id, name: id })
        agents.register(def, capability(result, () => true, def))
      }
    }

    it('advances one step at a time', async () => {
      registerAll()
      const t = await orch.submitRequest({
        title: 'x', objective: 'y', type: 'venture_opportunity_evaluation',
      })
      await orch.advance(t.id)
      const plan = store.getPlan(t.planId!)!
      expect(plan.steps.filter((s) => s.status === 'completed')).toHaveLength(1)
      expect(store.getTask(t.id)!.status).toBe('running')
    })

    it('completes the task when the last step completes', async () => {
      registerAll()
      const t = await orch.submitRequest({
        title: 'x', objective: 'y', type: 'venture_opportunity_evaluation',
      })
      for (let i = 0; i < 6; i++) {
        const cur = store.getTask(t.id)!
        if (cur.status === 'completed') break
        await orch.advance(t.id)
      }
      expect(store.getTask(t.id)!.status).toBe('completed')
      expect(store.getPlan(t.planId!)!.status).toBe('completed')
    })

    it('records the result onto the step it came from', async () => {
      registerAll(ok({ summary: 'gathered 4 sources' }))
      const t = await orch.submitRequest({
        title: 'x', objective: 'y', type: 'venture_opportunity_evaluation',
      })
      await orch.advance(t.id)
      expect(store.getPlan(t.planId!)!.steps[0]!.resultSummary).toBe('gathered 4 sources')
    })

    it('blocks the task when a step cannot run', async () => {
      // Only the first agent exists, so step two has nobody.
      const def = definition({ id: 'flow-research' })
      agents.register(def, capability(ok(), (task: any) => task.objective.includes('evidence'), def))
      const t = await orch.submitRequest({
        title: 'x', objective: 'y', type: 'venture_opportunity_evaluation',
      })
      await orch.advance(t.id)
      const after = await orch.advance(t.id)
      expect(after.status).toBe('blocked')
    })

    // The history should read as a sequence of decisions, not a plan that
    // silently became a different plan.
    it('records why a plan was replaced', async () => {
      registerAll()
      const t = await orch.submitRequest({
        title: 'x', objective: 'y', type: 'venture_opportunity_evaluation',
      })
      const original = t.planId!
      await orch.replan(t.id, 'the user changed the constraint')
      expect(store.getPlan(original)!.status).toBe('cancelled')
      expect(store.getPlan(original)!.revisions[0]!.reason).toMatch(/the user changed the constraint/)
      expect(store.getTask(t.id)!.planId).not.toBe(original)
      expect(store.listEvents({ types: ['plan_updated'] })).toHaveLength(1)
    })

    it('will not replan a finished task', async () => {
      const t = await simple()
      store.updateTaskStatus(t.id, 'cancelled')
      const after = await orch.replan(t.id, 'too late')
      expect(after.status).toBe('cancelled')
    })
  })

  // ── Reading back ───────────────────────────────────────────────────────────

  describe('timeline and next action', () => {
    it('assembles everything that happened to a task', async () => {
      agents.register(definition(), capability(ok()))
      const t = await simple()
      await orch.advance(t.id)
      const tl = orch.getTaskTimeline(t.id)
      expect(tl.task!.id).toBe(t.id)
      expect(tl.runs).toHaveLength(1)
      expect(tl.events.length).toBeGreaterThan(0)
      expect(tl.audit.length).toBeGreaterThan(0)
    })

    it('returns events oldest first, so a timeline reads forwards', async () => {
      agents.register(definition(), capability(ok()))
      const t = await simple()
      await orch.advance(t.id)
      const types = orch.getTaskTimeline(t.id).events.map((e) => e.type)
      expect(types[0]).toBe('task_created')
    })

    // Ordered by what actually blocks progress.
    it('puts a pending approval ahead of everything else', async () => {
      agents.register(definition(), capability(ok({
        approvalRequests: [{ title: 'Send an email', actionType: 'external_communication' }],
      })))
      const t = await simple()
      await orch.advance(t.id)
      const next = orch.determineNextAction()
      expect(next.action).toMatch(/Answer: Send an email/)
      expect(next.approvalId).toBeTruthy()
    })

    it('falls back through failed, blocked, then queued', async () => {
      const t = await simple()
      store.updateTaskStatus(t.id, 'running')
      store.updateTaskStatus(t.id, 'failed')
      expect(orch.determineNextAction().action).toMatch(/Review the failure/)
    })

    it('says so when nothing is waiting', () => {
      expect(orch.determineNextAction().action).toBe('Nothing is waiting.')
    })
  })
})
