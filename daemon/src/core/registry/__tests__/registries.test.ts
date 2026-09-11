// Registries are where honesty is enforced or lost.
//
// If a capability can be routed work by anything that knows its name, maturity
// is decoration. If a tool can call itself connected, the connection indicator
// is decoration. Both of those are checked here.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FlowOsStore } from '../../store/flowOsStore.js'
import { AgentRegistry, AgentNotFoundError } from '../agentRegistry.js'
import { ToolRegistry } from '../toolRegistry.js'
import {
  AgentRegistrationError,
  type AgentDefinition, type FlowAgentCapability, type ToolDefinition,
} from '../../contracts/index.js'

const definition = (over: Partial<AgentDefinition> = {}): AgentDefinition => ({
  id: 'flow-research', name: 'Flow Research', shortName: 'Research',
  category: 'learning', maturity: 'active', description: 'x', capabilities: [],
  readableScopes: [], writableScopes: [], requiredPermissionLevel: 'recommendation',
  supportsBackgroundExecution: false, canCreateChildTasks: false,
  canCreateMemoryCandidates: false, canRequestApproval: false,
  toolIds: [], status: 'available', ...over,
})

const cap = (def: AgentDefinition, handles = true): FlowAgentCapability => ({
  definition: def,
  canHandle: () => handles,
  execute: async () => ({ status: 'completed', summary: 'ok', outputs: {} }),
})

describe('AgentRegistry', () => {
  let dir: string
  let store: FlowOsStore
  let registry: AgentRegistry

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'reg-'))
    store = new FlowOsStore(join(dir, 'flow-os.db'))
    registry = new AgentRegistry(store)
  })
  afterEach(() => {
    try { store.close() } catch { /* closed */ }
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* lock */ }
  })

  const task = (over: Record<string, any> = {}) =>
    store.createTask({ title: 'T', type: 'lookup', objective: 'o', requestedBy: 'user', ...over })

  it('registers a capability and finds it again', () => {
    const def = definition()
    registry.register(def, cap(def))
    expect(registry.get('flow-research')?.definition.name).toBe('Flow Research')
  })

  it('refuses a duplicate id', () => {
    const def = definition()
    registry.register(def, cap(def))
    expect(() => registry.register(def, cap(def))).toThrow(/already registered/)
  })

  it('throws a named error for an unknown agent', () => {
    expect(() => registry.require('nope')).toThrow(AgentNotFoundError)
  })

  // The gate that makes maturity mean something.
  it('refuses to register an implemented maturity with no implementation', () => {
    expect(() => registry.register(definition({ maturity: 'active' })))
      .toThrow(AgentRegistrationError)
  })

  it('accepts a planned agent with no implementation', () => {
    expect(() => registry.register(definition({ id: 'flow-watch', maturity: 'planned' }))).not.toThrow()
  })

  describe('eligibility', () => {
    it('will not route to a planned agent even though it is registered', () => {
      registry.register(definition({ id: 'flow-watch', maturity: 'planned' }))
      expect(registry.selectEligible(task())).toHaveLength(0)
    })

    it('will not route to a deprecated agent', () => {
      const def = definition({ id: 'old', maturity: 'deprecated' })
      registry.register(def, cap(def))
      expect(registry.selectEligible(task())).toHaveLength(0)
    })

    it('will not route to a disabled agent', () => {
      const def = definition({ status: 'disabled' })
      registry.register(def, cap(def))
      expect(registry.selectEligible(task())).toHaveLength(0)
    })

    it('respects the agent saying it cannot handle this task', () => {
      const def = definition()
      registry.register(def, cap(def, false))
      expect(registry.selectEligible(task())).toHaveLength(0)
    })

    // A capability whose own matcher throws is not fit to be handed work.
    it('skips an agent whose matcher throws rather than crashing the route', () => {
      const def = definition()
      registry.register(def, {
        definition: def,
        canHandle: () => { throw new Error('bad matcher') },
        execute: async () => ({ status: 'completed', summary: '', outputs: {} }),
      })
      expect(() => registry.selectEligible(task())).not.toThrow()
      expect(registry.selectEligible(task())).toHaveLength(0)
    })

    it('offers the more proven capability first', () => {
      for (const [id, maturity] of [['p', 'prototype'], ['v', 'validated'], ['a', 'active']] as const) {
        const def = definition({ id, maturity })
        registry.register(def, cap(def))
      }
      expect(registry.selectEligible(task()).map((a) => a.definition.id)).toEqual(['v', 'a', 'p'])
    })
  })

  describe('snapshot', () => {
    // A stored status drifts the moment a run crashes between setting and
    // clearing it, and then Agent Watch shows an agent busy on work that ended
    // hours ago.
    it('derives "working" from a live task, not a stored flag', () => {
      const def = definition()
      registry.register(def, cap(def))
      expect(registry.snapshot('flow-research').status).toBe('available')

      const t = task({ assignedAgentId: 'flow-research' })
      store.updateTaskStatus(t.id, 'running')
      expect(registry.snapshot('flow-research').status).toBe('working')
    })

    it('reports waiting_for_approval', () => {
      const def = definition()
      registry.register(def, cap(def))
      const t = task({ assignedAgentId: 'flow-research' })
      store.updateTaskStatus(t.id, 'running')
      store.updateTaskStatus(t.id, 'waiting_for_approval')
      expect(registry.snapshot('flow-research').status).toBe('waiting_for_approval')
    })

    // The failure is the thing needing attention.
    it('reports error over working when the most recent run failed', () => {
      const def = definition()
      registry.register(def, cap(def))
      const t = task({ assignedAgentId: 'flow-research' })
      store.updateTaskStatus(t.id, 'running')
      const run = store.startRun({ agentId: 'flow-research', taskId: t.id, toolsUsed: [], permissionChecks: [] })
      store.finishRun(run.id, { status: 'failed', error: 'model timed out' })
      const snap = registry.snapshot('flow-research')
      expect(snap.status).toBe('error')
      expect(snap.lastError).toMatch(/model timed out/)
    })

    it('clears the error once a newer run succeeds', () => {
      const def = definition()
      registry.register(def, cap(def))
      const t = task({ assignedAgentId: 'flow-research' })
      const bad = store.startRun({ agentId: 'flow-research', taskId: t.id, toolsUsed: [], permissionChecks: [] })
      store.finishRun(bad.id, { status: 'failed', error: 'boom' })
      const good = store.startRun({ agentId: 'flow-research', taskId: t.id, toolsUsed: [], permissionChecks: [] })
      store.finishRun(good.id, { status: 'completed' })
      expect(registry.snapshot('flow-research').status).not.toBe('error')
    })

    it('counts completed work and says whether there is an implementation', () => {
      const def = definition()
      registry.register(def, cap(def))
      const t = task({ assignedAgentId: 'flow-research' })
      store.updateTaskStatus(t.id, 'running')
      store.updateTaskStatus(t.id, 'completed')
      const snap = registry.snapshot('flow-research')
      expect(snap.completedTaskCount).toBe(1)
      expect(snap.hasImplementation).toBe(true)
    })

    // What Agent Watch needs to avoid showing a planned agent as real.
    it('marks a planned agent as having no implementation', () => {
      registry.register(definition({ id: 'flow-watch', maturity: 'planned' }))
      expect(registry.snapshot('flow-watch').hasImplementation).toBe(false)
    })
  })
})

describe('ToolRegistry', () => {
  let tools: ToolRegistry

  const tool = (over: Partial<ToolDefinition> = {}): ToolDefinition => ({
    id: 'web_research', name: 'Web Research', description: 'search the web',
    category: 'research', status: 'available',
    supportedActions: ['search'], allowedAgentIds: ['flow-research'],
    requiresUserApprovalFor: [], ...over,
  })

  beforeEach(() => { tools = new ToolRegistry() })

  // The rule that gets broken by accident, not malice.
  it('refuses to take "connected" from a definition', () => {
    tools.register(tool({ status: 'connected' }))
    expect(tools.get('web_research')!.status).toBe('available')
  })

  it('grants connected only from a health check that actually ran', async () => {
    tools.register(tool(), async () => ({ ok: true }))
    expect(tools.get('web_research')!.status).toBe('available')
    await tools.refreshHealth()
    expect(tools.get('web_research')!.status).toBe('connected')
  })

  it('records why a health check failed', async () => {
    tools.register(tool(), async () => ({ ok: false, detail: 'every engine refused' }))
    await tools.refreshHealth()
    const t = tools.get('web_research')!
    expect(t.status).toBe('error')
    expect(t.lastError).toMatch(/every engine refused/)
  })

  it('treats a throwing health check as an error, not a pass', async () => {
    tools.register(tool(), async () => { throw new Error('ECONNREFUSED') })
    await tools.refreshHealth()
    expect(tools.get('web_research')!.status).toBe('error')
    expect(tools.get('web_research')!.lastError).toMatch(/ECONNREFUSED/)
  })

  // "Not set up" is a fact about the user's machine that a probe cannot
  // overrule.
  it('leaves a not_configured tool alone however the check answers', async () => {
    tools.register(tool({ status: 'not_configured' }), async () => ({ ok: true }))
    await tools.refreshHealth()
    expect(tools.get('web_research')!.status).toBe('not_configured')
  })

  it('leaves an unavailable tool alone too', async () => {
    tools.register(tool({ status: 'unavailable' }), async () => ({ ok: true }))
    await tools.refreshHealth()
    expect(tools.get('web_research')!.status).toBe('unavailable')
  })

  it('stamps when it last checked', async () => {
    tools.register(tool(), async () => ({ ok: true }))
    await tools.refreshHealth()
    expect(tools.get('web_research')!.lastCheckedAt).toBeTruthy()
  })

  it('notes a use and the error a failing use produced', () => {
    tools.register(tool())
    tools.noteUse('web_research')
    expect(tools.get('web_research')!.lastUsedAt).toBeTruthy()
    tools.noteUse('web_research', 'rate limited')
    expect(tools.get('web_research')!.status).toBe('error')
  })

  it('checks access through the shared rule', () => {
    tools.register(tool())
    expect(tools.check('flow-research', 'web_research', 'search').allowed).toBe(true)
    expect(tools.check('venture-flow', 'web_research', 'search').allowed).toBe(false)
  })

  describe('accessFor', () => {
    // "You may not use this" and "this is broken" are different statements, and
    // showing the first as the second sends the user to fix a working tool.
    it('omits tools the agent is not allowed, rather than listing them broken', () => {
      tools.register(tool())
      tools.register(tool({ id: 'alpaca', name: 'Alpaca', allowedAgentIds: ['flow-trade'] }))
      const access = tools.accessFor('flow-research')
      expect(access.map((a) => a.toolId)).toEqual(['web_research'])
    })

    it('reports the real status of tools the agent may use', async () => {
      tools.register(tool(), async () => ({ ok: true }))
      tools.register(tool({ id: 'files', name: 'Files', status: 'not_configured', allowedAgentIds: ['flow-research'] }))
      await tools.refreshHealth()
      const byId = Object.fromEntries(tools.accessFor('flow-research').map((a) => [a.toolId, a.access]))
      expect(byId.web_research).toBe('connected')
      expect(byId.files).toBe('unavailable')
    })
  })
})

// A run blocked by a dead tool is not a failing agent. Recording it as one
// makes Agent Watch point at the agent while the fault sits in the tool — which
// is exactly what happened on the first live vertical-slice run, where the web
// search was down and Flow Research showed as errored.
describe('AgentRegistry — blocked is not failed', () => {
  let dir: string
  let store: FlowOsStore
  let registry: AgentRegistry

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'reg2-'))
    store = new FlowOsStore(join(dir, 'flow-os.db'))
    registry = new AgentRegistry(store)
    const def = definition()
    registry.register(def, cap(def))
  })
  afterEach(() => {
    try { store.close() } catch { /* closed */ }
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* lock */ }
  })

  it('does not show an agent as errored after a blocked run', () => {
    const t = store.createTask({ title: 'T', type: 'lookup', objective: 'o', requestedBy: 'user' })
    const run = store.startRun({ agentId: 'flow-research', taskId: t.id, toolsUsed: [], permissionChecks: [] })
    store.finishRun(run.id, { status: 'blocked', error: 'every engine refused' })
    expect(registry.snapshot('flow-research').status).not.toBe('error')
  })

  it('still shows an agent as errored after a genuinely failed run', () => {
    const t = store.createTask({ title: 'T', type: 'lookup', objective: 'o', requestedBy: 'user' })
    const run = store.startRun({ agentId: 'flow-research', taskId: t.id, toolsUsed: [], permissionChecks: [] })
    store.finishRun(run.id, { status: 'failed', error: 'the agent threw' })
    expect(registry.snapshot('flow-research').status).toBe('error')
  })
})
