// The driver is mostly restraint, so the tests are mostly about what it
// declines to do.
//
// The one that matters most: a blocked task must not be retried every tick.
// That is not hypothetical — Flow Research is blocked on this machine right now
// because SearXNG's engines are CAPTCHA-blocked upstream, and a driver without
// backoff would hammer an endpoint that is already refusing us.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FlowOsStore } from '../../store/flowOsStore.js'
import { FlowEventBus } from '../../events/eventBus.js'
import { AgentRegistry } from '../../registry/agentRegistry.js'
import { ToolRegistry } from '../../registry/toolRegistry.js'
import { FlowOrchestrator, MAX_ATTEMPTS } from '../../orchestrator/orchestrator.js'
import {
  TaskDriver, DEFAULT_DRIVER_CONFIG, backoffFor, retryDue, retriesExhausted, progressFingerprint,
  type DriverConfig,
} from '../taskDriver.js'
import {
  createFlowResearchAgent, FLOW_RESEARCH_DEFINITION,
} from '../../agents/flowResearchAgent.js'
import type { AgentDefinition, AgentResult, FlowAgentCapability } from '../../contracts/index.js'

/** The store stamps `updatedAt` with real wall-clock time, and backoff is
 *  derived from it. An injected driver clock would disagree with the store's,
 *  so these tests use real time with very small backoffs instead — which also
 *  exercises the arithmetic the daemon actually runs. */
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const definition = (over: Partial<AgentDefinition> = {}): AgentDefinition => ({
  id: 'worker', name: 'Worker', shortName: 'W',
  category: 'learning', maturity: 'active', description: '', capabilities: [],
  readableScopes: [], writableScopes: [],
  requiredPermissionLevel: 'recommendation',
  supportsBackgroundExecution: true, canCreateChildTasks: false,
  canCreateMemoryCandidates: false, canRequestApproval: true,
  toolIds: [], status: 'available', ...over,
})

const cap = (result: () => AgentResult, def = definition()): FlowAgentCapability => ({
  definition: def,
  canHandle: () => true,
  execute: async () => result(),
})

describe('backoff', () => {
  const cfg = DEFAULT_DRIVER_CONFIG

  it('grows with each attempt', () => {
    expect(backoffFor(1, cfg)).toBe(cfg.baseBackoffMs)
    expect(backoffFor(2, cfg)).toBe(cfg.baseBackoffMs * 2)
    expect(backoffFor(3, cfg)).toBe(cfg.baseBackoffMs * 4)
  })

  it('stops at the ceiling rather than growing forever', () => {
    expect(backoffFor(50, cfg)).toBe(cfg.maxBackoffMs)
  })

  it('treats a first attempt as the base wait, not zero', () => {
    expect(backoffFor(0, cfg)).toBe(cfg.baseBackoffMs)
  })

  // Derived from persisted fields, so a restart during an outage does not come
  // back and immediately hammer whatever was failing.
  it('is due only once the wait has elapsed', () => {
    const at = (iso: string) => ({ updatedAt: iso, attempts: 1 } as any)
    const t0 = new Date('2026-01-01T00:00:00Z')
    expect(retryDue(at('2026-01-01T00:00:00Z'), cfg, t0)).toBe(false)
    expect(retryDue(at('2026-01-01T00:00:00Z'), cfg, new Date('2026-01-01T00:00:59Z'))).toBe(false)
    expect(retryDue(at('2026-01-01T00:00:00Z'), cfg, new Date('2026-01-01T00:01:01Z'))).toBe(true)
  })

  it('does not fire on an unparseable timestamp', () => {
    expect(retryDue({ updatedAt: 'nonsense', attempts: 1 } as any, cfg, new Date())).toBe(false)
  })
})

describe('retriesExhausted', () => {
  // A ceiling of 2 means two executions: the first, and one more in case the
  // first hit something transient. The boundary is where an off-by-one would
  // either allow a third go or refuse the second.
  it('allows the second attempt and refuses the third', () => {
    const cfg = { maxAttempts: 2 }
    expect(retriesExhausted({ attempts: 0 }, cfg)).toBe(false)
    expect(retriesExhausted({ attempts: 1 }, cfg)).toBe(false)
    expect(retriesExhausted({ attempts: 2 }, cfg)).toBe(true)
  })

  // A task that ran up a count under an older, looser ceiling is over this one
  // immediately rather than being granted the difference.
  it('holds for a task already past the ceiling', () => {
    expect(retriesExhausted({ attempts: 49 }, { maxAttempts: 2 })).toBe(true)
  })
})

describe('TaskDriver', () => {
  let dir: string
  let store: FlowOsStore
  let orch: FlowOrchestrator
  let agents: AgentRegistry

  const cfg = (over: Partial<DriverConfig> = {}): DriverConfig => ({
    ...DEFAULT_DRIVER_CONFIG, ...over,
  })

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'driver-'))
    store = new FlowOsStore(join(dir, 'flow-os.db'))
    const bus = new FlowEventBus(store, () => {})
    agents = new AgentRegistry(store)
    orch = new FlowOrchestrator(store, bus, agents, new ToolRegistry())
  })
  afterEach(() => {
    try { store.close() } catch { /* closed */ }
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* lock */ }
  })

  const driver = (c: Partial<DriverConfig> = {}) =>
    new TaskDriver(store, orch, cfg(c))

  const task = () => orch.submitRequest({ title: 'T', objective: 'do a thing', type: 'lookup' })

  const completes = () => agents.register(definition(), cap(() => ({
    status: 'completed', summary: 'done', outputs: {},
  })))

  it('advances a queued task without anyone clicking', async () => {
    completes()
    const t = await task()
    const r = await driver().tick()
    expect(r.advanced).toContain(t.id)
    expect(store.getTask(t.id)!.status).toBe('completed')
  })

  it('does nothing when there is nothing to do', async () => {
    const r = await driver().tick()
    expect(r.advanced).toHaveLength(0)
  })

  // The failure this whole file exists to prevent.
  describe('backing off blocked work', () => {
    const blocks = () => agents.register(definition(), cap(() => ({
      status: 'blocked', summary: 'every engine refused', outputs: {},
    })))

    it('does not retry a blocked task on the very next tick', async () => {
      blocks()
      const t = await task()
      const d = driver()

      await d.tick()
      expect(store.getTask(t.id)!.status).toBe('blocked')

      const second = await d.tick()
      expect(second.advanced).not.toContain(t.id)
      expect(second.skipped.find((s) => s.taskId === t.id)?.reason).toBe('backing_off')
    })

    it('retries once the backoff has elapsed', async () => {
      blocks()
      const t = await task()
      const d = driver({ baseBackoffMs: 40 })
      await d.tick()

      await sleep(60)
      const again = await d.tick()
      expect(again.advanced).toContain(t.id)
    })

    // Retrying something that cannot succeed is a loop, not persistence.
    it('never retries an unrecoverable failure', async () => {
      const t = await task()
      store.updateTaskStatus(t.id, 'running')
      store.updateTaskStatus(t.id, 'failed', { error: { message: 'not permitted', recoverable: false } })

      const r = await driver({ baseBackoffMs: 0 }).tick()
      expect(r.advanced).not.toContain(t.id)
      expect(r.skipped.find((s) => s.taskId === t.id)?.reason).toBe('unrecoverable')
    })

    // ── The 49-attempt task ──
    //
    // One task on the live machine reached 49 attempts and 177 identical
    // blocked runs, one every thirty minutes for four days: Flow Lab being
    // asked to design an experiment around a hypothesis already found
    // untestable, which had not changed between any two attempts because
    // nothing re-runs upstream.
    //
    // The in-memory stall counter was the only brake, and it is deliberately
    // not persisted — so every daemon restart handed the dead task another
    // three goes. Meanwhile the card had been reading "this will not clear on
    // its own" the whole time, from the same judgement the driver never asked
    // for.
    const blocksForever = () => agents.register(definition(), cap(() => ({
      status: 'blocked',
      summary: 'The hypothesis is not testable, so there is nothing to design an experiment around.',
      outputs: {},
      shortfall: {
        kind: 'evidence' as const,
        needed: 'a hypothesis stated so that some observation could contradict it',
        had: 'a hypothesis with no measurable claim',
        selfClearing: false,
      },
    })))

    it('stops driving a blockage an agent declared will not clear', async () => {
      blocksForever()
      const t = await task()
      const d = driver({ baseBackoffMs: 20 })

      await d.tick()
      expect(store.getTask(t.id)!.status).toBe('blocked')

      await sleep(40)
      const again = await d.tick()
      expect(again.advanced).not.toContain(t.id)
      expect(again.skipped.find((s) => s.taskId === t.id)?.reason).toBe('unrecoverable')
    })

    it('keeps refusing it however many ticks pass', async () => {
      blocksForever()
      const t = await task()
      const d = driver({ baseBackoffMs: 0 })
      await d.tick()

      for (let i = 0; i < 5; i++) {
        const r = await d.tick()
        expect(r.advanced, `tick ${i}`).not.toContain(t.id)
      }
      // One run for the first attempt, and nothing after it.
      expect(store.listRuns({ taskId: t.id })).toHaveLength(1)
      expect(store.getTask(t.id)!.attempts).toBe(1)
    })

    // A CAPTCHA'd search clears on its own. Writing that off would be the same
    // mistake in the other direction.
    it('still retries a blockage that may clear by itself', async () => {
      agents.register(definition(), cap(() => ({
        status: 'blocked', summary: 'every engine refused', outputs: {},
        shortfall: {
          kind: 'tool_access' as const,
          needed: 'a search engine that answers',
          had: 'every engine returned a CAPTCHA',
          selfClearing: true,
        },
      })))
      const t = await task()
      const d = driver({ baseBackoffMs: 20 })
      await d.tick()

      await sleep(40)
      expect((await d.tick()).advanced).toContain(t.id)
    })

    // Null is not false. A task nobody annotated keeps its retries, because
    // writing one off on missing information is the failure the blockage report
    // exists to avoid.
    it('keeps retrying when no run said either way', async () => {
      blocks()
      const t = await task()
      const d = driver({ baseBackoffMs: 20 })
      await d.tick()

      await sleep(40)
      expect((await d.tick()).advanced).toContain(t.id)
    })

    it('does retry a recoverable failure once it is due', async () => {
      let fail = true
      agents.register(definition(), cap(() => (fail
        ? { status: 'failed', summary: 'transient', outputs: {} }
        : { status: 'completed', summary: 'done', outputs: {} })))
      const t = await task()
      const d = driver({ baseBackoffMs: 40 })
      await d.tick()
      expect(store.getTask(t.id)!.status).toBe('failed')

      fail = false
      await sleep(60)
      await d.tick()
      expect(store.getTask(t.id)!.status).toBe('completed')
    })
  })

  // ── The attempt cap ────────────────────────────────────────────────────────
  //
  // The stall guard already limited retries, and it was not enough twice, for
  // the same reason both times: it lives in memory. One task reached 49
  // attempts because each daemon restart handed it a fresh allowance, and a
  // hopeless web search got two extra goes when the daemon was restarted for an
  // unrelated reason mid-backoff.
  //
  // So the cap is counted from the task's persisted `attempts`, and the test
  // that matters most is the one where the driver is thrown away and rebuilt.
  describe('the attempt cap', () => {
    const blocks = () => agents.register(definition(), cap(() => ({
      status: 'blocked', summary: 'nothing cleared the bar', outputs: {},
    })))

    it('executes a failing task twice and then stops', async () => {
      blocks()
      const t = await task()
      const d = driver({ baseBackoffMs: 10, maxAttempts: 2 })

      await d.tick()
      expect(store.getTask(t.id)!.attempts).toBe(1)

      await sleep(30)
      await d.tick()
      expect(store.getTask(t.id)!.attempts).toBe(2)

      await sleep(60)
      const third = await d.tick()
      expect(third.advanced).not.toContain(t.id)
      expect(third.skipped.find((s) => s.taskId === t.id)?.reason).toBe('attempt_limit')
      expect(store.listRuns({ taskId: t.id })).toHaveLength(2)
    })

    it('stays stopped however many ticks pass', async () => {
      blocks()
      const t = await task()
      const d = driver({ baseBackoffMs: 0, maxAttempts: 2 })
      await d.tick()
      await d.tick()

      for (let i = 0; i < 10; i++) await d.tick()
      expect(store.getTask(t.id)!.attempts).toBe(2)
      expect(store.listRuns({ taskId: t.id })).toHaveLength(2)
    })

    // The whole reason the count is read off the task. A restarted daemon
    // builds a new driver with empty in-memory state; if the ceiling lived
    // there, this is the moment it would silently reset.
    it('survives a restart, because the count is on the task and not in memory', async () => {
      blocks()
      const t = await task()

      const before = driver({ baseBackoffMs: 0, maxAttempts: 2 })
      await before.tick()
      await before.tick()
      expect(store.getTask(t.id)!.attempts).toBe(2)

      // The restart: everything the old driver remembered is gone.
      const after = driver({ baseBackoffMs: 0, maxAttempts: 2 })
      const r = await after.tick()
      expect(r.advanced).not.toContain(t.id)
      expect(r.skipped.find((s) => s.taskId === t.id)?.reason).toBe('attempt_limit')
      expect(store.listRuns({ taskId: t.id })).toHaveLength(2)
    })

    it('does not stop a task that is getting somewhere', async () => {
      completes()
      const t = await task()
      const r = await driver({ maxAttempts: 2 }).tick()
      expect(r.advanced).toContain(t.id)
      expect(store.getTask(t.id)!.status).toBe('completed')
    })

    // ── The cap must never cut off work in progress ──
    //
    // A plan runs many steps under ONE `attempts`, because the task stays
    // `running` throughout and the store counts entries into that status, not
    // advances. So the cap is checked only inside the retryable branch: a task
    // that is still going is never a candidate for it, whatever its count.
    //
    // Had it been checked for every status instead, it would have cut off every
    // task with more than two steps — which is most real work, and a far worse
    // bug than the loop it was added to stop. Forced high here rather than
    // built up over a long plan, because what is being tested is where the
    // check sits, and a plan would test the planner as well.
    it('never stops a task that is still going, whatever its count', async () => {
      completes()
      const t = await task()
      store.updateTaskStatus(t.id, 'running')
      store.raw().prepare('UPDATE os_tasks SET attempts = 99 WHERE id = ?').run(t.id)

      const r = await driver({ maxAttempts: 2 }).tick()
      expect(r.skipped.find((s) => s.taskId === t.id)?.reason).not.toBe('attempt_limit')
      expect(r.advanced).toContain(t.id)
    })

    // One ceiling, not two. The driver stopping at a number the orchestrator
    // would still say yes to — or the reverse — is the sort of disagreement
    // nobody sees until a task stops at a figure nothing on screen mentions.
    it('shares its ceiling with the orchestrator rather than declaring one', () => {
      expect(DEFAULT_DRIVER_CONFIG.maxAttempts).toBe(MAX_ATTEMPTS)
    })

    // `unrecoverable` says the work cannot succeed; `attempt_limit` says only
    // that we stopped asking. When both are true the first is the more useful
    // answer, and a skip list that reported the vaguer one would be worse.
    it('reports the more informative reason when a task is both', async () => {
      agents.register(definition(), cap(() => ({
        status: 'blocked', summary: 'not testable', outputs: {},
        shortfall: {
          kind: 'evidence' as const,
          needed: 'a testable hypothesis', had: 'none',
          selfClearing: false,
        },
      })))
      const t = await task()
      const d = driver({ baseBackoffMs: 0, maxAttempts: 1 })
      await d.tick()
      expect((await d.tick()).skipped.find((s) => s.taskId === t.id)?.reason).toBe('unrecoverable')
    })

    it('ships with a ceiling of two', () => {
      expect(DEFAULT_DRIVER_CONFIG.maxAttempts).toBe(2)
    })

    // The number the user asked for, asserted where it is declared, so raising
    // it has to be deliberate rather than incidental.
    it('is two everywhere, not just in the driver', () => {
      expect(MAX_ATTEMPTS).toBe(2)
    })
  })

  // ── The real agent, through the real driver ────────────────────────────────
  //
  // Every piece of the higgsfield loop was individually correct. Flow Research
  // refused to invent an answer; the driver honoured `selfClearing`; the
  // blockage report carried it faithfully. The loop lived in the composition —
  // one `true` that nothing else was in a position to question.
  //
  // So this drives the actual agent rather than a stand-in. A stand-in returning
  // a hand-written shortfall tests my opinion of what the agent returns, which
  // is exactly the thing that was wrong.
  describe('Flow Research, driven for real', () => {
    /** A healthy search whose results are all rejected — engines answering,
     *  pages fetched and read, nothing about the subject. The live case. */
    const searchWorksButNothingMatches = () => agents.register(
      FLOW_RESEARCH_DEFINITION,
      createFlowResearchAgent({
        search: async () => ({
          results: [{
            title: 'Unrelated', url: 'https://a.com/x', engine: 'duckduckgo',
            content: 'A summary long enough to be considered for reading by the filter.',
          }],
          unresponsive: [], allEnginesFailed: false,
        }),
        readArticle: async (url) => ({
          url, title: 'Unrelated', text: 'Some body text. '.repeat(60), markdown: '', wordCount: 800,
        }),
        isAllowedSource: () => ({ ok: true }),
        judgeArticle: () => ({ keep: false, reason: 'off subject' }),
      }) as any,
    )

    /**
     * A task Flow Research will actually take.
     *
     * `canHandle` matches on words like "find out" and "gather", and the first
     * version of this fixture used the live task's bare wording — which the
     * agent declines, so the orchestrator blocked it for having no agent at
     * all and the test passed through a completely different branch. `lookup`
     * keeps it plan-free, so the agent runs directly rather than through a
     * template whose steps want tools this registry has not got.
     *
     * The subject moved off mail for the same reason, a second time. The
     * reworded objective still said "emails", and Flow Research now declines
     * any question about the owner's own mailbox — so the fixture would once
     * again have been exercising "no agent took it" rather than "the agent ran
     * and found nothing usable", which is the branch these tests are about.
     * See `agents/__tests__/mailGoesToTheMailbox.test.ts` for that rule.
     */
    const researchTask = () => orch.submitRequest({
      title: 'how many launches did higgsfield announce?',
      objective: 'find out how many product launches higgsfield announced',
      type: 'lookup',
    })

    it('runs it once and never again', async () => {
      searchWorksButNothingMatches()
      const t = await researchTask()
      const d = driver({ baseBackoffMs: 0, maxAttempts: 99 })

      await d.tick()
      expect(store.getTask(t.id)!.status).toBe('blocked')

      // maxAttempts is lifted deliberately: if the cap were what stopped this,
      // the test would pass with `selfClearing` still wrong.
      for (let i = 0; i < 5; i++) {
        const r = await d.tick()
        expect(r.advanced, `tick ${i}`).not.toContain(t.id)
        expect(r.skipped.find((s) => s.taskId === t.id)?.reason, `tick ${i}`).toBe('unrecoverable')
      }
      expect(store.listRuns({ taskId: t.id })).toHaveLength(1)
    })

    it('keeps retrying when the engines are the problem', async () => {
      agents.register(FLOW_RESEARCH_DEFINITION, createFlowResearchAgent({
        search: async () => ({
          results: [], unresponsive: [{ engine: 'duckduckgo', reason: 'CAPTCHA' }], allEnginesFailed: true,
        }),
        readArticle: async (url) => ({ url, title: '', text: '', markdown: '', wordCount: 0 }),
      }) as any)
      const t = await researchTask()
      const d = driver({ baseBackoffMs: 20, maxAttempts: 99 })
      await d.tick()

      await sleep(40)
      // The other half of the distinction. A CAPTCHA does clear, and writing
      // this one off would be the same mistake pointing the other way.
      expect((await d.tick()).advanced).toContain(t.id)
    })
  })

  describe('limits', () => {
    it('never advances more than the per-tick budget', async () => {
      completes()
      for (let i = 0; i < 6; i++) await task()
      const r = await driver({ maxAdvancesPerTick: 2 }).tick()
      expect(r.advanced).toHaveLength(2)
      expect(r.skipped.some((s) => s.reason === 'budget')).toBe(true)
    })

    it('leaves the rest for the next tick rather than dropping them', async () => {
      completes()
      for (let i = 0; i < 4; i++) await task()
      const d = driver({ maxAdvancesPerTick: 2 })
      await d.tick()
      await d.tick()
      expect(store.listTasks({ status: ['completed'], limit: 10 })).toHaveLength(4)
    })

    // A tick that overran its interval means the work is slower than the tick;
    // starting a second pass would advance the same tasks twice.
    it('refuses to run two passes at once', async () => {
      let running = 0
      let maxSeen = 0
      agents.register(definition(), cap(() => {
        running++
        maxSeen = Math.max(maxSeen, running)
        running--
        return { status: 'completed', summary: 'done', outputs: {} }
      }))
      for (let i = 0; i < 3; i++) await task()
      const d = driver()
      await Promise.all([d.tick(), d.tick(), d.tick()])
      expect(maxSeen).toBe(1)
    })
  })

  describe('things it will not drive', () => {
    it('leaves a task waiting on a person alone', async () => {
      agents.register(definition(), cap(() => ({
        status: 'completed', summary: 'x', outputs: {},
        approvalRequests: [{ title: 'Send an email', actionType: 'external_communication' }],
      })))
      const t = await task()
      const d = driver()
      await d.tick()
      expect(store.getTask(t.id)!.status).toBe('waiting_for_approval')

      const second = await d.tick()
      expect(second.advanced).not.toContain(t.id)
      expect(second.skipped.find((s) => s.taskId === t.id)?.reason).toBe('waiting_for_approval')
    })

    it('leaves finished work alone', async () => {
      completes()
      const t = await task()
      await driver().tick()
      const r = await driver().tick()
      expect(r.advanced).not.toContain(t.id)
    })

    // Advancing forever at zero yield is not progress, it is a loop with a
    // longer period.
    it('gives up on a task that stops making progress', async () => {
      // Never settles and never moves: status stays queued, nothing changes.
      agents.register(definition(), cap(() => ({
        status: 'blocked', summary: 'stuck', outputs: {},
      })))
      const t = await task()
      // The attempt cap would otherwise stop this at two executions, before the
      // stall guard ever counts to its limit. Lifted here because the stall
      // guard is what is under test — it still earns its place, catching a task
      // that advances while `running` without getting anywhere, which never
      // increments `attempts` and so never reaches the cap at all.
      const d = driver({ baseBackoffMs: 0, maxStalledAdvances: 2, maxAttempts: 99 })

      // Tick one moves it queued → blocked, which is real movement.
      await d.tick()
      // Ticks two and three retry and change nothing: two stalls, tolerated.
      await sleep(10); await d.tick()
      await sleep(10); await d.tick()
      // By the fourth it has reached the limit and is left alone.
      await sleep(10)
      const fourth = await d.tick()

      expect(fourth.skipped.find((s) => s.taskId === t.id)?.reason).toBe('stalled')
      expect(fourth.advanced).not.toContain(t.id)
      expect(d.status().stalled).toContain(t.id)
    })

    it('does not count real movement as a stall', async () => {
      completes()
      const t = await task()
      const d = driver({ maxStalledAdvances: 1 })
      await d.tick()
      expect(d.status().stalled).not.toContain(t.id)
    })
  })

  describe('the off switch', () => {
    it('does nothing at all while paused', async () => {
      completes()
      const t = await task()
      const d = driver()
      d.pause()
      const r = await d.tick()
      expect(r.advanced).toHaveLength(0)
      expect(store.getTask(t.id)!.status).toBe('queued')
    })

    it('picks back up when resumed', async () => {
      completes()
      const t = await task()
      const d = driver()
      d.pause()
      await d.tick()
      d.resume()
      await d.tick()
      expect(store.getTask(t.id)!.status).toBe('completed')
    })

    // Pausing and resuming is an explicit "try again", and honouring it beats
    // making the user wonder why nothing happened.
    it('forgives a stalled task on resume', async () => {
      agents.register(definition(), cap(() => ({ status: 'blocked', summary: 'stuck', outputs: {} })))
      const t = await task()
      const d = driver({ baseBackoffMs: 0, maxStalledAdvances: 1 })
      await d.tick()
      await sleep(10)
      await d.tick()
      expect(d.status().stalled).toContain(t.id)

      d.pause(); d.resume()
      expect(d.status().stalled).not.toContain(t.id)
    })

    it('reports whether it is running', () => {
      const d = driver()
      expect(d.status().running).toBe(false)
      d.start()
      expect(d.status().running).toBe(true)
      d.stop()
      expect(d.status().running).toBe(false)
    })
  })

  describe('resilience', () => {
    // One bad task must not stop the tick for every other one.
    it('keeps going when one task errors', async () => {
      completes()
      const good = await task()
      const bad = await task()
      // A task pointing at a plan that is not there makes advance throw.
      store.updateTaskStatus(bad.id, 'queued', { planId: 'plan_missing' })

      const r = await driver().tick()
      expect(r.errors.some((e) => e.taskId === bad.id)).toBe(true)
      expect(store.getTask(good.id)!.status).toBe('completed')
    })
  })

  describe('progressFingerprint', () => {
    // Including `attempts` here made every retry look like progress, so the
    // stall guard never fired on the one thing it exists to catch: a task that
    // blocks, retries, and blocks again.
    it('does not count another attempt as progress', async () => {
      const t = store.createTask({ title: 'T', type: 'x', objective: 'o', requestedBy: 'user' })
      const before = progressFingerprint(store, t)
      store.updateTaskStatus(t.id, 'running')
      store.updateTaskStatus(t.id, 'blocked')
      const blocked = store.getTask(t.id)!
      const afterFirst = progressFingerprint(store, blocked)
      // Second attempt, same outcome: more attempts, no movement.
      store.updateTaskStatus(t.id, 'running')
      store.updateTaskStatus(t.id, 'blocked')
      expect(store.getTask(t.id)!.attempts).toBeGreaterThan(blocked.attempts)
      expect(progressFingerprint(store, store.getTask(t.id)!)).toBe(afterFirst)
      expect(afterFirst).not.toBe(before)
    })

    it('changes when the task moves', async () => {
      completes()
      const t = await task()
      const before = progressFingerprint(store, t)
      await driver().tick()
      expect(progressFingerprint(store, store.getTask(t.id)!)).not.toBe(before)
    })

    // A task stays `running` across a whole plan, so status alone would read
    // four genuine steps as four stalls.
    it('notices a plan step completing even when the status does not change', async () => {
      const t = store.createTask({ title: 'T', type: 'x', objective: 'o', requestedBy: 'user' })
      const plan = store.createPlan(
        { objective: 'o', goalIds: [], constraints: [], requiredApprovals: [], status: 'active' },
        [
          { order: 1, objective: 'a', requiredToolIds: [], dependsOnStepIds: [], completionCriteria: [], status: 'pending' },
          { order: 2, objective: 'b', requiredToolIds: [], dependsOnStepIds: [], completionCriteria: [], status: 'pending' },
        ],
      )
      const linked = store.updateTaskStatus(t.id, 'running', { planId: plan.id })
      const before = progressFingerprint(store, linked)
      store.updateStep(plan.steps[0]!.id, { status: 'completed' })
      expect(progressFingerprint(store, store.getTask(t.id)!)).not.toBe(before)
    })
  })
})

// Found by running the driver against the live daemon while SearXNG was
// blocked: the task backed off and retried correctly, but the plan never
// recovered. A step marked `blocked` is never `ready`, so the retry found
// nothing runnable and blocked again on a different message — which made the
// whole backoff mechanism decorative for planned work.
describe('a retry un-blocks the plan', () => {
  let dir: string
  let store: FlowOsStore
  let orch: FlowOrchestrator
  let agents: AgentRegistry

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'unblock-'))
    store = new FlowOsStore(join(dir, 'flow-os.db'))
    const bus = new FlowEventBus(store, () => {})
    agents = new AgentRegistry(store)
    // The venture template's first step requires web_research. Without it the
    // step is refused for a missing tool, which is correct behaviour and would
    // hide the thing this block is actually testing.
    const tools = new ToolRegistry()
    tools.register({
      id: 'web_research', name: 'Web Research', description: 'search',
      category: 'research', status: 'available', supportedActions: ['search'],
      allowedAgentIds: ['flow-research', 'venture-flow'], requiresUserApprovalFor: [],
    })
    orch = new FlowOrchestrator(store, bus, agents, tools)
  })
  afterEach(() => {
    try { store.close() } catch { /* closed */ }
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* lock */ }
  })

  it('re-attempts a step that blocked, once the obstacle clears', async () => {
    let down = true
    for (const id of ['flow-research', 'venture-flow', 'flow-critic', 'flow-lab']) {
      const def = definition({ id, name: id })
      agents.register(def, cap(() => (down
        ? { status: 'blocked', summary: 'every engine refused', outputs: {} }
        : { status: 'completed', summary: 'done', outputs: {} }), def))
    }

    const t = await orch.submitRequest({
      title: 'T', objective: 'find and evaluate an opportunity',
      type: 'venture_opportunity_evaluation',
    })
    await orch.advance(t.id)
    expect(store.getTask(t.id)!.status).toBe('blocked')
    expect(store.getPlan(t.planId!)!.steps[0]!.status).toBe('blocked')

    // The obstacle clears.
    down = false
    await orch.advance(t.id)

    const plan = store.getPlan(t.planId!)!
    expect(plan.steps[0]!.status).toBe('completed')
    expect(store.getTask(t.id)!.status).not.toBe('blocked')
  })

  // The retry is a real decision and belongs in the plan's history.
  it('records why the plan was reopened', async () => {
    const def = definition({ id: 'flow-research', name: 'r' })
    agents.register(def, cap(() => ({ status: 'blocked', summary: 'down', outputs: {} }), def))

    const t = await orch.submitRequest({
      title: 'T', objective: 'find and evaluate an opportunity',
      type: 'venture_opportunity_evaluation',
    })
    await orch.advance(t.id)
    await orch.advance(t.id)

    const reasons = store.getPlan(t.planId!)!.revisions.map((r) => r.reason).join(' ')
    expect(reasons).toMatch(/retrying 1 blocked step/)
  })
})
