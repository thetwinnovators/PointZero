// Evidence to experiment, through the real orchestrator.
//
// The agents each have unit tests. What none of them covers is the JOIN: every
// step reads what the last one wrote through `priorOutputs`, which is the task's
// own accumulated outputs, and without it a plan is four unrelated runs — the
// Critic with no evidence to check and Flow Lab with no hypothesis to test.
//
// The contrast is the point of the file. The same pipeline, run twice, on
// evidence that differs in one respect: whether it names a group who has a
// difficulty. One produces an experiment with failure criteria; the other stops
// at Venture Flow and says why. Flow Lab's refusal on the live board was the
// second case, and it was the correct answer rather than a fault.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FlowOsStore } from '../../store/flowOsStore.js'
import { FlowEventBus } from '../../events/eventBus.js'
import { AgentRegistry } from '../../registry/agentRegistry.js'
import { ToolRegistry } from '../../registry/toolRegistry.js'
import { FlowOrchestrator } from '../../orchestrator/orchestrator.js'
import { createVentureFlowAgent, VENTURE_FLOW_DEFINITION } from '../ventureFlowAgent.js'
import { createFlowCriticAgent, FLOW_CRITIC_DEFINITION } from '../flowCriticAgent.js'
import { createFlowLabAgent, FLOW_LAB_DEFINITION } from '../flowLabAgent.js'
import { experimentIsWellFormed } from '../../contracts/index.js'

let dir: string
let store: FlowOsStore
let orchestrator: FlowOrchestrator

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'chain-'))
  store = new FlowOsStore(join(dir, 'chain.db'))
  const agents = new AgentRegistry(store)
  agents.register(VENTURE_FLOW_DEFINITION, createVentureFlowAgent({}))
  agents.register(FLOW_CRITIC_DEFINITION, createFlowCriticAgent())
  agents.register(FLOW_LAB_DEFINITION, createFlowLabAgent())
  orchestrator = new FlowOrchestrator(store, new FlowEventBus(store), agents, new ToolRegistry())
})

afterEach(() => {
  // The sqlite handle stays open on Windows; the temp dir is disposable.
  try { rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ }
})

/** What Flow Research writes when it has read something. */
const evidence = (claim: string, excerpt: string, stance: 'supports' | 'contradicts' = 'supports') =>
  ({ claim, excerpt, stance })

/** Names a group AND a difficulty, which is what makes a hypothesis testable. */
const NAMES_A_GROUP_WITH_A_PROBLEM = [
  evidence(
    'Independent hair stylists lose repeat clients when rebooking depends on remembering to text.',
    'Independent hair stylists struggle to rebook clients after an appointment ends, because the next '
    + 'booking depends on the client remembering to get in touch weeks later.',
  ),
  evidence(
    'Salon operators report that most cancellations arrive in the final 24 hours.',
    'Independent hair stylists report that late cancellations cluster in the last day before an '
    + 'appointment, and that they have difficulty filling the slot at that notice.',
  ),
  evidence(
    'Self-employed stylists say admin between appointments is the largest unpaid part of the week.',
    'Independent hair stylists find scheduling admin difficult to keep on top of between clients.',
  ),
  evidence(
    'A directory listing alone did not change rebooking rates.',
    'Independent hair stylists saw no change in repeat bookings from directory listings alone.',
    'contradicts',
  ),
]

/** On topic, well sourced, and about nobody in particular. */
const ON_TOPIC_ABOUT_NOBODY = [
  evidence('The beauty sector continues to grow.', 'The beauty sector continues to grow year on year.'),
  evidence('Scheduling software is a crowded market.', 'Scheduling software is a crowded market.'),
  evidence('Mobile bookings keep rising.', 'Mobile bookings keep rising across categories.'),
]

async function runChain(records: ReturnType<typeof evidence>[]) {
  const task = await orchestrator.submitRequest({
    title: 'Why independent stylists lose repeat clients',
    objective: 'frame the opportunity and design a validation experiment',
    type: 'venture_opportunity',
    requestedBy: 'user',
  })
  for (const [i, e] of records.entries()) {
    store.createEvidence({
      taskId: task.id, claim: e.claim, excerpt: e.excerpt, stance: e.stance,
      kind: 'web_source', reliability: 0.6, sourceRef: `test://source/${i}`,
      relatedEntityIds: [], goalIds: [], createdByAgentId: 'flow-research',
    } as any)
  }
  const step = (order: number, objective: string, assignedAgentId: string) => ({
    order, objective, assignedAgentId,
    requiredToolIds: [], dependsOnStepIds: [], completionCriteria: [], status: 'pending' as const,
  })
  const plan = store.createPlan(
    {
      objective: 'Frame, review, design', goalIds: [], taskId: task.id,
      expectedOutcome: 'An experiment that could fail', constraints: [],
      requiredApprovals: [], status: 'active',
    },
    [
      step(1, 'Frame the problem and form an opportunity hypothesis', 'venture-flow'),
      step(2, 'Review the hypothesis for evidence quality, assumptions and risks', 'flow-critic'),
      step(3, 'Design a low-cost validation experiment with success and failure criteria', 'flow-lab'),
    ],
  )
  store.updateTaskStatus(task.id, task.status, { planId: plan.id, currentStepId: plan.steps[0]!.id })

  for (let i = 0; i < 6; i++) {
    const before = store.getTask(task.id)!
    if (before.status === 'blocked' || before.status === 'waiting_for_approval') break
    await orchestrator.advance(task.id)
  }
  return { task: store.getTask(task.id)!, runs: store.listRuns({ taskId: task.id }) }
}

describe('a testable hypothesis', () => {
  it('reaches Flow Lab and comes back as an experiment', async () => {
    const { task, runs } = await runChain(NAMES_A_GROUP_WITH_A_PROBLEM)

    expect(runs.map((r) => r.agentId).reverse())
      .toEqual(['venture-flow', 'flow-critic', 'flow-lab'])
    expect(runs.find((r) => r.agentId === 'venture-flow')!.status).toBe('completed')
    expect(runs.find((r) => r.agentId === 'flow-critic')!.status).toBe('completed')
    expect(task.status).toBe('waiting_for_approval')
  })

  it('produces an experiment that could actually fail', async () => {
    const { task } = await runChain(NAMES_A_GROUP_WITH_A_PROBLEM)
    const draft = (task.outputs as any)?.experiment
    expect(draft).toBeTruthy()
    expect(experimentIsWellFormed(draft)).toBe(true)
    expect(draft.failureCriteria.length).toBeGreaterThan(0)
  })

  // The hypothesis has to survive the two handoffs intact, which is the join
  // this file exists to cover.
  it('tests the hypothesis Venture Flow actually formed', async () => {
    const { task } = await runChain(NAMES_A_GROUP_WITH_A_PROBLEM)
    const outputs = task.outputs as any
    expect(outputs.hypothesis.toLowerCase()).toContain('stylists')
    expect(outputs.experiment.hypothesis).toBe(outputs.hypothesis)
  })

  // It designs, and then asks. Flow Lab never runs anything itself.
  it('stops at an approval rather than running it', async () => {
    const { task } = await runChain(NAMES_A_GROUP_WITH_A_PROBLEM)
    expect(task.status).toBe('waiting_for_approval')
    const asked = store.listApprovals({ limit: 10 })
      .find((a) => a.requestedByAgentId === 'flow-lab')
    expect(asked).toBeTruthy()
    expect(asked!.status).toBe('pending')
  })

  it('keeps the first experiment free and reversible', async () => {
    const { task } = await runChain(NAMES_A_GROUP_WITH_A_PROBLEM)
    const constraints: string[] = (task.outputs as any).experiment.constraints
    expect(constraints.join(' ')).toMatch(/no money/i)
    expect(constraints.join(' ')).toMatch(/reversible/i)
  })
})

// The live board's case. Same pipeline, same agents, evidence that never names
// anyone.
//
// The chain still runs all three steps, and that is worth stating because it is
// not what you would guess: Venture Flow does not stop: it reports that no
// testable claim came out of the evidence and hands that on, capped at
// `monitor`. The Critic reviews it. Flow Lab is the one that refuses, and its
// refusal is the correct answer rather than a fault — an experiment agent that
// designed a test for a claim nothing could contradict would be far worse than
// one that declines.
describe('evidence that names nobody', () => {
  it('runs the whole chain and stops at Flow Lab', async () => {
    const { task, runs } = await runChain(ON_TOPIC_ABOUT_NOBODY)
    expect(runs.map((r) => r.agentId).reverse())
      .toEqual(['venture-flow', 'flow-critic', 'flow-lab'])
    expect(runs.find((r) => r.agentId === 'flow-lab')!.status).toBe('blocked')
    expect(task.status).toBe('blocked')
  })

  it('designs nothing rather than designing something unfalsifiable', async () => {
    const { task } = await runChain(ON_TOPIC_ABOUT_NOBODY)
    expect((task.outputs as any)?.experiment).toBeUndefined()
    expect(store.listApprovals({ limit: 10 }).find((a) => a.requestedByAgentId === 'flow-lab'))
      .toBeUndefined()
  })

  it('says which gap stopped it rather than failing vaguely', async () => {
    const { task } = await runChain(ON_TOPIC_ABOUT_NOBODY)
    expect(task.statusMessage ?? '').toMatch(/not testable/i)
  })

  // The distinction the driver now reads: this will not clear by waiting,
  // because nothing re-runs upstream between attempts.
  it('declares the blockage one that will not clear on its own', async () => {
    const { task } = await runChain(ON_TOPIC_ABOUT_NOBODY)
    const report = orchestrator.blockageReport(task.id)
    expect(report?.selfClearing).toBe(false)
  })
})
