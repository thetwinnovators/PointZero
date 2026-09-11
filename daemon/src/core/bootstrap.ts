// daemon/src/core/bootstrap.ts
//
// Wiring the OS into the running daemon, and declaring what actually exists.
//
// ── The roster is deliberately unflattering ──────────────────────────────────
//
// §10.3 gives an agent table with suggested maturities and then says: "The
// final maturity values must reflect actual implementation, not aspirational
// labels." So this file declares what is true on 2026-09-10, which is mostly
// `planned`. Every agent here has a real capability or is marked planned — the
// registry throws otherwise, so the roster cannot drift into flattery without
// the daemon failing to boot.
//
// Four capabilities are now implemented behind the contract — Research,
// Venture, Critic and Lab — and are declared `prototype`: they run real work,
// and have not yet been proven across enough real objectives to claim more.
// Money, Trade, Operations and Watch remain `planned`, because their behaviour
// still lives inside their own modules and registering a shim that forwards to
// them would be exactly the "fabricated agent activity" the guardrails forbid.

import { join } from 'node:path'
import { FlowOsStore } from './store/flowOsStore.js'
import { FlowEventBus } from './events/eventBus.js'
import { AgentRegistry } from './registry/agentRegistry.js'
import { ToolRegistry, type HealthCheck } from './registry/toolRegistry.js'
import { FlowOrchestrator } from './orchestrator/orchestrator.js'
import { TaskDriver, DEFAULT_DRIVER_CONFIG, type DriverConfig } from './driver/taskDriver.js'
import type { AgentDefinition, ToolDefinition } from './contracts/index.js'
import type { AgentDeps } from './agents/deps.js'
import { createFlowResearchAgent, FLOW_RESEARCH_DEFINITION } from './agents/flowResearchAgent.js'
import { createVentureFlowAgent, VENTURE_FLOW_DEFINITION } from './agents/ventureFlowAgent.js'
import { createFlowCriticAgent, FLOW_CRITIC_DEFINITION } from './agents/flowCriticAgent.js'
import { createFlowLabAgent, FLOW_LAB_DEFINITION } from './agents/flowLabAgent.js'
import { createFlowWatchAgent, FLOW_WATCH_DEFINITION } from './agents/flowWatchAgent.js'

export interface FlowOs {
  store: FlowOsStore
  bus: FlowEventBus
  agents: AgentRegistry
  tools: ToolRegistry
  orchestrator: FlowOrchestrator
  /** Turns the crank. Created but NOT started — see `createFlowOs`. */
  driver: TaskDriver
}

/**
 * The agent roster.
 *
 * `maturity: 'planned'` is the honest answer for a capability whose behaviour
 * still lives inside a domain module rather than behind the agent contract.
 * These appear in Agent Watch as planned, which is the point — the user can see
 * the shape of the system and also see how much of it is real.
 */
export const AGENT_ROSTER: AgentDefinition[] = [
  {
    id: 'flow-orchestrator', name: 'Flow Orchestrator', shortName: 'Orchestrator',
    category: 'orchestrator', maturity: 'prototype',
    description: 'Coordinates plans, tasks, agents, approvals and outcomes.',
    capabilities: ['planning', 'routing', 'approval routing', 'replanning', 'outcome recording'],
    readableScopes: ['tasks', 'plans', 'goals', 'events', 'approvals'],
    writableScopes: ['tasks', 'plans', 'events', 'approvals', 'audit'],
    requiredPermissionLevel: 'recommendation',
    supportsBackgroundExecution: true, canCreateChildTasks: true,
    canCreateMemoryCandidates: false, canRequestApproval: true,
    toolIds: [], status: 'available',
    statusMessage: 'Runs real tasks end to end. Held at prototype until a domain agent is migrated onto it.',
  },
  FLOW_RESEARCH_DEFINITION,
  VENTURE_FLOW_DEFINITION,
  FLOW_CRITIC_DEFINITION,
  FLOW_LAB_DEFINITION,
  {
    id: 'flow-money', name: 'Flow Money', shortName: 'Money',
    category: 'domain', maturity: 'planned',
    description: 'Financial analysis, planning and scenario modelling. Never moves money.',
    capabilities: ['income analysis', 'expense analysis', 'scenario modelling', 'tradeoff identification'],
    readableScopes: ['money'],
    writableScopes: [],
    requiredPermissionLevel: 'read_only',
    supportsBackgroundExecution: false, canCreateChildTasks: false,
    canCreateMemoryCandidates: false, canRequestApproval: false,
    toolIds: [], status: 'available',
    statusMessage: 'Money Flow works as a module; it has not been migrated onto the agent contract.',
  },
  {
    id: 'flow-trade', name: 'Flow Trade', shortName: 'Trade',
    category: 'domain', maturity: 'planned',
    description: 'Market analysis and paper-trade strategy evaluation. Paper only.',
    capabilities: ['market analysis', 'setup identification', 'strategy performance tracking'],
    readableScopes: ['flow_trade'],
    // Deliberately empty. §22.2: this agent may not change risk policy, stops,
    // targets or permissions, and the shortest way to guarantee that is to give
    // it nothing it may write.
    writableScopes: [],
    requiredPermissionLevel: 'read_only',
    supportsBackgroundExecution: false, canCreateChildTasks: false,
    canCreateMemoryCandidates: false, canRequestApproval: false,
    toolIds: [], status: 'available',
    statusMessage: 'Flow Trade runs its own prove-first ladder. Read-only here; no agent may alter risk policy.',
  },
  {
    id: 'operations', name: 'Operations', shortName: 'Ops',
    category: 'domain', maturity: 'planned',
    description: 'Tasks, projects, documents, reminders, workflows and checklists.',
    capabilities: ['task management', 'checklists', 'status tracking'],
    readableScopes: ['flowtask', 'documents'],
    writableScopes: [],
    requiredPermissionLevel: 'read_only',
    supportsBackgroundExecution: true, canCreateChildTasks: true,
    canCreateMemoryCandidates: false, canRequestApproval: false,
    toolIds: ['task_system'], status: 'available',
    statusMessage: 'The task system exists and is in use; it is not yet driven through this contract.',
  },
  FLOW_WATCH_DEFINITION,
]

/**
 * Tools the OS knows about.
 *
 * Status here is the declared one; `refreshHealth` is what may raise a tool to
 * `connected`. A tool whose backing service is not wired yet is `unavailable`
 * and says why, rather than appearing usable and failing at the call.
 */
export function toolRoster(deps: {
  searxngUrl?: string
}): Array<{ definition: ToolDefinition; healthCheck?: HealthCheck }> {
  return [
    {
      definition: {
        id: 'web_research', name: 'Web Research', description: 'Searches the web through the local SearXNG instance.',
        category: 'research', status: 'available',
        supportedActions: ['search'],
        allowedAgentIds: ['flow-research', 'venture-flow'],
        requiresUserApprovalFor: [],
      },
      // A real probe, not a guess. SearXNG answering 200 with every engine
      // blocked is the failure mode this system has actually hit, so the check
      // asks for results rather than for a heartbeat.
      healthCheck: deps.searxngUrl
        ? async () => {
            const url = `${deps.searxngUrl!.replace(/\/+$/, '')}/search?q=test&format=json&language=en`
            const res = await fetch(url, { signal: AbortSignal.timeout(8000) })
            if (!res.ok) return { ok: false, detail: `HTTP ${res.status}` }
            const body: any = await res.json()
            const down = (body?.unresponsive_engines ?? []).length
            const results = (body?.results ?? []).length
            if (results === 0 && down > 0) {
              return { ok: false, detail: `every engine refused (${down} unresponsive)` }
            }
            return { ok: true }
          }
        : undefined,
    },
    {
      definition: {
        id: 'knowledge_base', name: 'Knowledge Base', description: 'The user\'s own documents and folders.',
        category: 'storage', status: 'available',
        supportedActions: ['list', 'read', 'search'],
        allowedAgentIds: ['flow-research', 'venture-flow'],
        requiresUserApprovalFor: [],
      },
    },
    {
      definition: {
        id: 'context_graph', name: 'Context Graph', description: 'Typed relationships with evidence and provenance.',
        category: 'system', status: 'available',
        supportedActions: ['read', 'propose_edge'],
        allowedAgentIds: ['flow-research', 'venture-flow'],
        requiresUserApprovalFor: ['propose_edge'],
      },
    },
    {
      definition: {
        id: 'task_system', name: 'Task System', description: 'Scheduled jobs, runs and checklists.',
        category: 'automation', status: 'available',
        supportedActions: ['list', 'read'],
        allowedAgentIds: ['operations'],
        requiresUserApprovalFor: [],
      },
    },
    {
      definition: {
        id: 'alpaca_paper', name: 'Alpaca Paper Trading', description: 'Paper-trading account. No agent may place an order.',
        category: 'trading', status: 'unavailable',
        supportedActions: [],
        // Nobody. Execution stays with Flow Trade's own ladder, and an empty
        // allow-list is the cheapest way to be certain no agent reaches it.
        allowedAgentIds: [],
        requiresUserApprovalFor: ['place_order'],
        lastError: 'Deliberately not exposed to agents — trade execution is not agent-driven.',
      },
    },
  ]
}

export interface FlowOsOptions {
  searxngUrl?: string
  /** Services the capabilities reach. Absent in tests and in a bare boot; a
   *  capability whose dependency is missing reports a blocked run rather than
   *  pretending it found nothing. */
  agentDeps?: AgentDeps
  /** Context Graph writer. Optional for the same reason. */
  graph?: (input: unknown) => { nodeId?: string; edgeId?: string; pending?: boolean }
  /** Overrides for the background driver's limits. */
  driverConfig?: Partial<DriverConfig>
}

export function createFlowOs(configDir: string, deps: FlowOsOptions = {}): FlowOs {
  const store = new FlowOsStore(join(configDir, 'flow-os.db'))
  const bus = new FlowEventBus(store)
  const agents = new AgentRegistry(store)
  const tools = new ToolRegistry()
  const agentDeps: AgentDeps = deps.agentDeps ?? {}

  // The implementations, by id. Anything not here is `planned`, and
  // `assertRegistrable` rejects a definition that claims otherwise.
  const implementations: Record<string, () => any> = {
    'flow-research': () => createFlowResearchAgent(agentDeps),
    'venture-flow':  () => createVentureFlowAgent(agentDeps),
    'flow-critic':   () => createFlowCriticAgent(),
    'flow-lab':      () => createFlowLabAgent(),
    'flow-watch':    () => createFlowWatchAgent(store),
  }

  for (const def of AGENT_ROSTER) {
    if (def.id === 'flow-orchestrator') {
      // The coordinator is registered with a capability that declines every
      // delegated task. That is not a dodge — it is exactly what is true of
      // it. The orchestrator is implemented and runs real work, so reporting
      // `hasImplementation: false` would understate it; and it coordinates
      // rather than executes, so reporting that it can take a task would
      // overstate it. `canHandle: false` says both at once.
      agents.register(def, {
        definition: def,
        canHandle: () => false,
        execute: async () => ({
          status: 'failed',
          summary: 'the orchestrator coordinates work; it does not execute delegated tasks',
          outputs: {},
        }),
      })
      continue
    }
    const make = implementations[def.id]
    if (make) { agents.register(def, make()); continue }
    // Everything else is `planned`, and `assertRegistrable` rejects any entry
    // that claims more than it has.
    agents.register(def)
  }

  for (const { definition, healthCheck } of toolRoster(deps)) {
    tools.register(definition, healthCheck)
  }

  const orchestrator = new FlowOrchestrator(store, bus, agents, tools, deps.graph)

  // Constructed, not started. Nothing autonomous should begin running as a
  // side effect of wiring an object graph — the daemon starts it explicitly,
  // and tests get one that sits still unless they call `tick`.
  const driver = new TaskDriver(
    store, orchestrator,
    { ...DEFAULT_DRIVER_CONFIG, ...(deps.driverConfig ?? {}) },
  )

  return { store, bus, agents, tools, orchestrator, driver }
}
