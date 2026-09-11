// §32.8 — the whole loop, once, for real.
//
//   Goal → Plan → Task → Agent → Evidence → Critic → Approval → Experiment
//   → Outcome → Lesson → Memory Candidate → Context Graph → Agent Watch
//
// Everything here is the real thing: the real store writing to a real SQLite
// file, the real event bus, the real registries, the real orchestrator and the
// four real capabilities. The only stub is the network — a fake `search` and
// `readArticle`, because a test that depends on a third party's CAPTCHA is a
// test that fails for reasons having nothing to do with this code. (That is not
// hypothetical: the live run of this slice was blocked by exactly that.)
//
// Which makes the point of this file: prove the pipeline, not the internet.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFlowOs, type FlowOs } from '../bootstrap.js'
import type { AgentDeps } from '../agents/deps.js'

const SOURCES = [
  { host: 'a.com', title: 'How small teams price compliance tooling',
    body: 'Small teams cannot afford compliance tooling. ' },
  { host: 'b.org', title: 'Compliance spend among small vendors',
    body: 'Compliance costs rise steeply below fifty staff. ' },
  { host: 'c.net', title: 'Why compliance tooling is a myth for small teams',
    body: 'The pitfall here is that small teams rarely buy it. ' },
]

const deps = (over: Partial<AgentDeps> = {}): AgentDeps => ({
  search: async () => ({
    results: SOURCES.map((s) => ({
      title: s.title, url: `https://${s.host}/x`,
      content: 'A summary long enough to be worth fetching and reading.',
      engine: 'duckduckgo',
    })),
    unresponsive: [], allEnginesFailed: false,
  }),
  readArticle: async (url) => {
    const s = SOURCES.find((x) => url.includes(x.host))!
    return { url, title: s.title, text: s.body.repeat(80), markdown: '', wordCount: 900 }
  },
  isAllowedSource: () => ({ ok: true }),
  judgeArticle: () => ({ keep: true }),
  listVentureItems: () => [],
  ...over,
})

describe('end to end', () => {
  let dir: string
  let os: FlowOs
  const graphWrites: any[] = []

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'e2e-'))
    graphWrites.length = 0
    os = createFlowOs(dir, {
      agentDeps: deps(),
      graph: (input) => {
        graphWrites.push(input)
        return { nodeId: `node_${graphWrites.length}`, edgeId: undefined, pending: false }
      },
    })
  })
  afterEach(() => {
    try { os.store.close() } catch { /* closed */ }
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* lock */ }
  })

  /** Advance until the task settles or asks for something. */
  const runToRest = async (taskId: string, max = 10) => {
    for (let i = 0; i < max; i++) {
      const t = os.store.getTask(taskId)!
      if (['completed', 'cancelled', 'failed', 'blocked', 'waiting_for_approval'].includes(t.status)) return t
      await os.orchestrator.advance(taskId)
    }
    return os.store.getTask(taskId)!
  }

  it('carries one request from a goal to an approval request', async () => {
    // ── Goal ──
    const goal = os.store.createGoal({
      title: 'Increase monthly income', area: 'income', status: 'active',
      priority: 'high', linkedEntityIds: [], targetValue: 3000, currentValue: 0,
    })

    // ── Request → Plan → Task ──
    const task = await os.orchestrator.submitRequest({
      title: 'Find a practical income opportunity',
      objective: 'find and evaluate a practical income opportunity',
      type: 'venture_opportunity_evaluation',
      goalIds: [goal.id],
    })
    expect(task.planId).toBeTruthy()
    const plan = os.store.getPlan(task.planId!)!
    expect(plan.steps).toHaveLength(4)

    // ── Run it ──
    const settled = await runToRest(task.id)

    // ── Evidence, with provenance and disagreement kept ──
    const evidence = os.store.listEvidence({ taskId: task.id })
    expect(evidence.length).toBeGreaterThanOrEqual(3)
    expect(evidence.some((e) => e.stance === 'contradicts')).toBe(true)
    expect(evidence.every((e) => e.sourceRef.startsWith('https://'))).toBe(true)

    // ── Every agent actually ran ──
    const runs = os.store.listRuns({ taskId: task.id })
    const agentsRun = new Set(runs.map((r) => r.agentId))
    expect(agentsRun).toContain('flow-research')
    expect(agentsRun).toContain('venture-flow')
    expect(agentsRun).toContain('flow-critic')
    expect(agentsRun).toContain('flow-lab')

    // ── The Critic produced an independent review record ──
    const reviews = os.store.raw().prepare('SELECT * FROM critic_reviews').all() as any[]
    expect(reviews).toHaveLength(1)
    expect(reviews[0].recommendation).toBeTruthy()

    // ── An experiment exists, and it can fail ──
    const experiments = os.store.raw().prepare('SELECT * FROM flow_experiments').all() as any[]
    expect(experiments).toHaveLength(1)
    expect(JSON.parse(experiments[0].failure_criteria_json).length).toBeGreaterThan(0)
    expect(experiments[0].status).toBe('awaiting_approval')

    // ── And it stopped to ask ──
    expect(settled.status).toBe('waiting_for_approval')
    const pending = os.store.listApprovals({ status: 'pending' })
    expect(pending.some((a) => a.actionType === 'experiment_execution')).toBe(true)

    // ── The graph was offered what was learned ──
    expect(graphWrites.length).toBeGreaterThan(0)

    // ── Agent Watch can see all of it ──
    const events = os.store.listEvents({ taskId: task.id, limit: 100 }).map((e) => e.type)
    for (const expected of [
      'task_created', 'plan_created', 'agent_run_started', 'agent_run_completed',
      'research_evidence_created', 'experiment_created', 'approval_requested',
    ]) {
      expect(events, expected).toContain(expected)
    }
  })

  it('records the outcome and draws a lesson once the experiment is approved', async () => {
    const task = await os.orchestrator.submitRequest({
      title: 'Find a practical income opportunity',
      objective: 'find and evaluate a practical income opportunity',
      type: 'venture_opportunity_evaluation',
    })
    await runToRest(task.id)

    const approval = os.store.listApprovals({ status: 'pending' })
      .find((a) => a.actionType === 'experiment_execution')!
    expect(approval).toBeTruthy()

    await os.orchestrator.resolveApproval(approval.id, 'approved', 'go ahead')

    // Approving the last step completes the plan and the task.
    const after = await runToRest(task.id)
    expect(['completed', 'running']).toContain(after.status)

    const outcomes = os.store.listOutcomes()
    expect(outcomes.length).toBeGreaterThan(0)
    expect(outcomes[0]!.taskId).toBe(task.id)

    const lessons = os.store.listLessons()
    expect(lessons.length).toBeGreaterThan(0)
    // One outcome is an anecdote, and the lesson has to say so rather than
    // being promoted into a rule.
    expect(lessons[0]!.status).toBe('candidate')
    expect(lessons[0]!.supportingOutcomeCount).toBe(1)

    const types = os.store.listEvents({ limit: 200 }).map((e) => e.type)
    expect(types).toContain('outcome_recorded')
    expect(types).toContain('lesson_created')
  })

  // The whole point of the Critic is that a weak case does not sail through.
  it('stops before designing an experiment when the evidence is one voice', async () => {
    const oneVoice = createFlowOs(mkdtempSync(join(tmpdir(), 'e2e2-')), {
      agentDeps: deps({
        search: async () => ({
          results: [1, 2, 3].map((n) => ({
            title: `Piece ${n}`, url: `https://same.com/${n}`,
            content: 'A summary long enough to be worth fetching and reading.',
            engine: 'duckduckgo',
          })),
          unresponsive: [], allEnginesFailed: false,
        }),
        readArticle: async (url) => ({
          url, title: 'A supporting piece', text: 'Everything agrees here. '.repeat(80),
          markdown: '', wordCount: 900,
        }),
      }),
    })
    try {
      const task = await oneVoice.orchestrator.submitRequest({
        title: 'T', objective: 'find and evaluate an opportunity',
        type: 'venture_opportunity_evaluation',
      })
      for (let i = 0; i < 10; i++) {
        const t = oneVoice.store.getTask(task.id)!
        if (['completed', 'blocked', 'failed', 'waiting_for_approval'].includes(t.status)) break
        await oneVoice.orchestrator.advance(task.id)
      }
      const reviews = oneVoice.store.raw().prepare('SELECT * FROM critic_reviews').all() as any[]
      expect(reviews[0].recommendation).toBe('research_more')
    } finally {
      oneVoice.store.close()
    }
  })

  // The failure the live run actually hit, kept as a regression test.
  it('reports a dead search as broken and does not mark the agent as failing', async () => {
    const dead = createFlowOs(mkdtempSync(join(tmpdir(), 'e2e3-')), {
      agentDeps: deps({
        search: async () => ({
          results: [],
          unresponsive: [{ engine: 'duckduckgo', reason: 'CAPTCHA' }],
          allEnginesFailed: true,
        }),
      }),
    })
    try {
      const task = await dead.orchestrator.submitRequest({
        title: 'T', objective: 'find and evaluate an opportunity',
        type: 'venture_opportunity_evaluation',
      })
      await dead.orchestrator.advance(task.id)

      const after = dead.store.getTask(task.id)!
      expect(after.status).toBe('blocked')
      expect(after.statusMessage).toMatch(/not working/i)

      // The tool is down, not the agent. Agent Watch must point at the tool.
      const run = dead.store.listRuns({ taskId: task.id })[0]!
      expect(run.status).toBe('blocked')
      expect(dead.agents.snapshot('flow-research').status).not.toBe('error')
    } finally {
      dead.store.close()
    }
  })
})
