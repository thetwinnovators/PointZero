// The landscape has to describe the runtime, not flatter it.
//
// Both tests here are regressions. Each covers a way the scene said something
// the runtime never did — not by inventing data, but by drawing true data in a
// way that read as something else. That is the failure mode a dashboard is
// actually prone to, and it does not announce itself.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFlowOs, type FlowOs } from '../bootstrap.js'
import { buildLandscape, handoffLabel } from '../landscape.js'

describe('handoffLabel', () => {
  // A route is named for what the upstream step hands over. The critic's real
  // objective is "Review the hypothesis for evidence quality, assumptions and
  // risks" — it mentions evidence and hypothesis, but it produces a review.
  // Matching on evidence first labelled every critic handoff "Evidence", which
  // named its input instead of its output, and the scene showed evidence
  // flowing out of the agent whose whole job is to judge it.
  it('names the output, not whatever the objective happens to mention', () => {
    expect(handoffLabel('Review the hypothesis for evidence quality, assumptions and risks'))
      .toBe('Review')
  })

  it('still names the plain cases', () => {
    expect(handoffLabel('Gather evidence about the opportunity space from approved sources'))
      .toBe('Evidence')
    expect(handoffLabel('Frame the problem and form an opportunity hypothesis'))
      .toBe('Hypothesis')
    expect(handoffLabel('Design a low-cost validation experiment with success and failure criteria'))
      .toBe('Experiment')
  })

  it('says Result rather than guessing when the objective names nothing it knows', () => {
    expect(handoffLabel('Do the thing')).toBe('Result')
  })
})

describe('buildLandscape handoffs', () => {
  let dir: string
  let os: FlowOs

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'landscape-'))
    os = createFlowOs(dir)
  })
  afterEach(() => {
    try { os.store.close() } catch { /* closed */ }
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* lock */ }
  })

  /** Two tasks running the same plan shape — the situation that produced the bug. */
  function seedTwoIdenticalPlans(): string[] {
    const planIds: string[] = []
    for (const n of [1, 2]) {
      const task = os.store.createTask({
        title: `Task ${n}`,
        type: 'research',
        objective: 'Find an opportunity',
        requestedBy: 'user',
        status: 'queued',
      })
      const plan = os.store.createPlan(
        {
          objective: 'Find an opportunity',
          goalIds: [],
          taskId: task.id,
          expectedOutcome: 'An opportunity worth testing',
          constraints: [],
          requiredApprovals: [],
          status: 'active',
        },
        [
          {
            order: 1,
            objective: 'Gather evidence about the opportunity space',
            assignedAgentId: 'flow-research',
            requiredToolIds: [], dependsOnStepIds: [], completionCriteria: [],
            status: 'completed',
          },
          {
            order: 2,
            objective: 'Frame the problem and form an opportunity hypothesis',
            assignedAgentId: 'venture-flow',
            requiredToolIds: [], dependsOnStepIds: [], completionCriteria: [],
            status: 'pending',
          },
        ],
      )
      // Status is unchanged; the patch is what attaches the plan. There is no
      // plain task-update method, and that is deliberate — every task write
      // goes through the transition check.
      os.store.updateTaskStatus(task.id, 'queued', { planId: plan.id })
      planIds.push(plan.id)
    }
    return planIds
  }

  // Five tasks sharing one route drew five identical curves on top of each
  // other. Nothing was fabricated — every edge was real — but the overdraw made
  // the stroke five times denser, so a shared route read as five times busier
  // than a private one for a reason that had nothing to do with the work.
  it('draws one route per agent pair however many tasks share it', () => {
    seedTwoIdenticalPlans()
    const view = buildLandscape(os)

    const research = view.handoffs.filter(
      (h) => h.fromAgentId === 'flow-research' && h.toAgentId === 'venture-flow',
    )
    expect(research).toHaveLength(1)
    // The tasks are not lost — they are carried on the one edge, so the scene
    // can say "×2" in text rather than in ink.
    expect(research[0]!.taskIds).toHaveLength(2)
    expect(research[0]!.primaryTaskId).toBe(research[0]!.taskIds[0])
  })

  // The packet is the scene's only claim that something is moving right now.
  // A completed upstream step alone does not mean a handoff is happening; the
  // downstream step has to have actually started.
  it('marks a route active only when the receiving step is running', () => {
    const [firstPlanId] = seedTwoIdenticalPlans()
    // The upstream step is already complete. That alone is not a handoff.
    expect(buildLandscape(os).handoffs.every((h) => !h.active)).toBe(true)

    const plan = os.store.getPlan(firstPlanId!)!
    const second = plan.steps.find((s) => s.order === 2)!
    os.store.updateStep(second.id, { status: 'running' })

    const edge = buildLandscape(os).handoffs.find(
      (h) => h.fromAgentId === 'flow-research' && h.toAgentId === 'venture-flow',
    )!
    expect(edge.active).toBe(true)
  })
})

// ── The Orchestrator's report ────────────────────────────────────────────────
//
// The landscape serves the blockage alongside `nextAction` so the speech bubble
// has something to say. Both come from the same computed value on purpose: the
// instruction at the top of the screen and the explanation behind it describing
// two different tasks would be worse than showing neither.
describe('buildLandscape blockage', () => {
  let dir: string
  let os: FlowOs

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'landscape-block-'))
    os = createFlowOs(dir)
  })
  afterEach(() => {
    try { os.store.close() } catch { /* closed */ }
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* windows lock */ }
  })

  it('is null when nothing is blocked', () => {
    expect(buildLandscape(os).system.blockage).toBeNull()
  })

  it('reports the chain for the task nextAction points at', async () => {
    const task = await os.orchestrator.submitRequest({
      title: 'Find out why new providers stop before their first booking',
      objective: 'find out why new providers stop before their first booking',
      type: 'lookup',
    })

    const research = os.store.startRun({
      agentId: 'flow-research', taskId: task.id, toolsUsed: [], permissionChecks: [],
    })
    os.store.finishRun(research.id, {
      status: 'completed',
      outputSummary: '1 evidence record(s) from 13 source(s) · 24 rejected.',
      shortfall: {
        kind: 'evidence',
        needed: 'At least 3 sources on the subject.',
        had: 'kept 1 of 13 fetched source(s), 24 rejected',
        selfClearing: true,
      },
    })
    const lab = os.store.startRun({
      agentId: 'flow-lab', taskId: task.id, toolsUsed: [], permissionChecks: [],
    })
    os.store.finishRun(lab.id, {
      status: 'blocked',
      outputSummary: 'The hypothesis is not testable.',
      shortfall: {
        kind: 'subject',
        needed: 'Form a hypothesis that names who has the problem.',
        had: 'a hypothesis with 1 unfilled gap(s)',
        selfClearing: false,
      },
    })
    os.store.updateTaskStatus(task.id, 'running')
    os.store.updateTaskStatus(task.id, 'blocked', { statusMessage: 'The hypothesis is not testable.' })

    const view = buildLandscape(os)
    expect(view.system.blockage).not.toBeNull()
    // The two describe the same task — that is the reason they are derived
    // from one call rather than two.
    expect(view.system.blockage!.taskId).toBe(view.system.nextAction.taskId)
    expect(view.system.blockage!.stoppedAt!.agentId).toBe('flow-lab')
    expect(view.system.blockage!.origin!.agentId).toBe('flow-research')
  })

  it('stays null when nextAction points at something that is not blocked', async () => {
    // A pending approval outranks a blocked task in determineNextAction, and
    // the bubble must not then explain a task nobody is being pointed at.
    const task = await os.orchestrator.submitRequest({
      title: 'x', objective: 'find things out', type: 'lookup',
    })
    os.store.updateTaskStatus(task.id, 'running')
    os.store.updateTaskStatus(task.id, 'blocked', { statusMessage: 'stuck' })
    await os.orchestrator.requestApproval({
      title: 'Do a thing', description: 'a thing', requestedByAgentId: 'flow-lab',
      actionType: 'experiment_execution', riskLevel: 'low',
      proposedAction: {}, reasonRequired: 'because',
    })

    const view = buildLandscape(os)
    expect(view.system.nextAction.approvalId).toBeDefined()
    expect(view.system.blockage).toBeNull()
  })
})

// ── Stalled ──────────────────────────────────────────────────────────────────
//
// `stalled` is what lets a card stop drawing a progress bar over work that is
// not going to continue. It has to be narrower than `blocked`: a search waiting
// out a CAPTCHA is genuinely paused part-way through and its progress is still
// a live measurement, so treating every block as dead would erase real state.
describe('buildLandscape stalled', () => {
  let dir: string
  let os: FlowOs

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'landscape-stalled-'))
    os = createFlowOs(dir)
  })
  afterEach(() => {
    try { os.store.close() } catch { /* closed */ }
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* windows lock */ }
  })

  const blockTaskWith = async (selfClearing: boolean | null) => {
    const task = await os.orchestrator.submitRequest({
      title: 'Find out why new providers stop', objective: 'find out why', type: 'lookup',
    })
    const run = os.store.startRun({
      agentId: 'flow-lab', taskId: task.id, toolsUsed: [], permissionChecks: [],
    })
    os.store.finishRun(run.id, {
      status: 'blocked',
      outputSummary: 'stopped',
      shortfall: selfClearing === null ? undefined : {
        kind: 'evidence', needed: 'more', had: 'not enough', selfClearing,
      },
    })
    os.store.updateTaskStatus(task.id, 'running')
    os.store.updateTaskStatus(task.id, 'blocked', { statusMessage: 'stopped' })
    return task
  }

  it('is true when the block cannot clear on its own', async () => {
    const task = await blockTaskWith(false)
    const entry = buildLandscape(os).activeTasks.find((t) => t.id === task.id)!
    expect(entry.stalled).toBe(true)
  })

  // The distinction that keeps this from erasing real progress.
  it('is false when the block may clear by itself', async () => {
    const task = await blockTaskWith(true)
    const entry = buildLandscape(os).activeTasks.find((t) => t.id === task.id)!
    expect(entry.status).toBe('blocked')
    expect(entry.stalled).toBe(false)
  })

  it('is false when nothing said either way, rather than assumed dead', async () => {
    const task = await blockTaskWith(null)
    const entry = buildLandscape(os).activeTasks.find((t) => t.id === task.id)!
    expect(entry.stalled).toBe(false)
  })

  it('is false for a task that is not blocked at all', async () => {
    const task = await os.orchestrator.submitRequest({
      title: 'x', objective: 'find things out', type: 'lookup',
    })
    const entry = buildLandscape(os).activeTasks.find((t) => t.id === task.id)!
    expect(entry.stalled).toBe(false)
  })
})
