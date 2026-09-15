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
// Eight of nine capabilities are implemented behind the contract. Most are
// `prototype` — they run real work and have not been proven across enough real
// objectives to claim more. Flow Trade is `restricted`, which §10.2 defines as
// "available only under strict permission, safety, or policy controls", and is
// the honest label for something that reads a trading scorecard.
//
// Flow Money remains `planned`: its behaviour still lives inside its own
// module, and registering a shim that forwards to it would be exactly the
// "fabricated agent activity" the guardrails forbid.

import { join } from 'node:path'
import { FlowOsStore } from './store/flowOsStore.js'
import { FlowEventBus } from './events/eventBus.js'
import { AgentRegistry } from './registry/agentRegistry.js'
import { ToolRegistry, type HealthCheck } from './registry/toolRegistry.js'
import { FlowOrchestrator } from './orchestrator/orchestrator.js'
import { TaskDriver, DEFAULT_DRIVER_CONFIG, type DriverConfig } from './driver/taskDriver.js'
import type { AgentDefinition, ToolDefinition } from './contracts/index.js'
import type { AgentDeps } from './agents/deps.js'
// The probe and the search have to ask for the same engines, or the health
// check certifies a set nothing uses.
import { DEFAULT_ENGINES } from '../producers/searxng.js'
import type { PoschiClient } from '../integrations/poschi/client.js'
import { createFlowResearchAgent, FLOW_RESEARCH_DEFINITION } from './agents/flowResearchAgent.js'
import { createFlowInboxAgent, FLOW_INBOX_DEFINITION } from './agents/flowInboxAgent.js'
import { createVentureFlowAgent, VENTURE_FLOW_DEFINITION } from './agents/ventureFlowAgent.js'
import { createFlowCriticAgent, FLOW_CRITIC_DEFINITION } from './agents/flowCriticAgent.js'
import { createFlowLabAgent, FLOW_LAB_DEFINITION } from './agents/flowLabAgent.js'
import {
  createPoschiIntelligenceAgent, POSCHI_INTELLIGENCE_DEFINITION,
} from './agents/poschiIntelligenceAgent.js'
import { createFlowWatchAgent, FLOW_WATCH_DEFINITION } from './agents/flowWatchAgent.js'
import { createOperationsAgent, OPERATIONS_DEFINITION } from './agents/operationsAgent.js'
import { createFlowTradeAgent, FLOW_TRADE_DEFINITION } from './agents/flowTradeAgent.js'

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
  POSCHI_INTELLIGENCE_DEFINITION,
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
  FLOW_TRADE_DEFINITION,
  OPERATIONS_DEFINITION,
  FLOW_WATCH_DEFINITION,
  FLOW_INBOX_DEFINITION,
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
  /** The Poschi backend, when one is configured. Null means not set up, which
   *  is a different state from unreachable and is reported as such. */
  poschi?: PoschiClient | null
  /** Metadata-only mailbox search. Absent when Google is not connected. */
  searchMailbox?: (p: { query: string; maxResults?: number }) => Promise<{ threads: unknown[] }>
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
      //
      // It asks for DEFAULT_ENGINES specifically. Without that parameter the
      // probe used the instance's own default engine set, which is not the set
      // the research agent searches with — so the health check was certifying
      // something other than the thing it gates. On this instance those two
      // sets disagree completely, and a green tool with a failing search is
      // worse than a red one.
      healthCheck: deps.searxngUrl
        ? async () => {
            const params = new URLSearchParams({
              q: 'test', format: 'json', language: 'en', engines: DEFAULT_ENGINES.join(','),
            })
            const url = `${deps.searxngUrl!.replace(/\/+$/, '')}/search?${params}`
            const res = await fetch(url, { signal: AbortSignal.timeout(12_000) })
            if (!res.ok) return { ok: false, detail: `HTTP ${res.status}` }
            const body: any = await res.json()
            const down = (body?.unresponsive_engines ?? []).length
            const results = (body?.results ?? []).length
            // Zero results is a failure however it arrived. A probe that passes
            // only on a reported refusal would call a silently-empty instance
            // healthy, which is the exact state this search was stuck in.
            if (results === 0) {
              return { ok: false, detail: `no engine returned a result (${down} unresponsive)` }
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
      /**
       * The user's mailbox, read-only and asked for every time.
       *
       * `requiresUserApprovalFor` lists the only action there is, which is the
       * point: there is no unattended path to this tool. The mailbox is the
       * most personal thing the system can reach and, unlike a web page, what
       * an agent sees here cannot be un-seen — it enters runs and events.
       *
       * Read-only in the way that binds: `search` is the only supported action,
       * and the adapter behind it has no send, draft or delete verb to reach.
       */
      definition: {
        id: 'mailbox', name: 'Mailbox',
        description: 'Searches your mail by sender, subject and date. Reads no message bodies and sends nothing.',
        category: 'communication', status: 'available',
        supportedActions: ['search'],
        allowedAgentIds: ['flow-inbox'],
        requiresUserApprovalFor: ['search'],
      },
      // Connected or not, asked of the thing itself. A tool that reports
      // available while the token has expired sends an agent to find out the
      // hard way, and the agent then reports it as a failed search.
      healthCheck: deps.searchMailbox
        ? async () => {
            try {
              await deps.searchMailbox!({ query: 'in:anywhere', maxResults: 1 })
              return { ok: true }
            } catch (e: any) {
              return { ok: false, detail: String(e?.message ?? e).slice(0, 120) }
            }
          }
        : undefined,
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
      /**
       * The user's own Poschi backend.
       *
       * Read-only, and the definition says so in the only way that binds: the
       * supported actions are reads, and the client behind it has no write verb
       * to reach. An agent cannot change a booking, a payout or a provider
       * policy because there is no code path by which it could.
       *
       * The allow-list is the three agents that reason about the business.
       * Flow Critic and Flow Lab are deliberately absent — they work on what
       * earlier steps found, and giving them their own data access would let a
       * review quietly go and fetch different evidence than the one it is
       * reviewing.
       */
      definition: {
        id: 'poschi',
        name: 'Poschi',
        description: deps.poschi
          ? `Read-only access to the Poschi backend: ${deps.poschi.resources().map((r) => r.name).join(', ')}.`
          : 'The user\'s Poschi backend. Read-only.',
        category: 'storage',
        // Never `connected` from here. Only a health check that actually ran
        // can grant that, which for a live business backend is the difference
        // between "we think it works" and "it answered".
        status: deps.poschi ? 'available' : 'not_configured',
        supportedActions: deps.poschi ? ['list', 'read', 'search'] : [],
        allowedAgentIds: deps.poschi ? ['flow-research', 'venture-flow', 'flow-watch'] : [],
        requiresUserApprovalFor: [],
        lastError: deps.poschi
          ? undefined
          : 'No poschi.json in ~/.flowagent — the connection has not been set up yet.',
      },
      healthCheck: deps.poschi
        ? async () => {
            const h = await deps.poschi!.health()
            return { ok: h.ok, detail: h.detail }
          }
        : undefined,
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
  /** The Poschi backend. Absent or null when it has not been configured, which
   *  the tool reports as `not_configured` rather than as an error. */
  poschi?: PoschiClient | null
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
    'poschi-intelligence': () => createPoschiIntelligenceAgent(),
    'flow-watch':    () => createFlowWatchAgent(store),
    'operations':    () => createOperationsAgent({ listTasks: agentDeps.listScheduledTasks }),
    'flow-trade':    () => createFlowTradeAgent({ listScorecard: agentDeps.listScorecard }),
    'flow-inbox':    () => createFlowInboxAgent({
      searchMailbox: agentDeps.searchMailbox,
      readMailText: agentDeps.readMailText,
      summarise: agentDeps.summarise,
    }),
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

  for (const { definition, healthCheck } of toolRoster({ ...deps, searchMailbox: agentDeps.searchMailbox })) {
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
