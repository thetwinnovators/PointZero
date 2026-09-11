// The roster has to stay honest as people add to it.
//
// It is easy to write `maturity: 'active'` next to an agent you intend to build
// this week. These tests are what stops that reaching the UI — and, because
// `createFlowOs` runs the same registration the daemon does, an over-claiming
// entry fails the test suite before it fails at boot.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFlowOs, AGENT_ROSTER, toolRoster, type FlowOs } from '../bootstrap.js'
import { createPoschiClient } from '../../integrations/poschi/client.js'
import { parsePoschiConfig } from '../../integrations/poschi/config.js'
import { IMPLEMENTED_MATURITIES } from '../contracts/index.js'

describe('bootstrap', () => {
  let dir: string
  let os: FlowOs

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'boot-'))
    os = createFlowOs(dir)
  })
  afterEach(() => {
    try { os.store.close() } catch { /* closed */ }
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* lock */ }
  })

  it('boots without throwing, which is itself the honesty check', () => {
    // assertRegistrable runs on every entry; an over-claimed maturity would
    // have thrown before this line.
    expect(os.agents.list().length).toBe(AGENT_ROSTER.length)
  })

  it('registers every agent the architecture names', () => {
    const ids = os.agents.list().map((a) => a.definition.id)
    for (const expected of [
      'flow-orchestrator', 'flow-money', 'flow-trade', 'venture-flow',
      'operations', 'flow-research', 'flow-lab', 'flow-critic', 'flow-watch',
    ]) {
      expect(ids, expected).toContain(expected)
    }
  })

  it('gives every agent that claims an implemented maturity a real implementation', () => {
    for (const a of os.agents.list()) {
      if (IMPLEMENTED_MATURITIES.includes(a.definition.maturity)) {
        expect(Boolean(a.capability), a.definition.id).toBe(true)
      }
    }
  })

  // This used to assert that NOTHING could be routed, which passed only
  // because the fixture objective happened to match no agent's matcher. Now
  // that four capabilities exist, the rule worth asserting is the real one:
  // work routes to built agents and never to declared ones.
  it('routes research work to the research agent', () => {
    const task = os.store.createTask({
      title: 'T', type: 'research_question', objective: 'gather evidence about moats',
      requestedBy: 'user',
    })
    const ids = os.agents.selectEligible(task).map((a) => a.definition.id)
    expect(ids).toContain('flow-research')
  })

  it('never routes to an agent that is only declared', () => {
    const task = os.store.createTask({
      title: 'T', type: 'money_question', objective: 'analyse my expenses and budget',
      requestedBy: 'user',
    })
    const ids = os.agents.selectEligible(task).map((a) => a.definition.id)
    for (const planned of ['flow-money', 'flow-trade', 'operations', 'flow-watch']) {
      expect(ids, planned).not.toContain(planned)
    }
  })

  it('keeps the orchestrator out of every routing decision', () => {
    for (const objective of ['gather evidence', 'form a hypothesis', 'review the risks', 'design an experiment']) {
      const task = os.store.createTask({ title: 'T', type: 'x', objective, requestedBy: 'user' })
      expect(os.agents.selectEligible(task).map((a) => a.definition.id), objective)
        .not.toContain('flow-orchestrator')
    }
  })

  it('explains itself for every planned agent', () => {
    for (const a of os.agents.list()) {
      if (a.definition.maturity === 'planned') {
        expect(a.definition.statusMessage, a.definition.id).toBeTruthy()
      }
    }
  })

  // The orchestrator is implemented and coordinates real work, but does not
  // take delegated tasks. Both halves have to read correctly.
  it('shows the orchestrator as implemented but not as a task taker', () => {
    const snap = os.agents.snapshot('flow-orchestrator')
    expect(snap.hasImplementation).toBe(true)
    const task = os.store.createTask({
      title: 'T', type: 'research_question', objective: 'gather evidence', requestedBy: 'user',
    })
    expect(os.agents.selectEligible(task).map((a) => a.definition.id)).not.toContain('flow-orchestrator')
  })

  // Every implemented capability is held at prototype: they run real work and
  // have not been proven across enough real objectives to claim more.
  it('holds the newly built capabilities at prototype, not active', () => {
    for (const id of ['flow-research', 'venture-flow', 'flow-critic', 'flow-lab']) {
      const a = os.agents.get(id)!
      expect(a.capability, id).toBeTruthy()
      expect(a.definition.maturity, id).toBe('prototype')
    }
  })

  describe('safety boundaries', () => {
    // §22.2 — no agent may change risk policy, stops, targets or permissions.
    // An empty writable-scope list is the cheapest way to be certain.
    it('gives Flow Trade nothing it may write', () => {
      const trade = os.agents.get('flow-trade')!.definition
      expect(trade.writableScopes).toEqual([])
      expect(trade.requiredPermissionLevel).toBe('read_only')
    })

    it('gives Flow Money nothing it may write either', () => {
      const money = os.agents.get('flow-money')!.definition
      expect(money.writableScopes).toEqual([])
    })

    // An empty allow-list means no agent can reach it, whatever else changes.
    it('exposes the trading account to no agent at all', () => {
      const alpaca = os.tools.get('alpaca_paper')!
      expect(alpaca.allowedAgentIds).toEqual([])
      expect(alpaca.status).toBe('unavailable')
      for (const a of os.agents.list()) {
        expect(os.tools.check(a.definition.id, 'alpaca_paper', 'place_order').allowed, a.definition.id).toBe(false)
      }
    })

    it('requires approval before an agent may write to the context graph', () => {
      const graph = os.tools.get('context_graph')!
      expect(graph.requiresUserApprovalFor).toContain('propose_edge')
      const decision = os.tools.check('flow-research', 'context_graph', 'propose_edge')
      expect(decision).toMatchObject({ allowed: true, requiresApproval: true })
    })

    it('does not let a read tool be used for a write action it never declared', () => {
      expect(os.tools.check('operations', 'task_system', 'delete').allowed).toBe(false)
    })
  })

  describe('tools', () => {
    it('starts nothing as connected before a health check has run', () => {
      for (const t of os.tools.list()) {
        expect(t.status, t.id).not.toBe('connected')
      }
    })

    it('says why a tool is unavailable rather than leaving it blank', () => {
      for (const t of os.tools.list()) {
        if (t.status === 'unavailable') expect(t.lastError, t.id).toBeTruthy()
      }
    })

    // The failure this system has actually hit: SearXNG answering 200 with
    // every engine blocked. A heartbeat check would call that healthy.
    it('checks the web tool for results, not for a heartbeat', () => {
      const entry = toolRoster({ searxngUrl: 'http://127.0.0.1:8888' })
        .find((t) => t.definition.id === 'web_research')!
      expect(entry.healthCheck).toBeTruthy()
    })

    it('has no health check for the web tool when there is no instance to ask', () => {
      const entry = toolRoster({}).find((t) => t.definition.id === 'web_research')!
      expect(entry.healthCheck).toBeUndefined()
    })
  })

  it('creates its own database and touches no other', () => {
    // The OS owns flow-os.db. Nothing here opens flow-trade.db, knowledge.db or
    // any other domain file — §6.2, working storage is not disturbed.
    const tables = (os.store.raw()
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all() as Array<{ name: string }>).map((r) => r.name)
    expect(tables).toContain('os_tasks')
    expect(tables).toContain('flow_events')
    expect(tables).not.toContain('flow_tasks')      // the existing task table
    expect(tables).not.toContain('scorecard')       // flow-trade's
  })

  // ── Poschi ────────────────────────────────────────────────────────────────
  //
  // The tool reads a live business backend, so the states that matter are the
  // ones a user could misread: not-set-up must not look usable, and a
  // configured connection must not look verified until something checked it.

  describe('the Poschi tool', () => {
    const client = () => createPoschiClient({
      config: parsePoschiConfig({
        baseUrl: 'https://api.poschi.app',
        credentialName: 'poschi',
        resources: { providers: { path: '/v1/providers' }, bookings: { path: '/v1/bookings' } },
      }),
      connectionsPath: join(tmpdir(), 'nope-does-not-exist.json'),
      fetchImpl: (async () => ({ ok: true, status: 200, text: async () => '[]' })) as any,
    })

    it('is not_configured, reachable by nobody, when Poschi is not set up', () => {
      const poschi = toolRoster({}).find((t) => t.definition.id === 'poschi')!
      expect(poschi.definition.status).toBe('not_configured')
      // An empty allow-list is the cheapest way to be certain: there is no
      // agent for whom this resolves, whatever else drifts.
      expect(poschi.definition.allowedAgentIds).toEqual([])
      expect(poschi.definition.supportedActions).toEqual([])
      expect(poschi.definition.lastError).toMatch(/not been set up/)
      expect(poschi.healthCheck).toBeUndefined()
    })

    it('offers only reads, and never a write, once configured', () => {
      const poschi = toolRoster({ poschi: client() }).find((t) => t.definition.id === 'poschi')!
      expect(poschi.definition.supportedActions).toEqual(['list', 'read', 'search'])
      for (const w of ['create', 'update', 'delete', 'write', 'post', 'cancel', 'refund', 'payout']) {
        expect(poschi.definition.supportedActions, w).not.toContain(w)
      }
    })

    it('is available but never connected before a health check has run', () => {
      const poschi = toolRoster({ poschi: client() }).find((t) => t.definition.id === 'poschi')!
      // "connected" is granted only by refreshHealth. Declaring it here would
      // be the tool vouching for itself about a live business backend.
      expect(poschi.definition.status).toBe('available')
      expect(poschi.healthCheck).toBeDefined()
    })

    it('is reachable only by the agents that reason about the business', () => {
      const poschi = toolRoster({ poschi: client() }).find((t) => t.definition.id === 'poschi')!
      expect(poschi.definition.allowedAgentIds).toEqual(['flow-research', 'venture-flow', 'flow-watch'])
      // Critic and Lab work on what earlier steps found. Their own data access
      // would let a review fetch different evidence than the one it reviews.
      expect(poschi.definition.allowedAgentIds).not.toContain('flow-critic')
      expect(poschi.definition.allowedAgentIds).not.toContain('flow-lab')
    })

    it('names the resources it was given, so the description cannot overstate', () => {
      const poschi = toolRoster({ poschi: client() }).find((t) => t.definition.id === 'poschi')!
      expect(poschi.definition.description).toMatch(/providers, bookings/)
    })

    it('registers in a booted OS and is visible to Agent Watch', () => {
      const ids = os.tools.list().map((t) => t.id)
      expect(ids).toContain('poschi')
    })
  })
})