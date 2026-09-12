// The orchestrator has to announce an agent-returned block.
//
// It did not, and the omission was invisible for exactly the reason omissions
// usually are: the four OTHER kinds of block all emitted `task_blocked` from
// the beginning, so the event existed, the handler existed, the UI rendered it,
// and nothing anywhere was broken. An agent returning `blocked` just took a
// different branch that wrote a status message and stopped. The only way to
// find out a task had stopped was to open that agent's drawer and read it.
//
// So the test that matters is the boring one — an event is emitted at all —
// and then the one that makes the event worth having: that its summary names
// the agent where the chain BROKE, not the agent that gave up.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FlowOsStore } from '../../store/flowOsStore.js'
import { FlowEventBus } from '../../events/eventBus.js'
import { AgentRegistry } from '../../registry/agentRegistry.js'
import { ToolRegistry } from '../../registry/toolRegistry.js'
import { FlowOrchestrator } from '../orchestrator.js'
import type {
  AgentDefinition, AgentResult, FlowAgentCapability, AgentShortfall,
} from '../../contracts/index.js'

const definition = (over: Partial<AgentDefinition> = {}): AgentDefinition => ({
  id: 'flow-lab', name: 'Flow Lab', shortName: 'Lab',
  category: 'learning', maturity: 'prototype',
  description: 'designs experiments', capabilities: [],
  readableScopes: ['hypotheses'], writableScopes: ['experiments'],
  requiredPermissionLevel: 'user_approval',
  supportsBackgroundExecution: false,
  canCreateChildTasks: false,
  canCreateMemoryCandidates: false,
  canRequestApproval: true,
  toolIds: [],
  status: 'available',
  ...over,
})

/** Definition and capability together, since the registry takes both and
 *  every agent here needs them to agree. */
const agent = (def: AgentDefinition, result: AgentResult): [AgentDefinition, FlowAgentCapability] => [
  def,
  { definition: def, canHandle: () => true, execute: async () => result },
]

const THIN: AgentShortfall = {
  kind: 'evidence',
  needed: 'At least 3 sources on the subject. The query was "providers first booking".',
  had: 'kept 1 of 13 fetched source(s), 24 rejected',
  selfClearing: true,
}

const UNTESTABLE: AgentShortfall = {
  kind: 'subject',
  needed: 'Form a hypothesis that names who has the problem.',
  had: 'a hypothesis with 1 unfilled gap(s)',
  selfClearing: false,
}

describe('reporting a blocked task', () => {
  let dir: string
  let store: FlowOsStore
  let bus: FlowEventBus
  let agents: AgentRegistry
  let tools: ToolRegistry
  let orch: FlowOrchestrator

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'blockrep-'))
    store = new FlowOsStore(join(dir, 'flow-os.db'))
    bus = new FlowEventBus(store, () => { /* quiet in tests */ })
    agents = new AgentRegistry(store)
    tools = new ToolRegistry()
    orch = new FlowOrchestrator(store, bus, agents, tools)
  })
  afterEach(() => {
    try { store.close() } catch { /* closed */ }
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* windows lock */ }
  })

  const blockedLab = (shortfall?: AgentShortfall) => agent(definition(), {
    status: 'blocked',
    summary: 'The hypothesis is not testable, so there is nothing to design an experiment around.',
    outputs: {},
    shortfall,
    nextRecommendedAction: 'Form a hypothesis that names who has the problem.',
  })

  const thinResearch = () => agent(definition({ id: 'flow-research', name: 'Flow Research' }), {
    status: 'completed',
    summary: '1 evidence record(s) from 13 source(s) · 24 rejected.',
    outputs: {},
    shortfall: THIN,
  })

  const runOne = async ([def, cap]: [AgentDefinition, FlowAgentCapability]) => {
    agents.register(def, cap)
    const task = await orch.submitRequest({
      title: 'Find out why new providers stop before their first booking',
      objective: 'find out why new providers stop before their first booking',
      type: 'lookup',
    })
    return orch.advance(task.id)
  }

  // The regression this whole change exists to prevent.
  it('emits task_blocked when an agent returns blocked', async () => {
    const after = await runOne(blockedLab(UNTESTABLE))
    expect(after.status).toBe('blocked')
    expect(store.listEvents({ types: ['task_blocked'] })).toHaveLength(1)
  })

  it('attributes the event to the agent, not to the system', async () => {
    await runOne(blockedLab(UNTESTABLE))
    const [event] = store.listEvents({ types: ['task_blocked'] })
    expect(event!.actorType).toBe('agent')
    expect(event!.actorId).toBe('flow-lab')
  })

  it('carries what would move it, and whether waiting would', async () => {
    await runOne(blockedLab(UNTESTABLE))
    const [event] = store.listEvents({ types: ['task_blocked'] })
    expect((event!.metadata as any).shortfallKind).toBe('subject')
    expect((event!.metadata as any).selfClearing).toBe(false)
    expect((event!.metadata as any).nextAction).toMatch(/names who has the problem/)
  })

  it('still reports when the agent recorded no shortfall at all', async () => {
    await runOne(blockedLab(undefined))
    const [event] = store.listEvents({ types: ['task_blocked'] })
    expect(event).toBeDefined()
    expect(event!.summary).toContain('Flow Lab stopped')
    // Nothing said whether waiting helps, and the event says nothing rather
    // than picking an answer.
    expect((event!.metadata as any).selfClearing).toBeNull()
  })

  it('persists the shortfall on the run, so the chain survives a restart', async () => {
    const after = await runOne(blockedLab(UNTESTABLE))
    const [run] = store.listRuns({ taskId: after.id })
    expect(run!.shortfall).toEqual(UNTESTABLE)
  })

  // A completed run has to be able to record one, or the origin of a chain is
  // never visible — the agent that ran short is almost never the one that stops.
  it('persists a shortfall on a run that completed', async () => {
    const after = await runOne(thinResearch())
    const [run] = store.listRuns({ taskId: after.id })
    expect(run!.status).toBe('completed')
    expect(run!.shortfall).toEqual(THIN)
  })

  describe('the report itself', () => {
    /**
     * A multi-agent chain, written the way the orchestrator writes one.
     *
     * Driving two agents through `advance` cannot produce this shape: an
     * unplanned task completes on the first agent's success and the store
     * rightly refuses completed → blocked afterwards. So the runs are seeded
     * directly — the same records, in the same order, without borrowing a plan
     * template whose steps would then be what the test was really exercising.
     */
    const seedChain = async () => {
      const [labDef, labCap] = blockedLab(UNTESTABLE)
      const [resDef, resCap] = thinResearch()
      agents.register(resDef, resCap)
      agents.register(labDef, labCap)

      const task = await orch.submitRequest({
        title: 'Find out why new providers stop before their first booking',
        objective: 'find out why new providers stop before their first booking',
        type: 'lookup',
      })
      const research = store.startRun({
        agentId: 'flow-research', taskId: task.id, toolsUsed: [], permissionChecks: [],
      })
      store.finishRun(research.id, {
        status: 'completed',
        outputSummary: '1 evidence record(s) from 13 source(s) · 24 rejected.',
        shortfall: THIN,
      })
      const lab = store.startRun({
        agentId: 'flow-lab', taskId: task.id, toolsUsed: [], permissionChecks: [],
      })
      store.finishRun(lab.id, {
        status: 'blocked',
        outputSummary: 'The hypothesis is not testable, so there is nothing to design an experiment around.',
        shortfall: UNTESTABLE,
      })
      return task
    }

    it('names the upstream origin rather than the agent that stopped', async () => {
      const task = await seedChain()
      const report = orch.blockageReport(task.id)!
      expect(report.stoppedAt!.agentId).toBe('flow-lab')
      expect(report.origin!.agentId).toBe('flow-research')
    })

    it('reads the chain in the words a person uses for those agents', async () => {
      const task = await seedChain()
      const report = orch.blockageReport(task.id)!
      // Display names from the registry, not ids — "flow-research stopped" in a
      // sentence meant for a person is a leaked identifier.
      expect(report.headline).toContain('the chain broke earlier, at Flow Research')
      expect(report.headline).not.toContain('flow-research')
    })

    it('recommends what the origin needed', async () => {
      const task = await seedChain()
      expect(orch.blockageReport(task.id)!.nextAction).toMatch(/At least 3 sources/)
    })

    it('returns null for a task that does not exist', () => {
      expect(orch.blockageReport('task_nope')).toBeNull()
    })
  })

  it('tells the user what the origin needed, not what the last agent said', async () => {
    await runOne(blockedLab(UNTESTABLE))
    // determineNextAction is the one-line answer at the top of the UI. It used
    // to repeat the status message, which names the symptom.
    expect(orch.determineNextAction().action).toMatch(/names who has the problem/)
  })
})
