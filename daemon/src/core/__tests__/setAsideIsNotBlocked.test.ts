// Work nobody can unblock by waiting does not report FlowAgent as blocked.
//
// ── The board this is written from ───────────────────────────────────────────
//
// Six blocked tasks, three agents sitting red, health "6 blocked · warning".
// Four of the six could not be moved by any retry:
//
//   50 attempts · Flow Lab   · "the hypothesis is not testable, so there is
//                               nothing to design an experiment around"
//   40 attempts · Poschi     · "no validated Poschi report is attached"
//
// Nothing was wrong with those agents. Each had looked, found the precondition
// missing, and said so — correctly, and forty or fifty times. The number in the
// header had been 6 for days and would have stayed 6 until somebody set them
// aside by hand, which is how a number meant to mean "look at this" stops being
// read at all.
//
// So the two are separated. Blocked means something could still change. Set
// aside means it is a question addressed to a person. Both are shown; only the
// first colours the system.

import { describe, it, expect, beforeEach } from 'vitest'
import { AgentRegistry } from '../registry/agentRegistry.js'
import { FlowOsStore } from '../store/flowOsStore.js'
import { healthSummary } from '../observability/metrics.js'
import type { AgentDefinition } from '../contracts/index.js'

const definition: AgentDefinition = {
  id: 'flow-lab', name: 'Flow Lab', shortName: 'Lab', category: 'learning',
  maturity: 'prototype',
  description: 'Designs experiments.', capabilities: ['experiment_design'],
  readableScopes: [], writableScopes: [], requiredPermissionLevel: 'recommendation',
  supportsBackgroundExecution: true, canCreateChildTasks: false,
  canCreateMemoryCandidates: false, canRequestApproval: true,
  toolIds: [], status: 'available',
}

describe('an agent holding only set-aside work', () => {
  let store: FlowOsStore
  let registry: AgentRegistry
  let taskId: string

  beforeEach(() => {
    store = new FlowOsStore(':memory:')
    registry = new AgentRegistry(store)
    registry.register(definition, {
      definition, canHandle: () => true, execute: async () => ({ status: 'completed', summary: '', outputs: {} }),
    } as never)
    const t = store.createTask({
      title: 'Find out why new providers stop before their first booking',
      objective: 'Find out why new providers stop before their first booking',
      type: 'lookup', requestedBy: 'user',
    })
    taskId = t.id
    store.updateTaskStatus(t.id, 'blocked', {
      assignedAgentId: 'flow-lab',
      statusMessage: 'The hypothesis is not testable, so there is nothing to design an experiment around.',
    })
  })

  it('reads as blocked when nothing says the block is permanent', () => {
    expect(registry.snapshot('flow-lab').status).toBe('blocked')
  })

  it('reads as available once that task is known not to clear on its own', () => {
    const snap = registry.snapshot('flow-lab', { setAsideTaskIds: new Set([taskId]) })
    expect(snap.status).toBe('available')
  })

  // The agent is free, not hiding anything: a second, genuinely live block
  // still shows. Otherwise "set aside" would become a way to make a stuck agent
  // look fine.
  it('still reads as blocked when it also holds a live block', () => {
    const other = store.createTask({
      title: 'Design a test for the pricing hypothesis',
      objective: 'Design a test for the pricing hypothesis',
      type: 'lookup', requestedBy: 'user',
    })
    store.updateTaskStatus(other.id, 'blocked', {
      assignedAgentId: 'flow-lab',
      statusMessage: 'Search is not working — every engine refused.',
    })
    const snap = registry.snapshot('flow-lab', { setAsideTaskIds: new Set([taskId]) })
    expect(snap.status).toBe('blocked')
  })
})

describe('the health line', () => {
  const metrics = (blocked: number) => ({
    tasks: { total: 10, blocked, failed: 0, completionRate: { value: 0.5, label: '50%' } },
    approvals: { pending: 0 },
  } as never)

  it('names the two kinds separately', () => {
    expect(healthSummary(metrics(6), { blocked: 2, setAside: 4 }))
      .toBe('2 blocked · 4 need a decision')
  })

  it('says needs, not need, for one', () => {
    expect(healthSummary(metrics(1), { blocked: 0, setAside: 1 }))
      .toBe('1 needs a decision')
  })

  // Nothing live, nothing held: the old sentence, unchanged.
  it('is unchanged when there is nothing of either kind', () => {
    expect(healthSummary(metrics(0), { blocked: 0, setAside: 0 }))
      .toMatch(/Nothing needs attention/)
  })

  // A caller that knows nothing about the split gets exactly what it got
  // before, rather than silently reporting zero blocked.
  it('reads every blocked task as live when the caller does not split them', () => {
    expect(healthSummary(metrics(6))).toBe('6 blocked')
  })
})
