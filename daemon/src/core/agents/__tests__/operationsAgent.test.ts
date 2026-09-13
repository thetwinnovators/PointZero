// Operations reads the user's own scheduled jobs and reports on them.
//
// The distinction worth testing hardest is failing vs. overdue. A failing job
// is running and erroring — noisy, and something already knows about it. An
// overdue one is not running at all, reports no error anywhere, and is
// therefore the one that sits unnoticed for weeks. Collapsing them into
// "problems" would bury the worse of the two.
//
// And the thing it must never do: change any of them.

import { describe, it, expect, vi } from 'vitest'
import {
  createOperationsAgent, assessTasks, OPERATIONS_DEFINITION,
  OVERDUE_MS, type OpsTask,
} from '../operationsAgent.js'
import type { AgentContext } from '../../contracts/index.js'

const NOW = Date.parse('2026-09-11T12:00:00Z')

const task = (over: Partial<OpsTask> = {}): OpsTask => ({
  id: 't1', title: 'Nightly digest', enabled: true, scheduleType: 'cron',
  nextRunAt: NOW + 3600_000, runCount: 12,
  latestRun: { status: 'completed', completedAt: NOW - 3600_000, errorMessage: null },
  ...over,
})

const ctx = (): AgentContext => ({
  task: {
    id: 'task_1', title: 'T', type: 'ops_check', objective: 'check scheduled task health',
    requestedBy: 'user', status: 'running', priority: 'medium',
    childTaskIds: [], goalIds: [], relatedEntityIds: [], inputs: {},
    requiredPermissions: [], dependencies: [], attempts: 1, createdAt: '', updatedAt: '',
  },
  taskObjective: 'check scheduled task health',
  goals: [], relevantMemoryIds: [], relevantGraphEntityIds: [], relevantEvidenceIds: [],
  evidence: [], priorOutputs: {}, permissions: [], tools: [], constraints: [],
})

describe('assessTasks', () => {
  it('says nothing about a healthy job', () => {
    expect(assessTasks([task()], NOW)).toHaveLength(0)
  })

  it('flags a job whose last run failed, with the error', () => {
    const f = assessTasks([task({
      latestRun: { status: 'failed', completedAt: NOW - 100, errorMessage: 'ECONNREFUSED' },
    })], NOW)
    expect(f[0]!.kind).toBe('failing')
    expect(f[0]!.detail).toMatch(/ECONNREFUSED/)
  })

  // The quiet one. Nothing errors, nothing alerts, and it can sit for weeks.
  it('flags a scheduled job that simply stopped running', () => {
    const f = assessTasks([task({ nextRunAt: NOW - 3 * OVERDUE_MS })], NOW)
    expect(f[0]!.kind).toBe('overdue')
    expect(f[0]!.detail).toMatch(/Nothing is reporting an error/)
    expect(f[0]!.detail).toMatch(/72h ago/)
  })

  it('keeps failing and overdue apart rather than calling both "problems"', () => {
    const f = assessTasks([
      task({ id: 'a', latestRun: { status: 'failed', completedAt: NOW, errorMessage: 'x' } }),
      task({ id: 'b', nextRunAt: NOW - 3 * OVERDUE_MS }),
    ], NOW)
    expect(new Set(f.map((x) => x.kind))).toEqual(new Set(['failing', 'overdue']))
  })

  it('does not call a job overdue while it is still within the window', () => {
    expect(assessTasks([task({ nextRunAt: NOW - OVERDUE_MS / 2 })], NOW)).toHaveLength(0)
  })

  // A manual task has no schedule to be late for.
  it('never calls a manual task overdue', () => {
    expect(assessTasks([task({ scheduleType: 'manual', nextRunAt: NOW - 10 * OVERDUE_MS })], NOW))
      .toHaveLength(0)
  })

  it('reports a turned-off job as turned off, not as broken', () => {
    const f = assessTasks([task({ enabled: false })], NOW)
    expect(f[0]!.kind).toBe('disabled')
    expect(f[0]!.detail).toMatch(/will not run/)
  })

  // Being disabled explains everything else about it, so it is reported once.
  it('does not also call a disabled job overdue', () => {
    const f = assessTasks([task({ enabled: false, nextRunAt: NOW - 10 * OVERDUE_MS })], NOW)
    expect(f).toHaveLength(1)
    expect(f[0]!.kind).toBe('disabled')
  })

  it('notices a scheduled job that has never run at all', () => {
    const f = assessTasks([task({ runCount: 0, latestRun: null })], NOW)
    expect(f[0]!.kind).toBe('never_run')
  })
})

describe('Operations agent', () => {
  // The clock is pinned to the same NOW the fixtures are built against.
  // Without it these measured a fixed fixture against the real wall clock, so
  // the suite passed on the evening of 2026-09-12 and failed on the 13th
  // having changed nothing — a task placed an hour in the future had become two
  // days overdue. Moving the fixture date forward would only reset the same
  // bomb; pinning the clock removes it.
  const agent = (tasks: OpsTask[]) =>
    createOperationsAgent({ listTasks: () => tasks, now: () => NOW })

  it('blocks rather than reporting an empty board when the task system is unreachable', async () => {
    const r = await createOperationsAgent({}).execute(ctx())
    expect(r.status).toBe('blocked')
    expect(r.summary).not.toMatch(/no scheduled tasks/i)
  })

  // "There are none" and "they are all fine" are different answers.
  it('tells an empty board apart from a healthy one', async () => {
    expect((await agent([]).execute(ctx())).summary).toMatch(/No scheduled tasks exist/)
    expect((await agent([task()]).execute(ctx())).summary).toMatch(/healthy/)
  })

  // The regression, and it has to be tested against the SYSTEM clock rather
  // than the injected one.
  //
  // Moving the injected clock forward should make a task overdue — that is the
  // agent working. The bug was that `execute` read the real wall clock while
  // the fixtures were pinned to NOW, so the suite passed on the evening of
  // 2026-09-12 and failed on the 13th having changed nothing.
  //
  // Passing today proves nothing; it passed the day before it broke too. So
  // this moves the machine's own clock years ahead and requires the verdict to
  // be unchanged. Before the fix this test fails.
  it('ignores the system clock entirely, using only the injected one', async () => {
    const realNow = Date.now()
    try {
      for (const systemTime of [
        NOW + 5 * 365 * 24 * 3600_000,
        NOW - 5 * 365 * 24 * 3600_000,
        NOW + 36 * 3600_000,
      ]) {
        vi.useFakeTimers()
        vi.setSystemTime(systemTime)
        // Due an hour after the injected NOW, so healthy at NOW whatever the
        // machine believes the date is.
        const r = await agent([task({ nextRunAt: NOW + 3600_000 })]).execute(ctx())
        expect(r.summary, `system clock at ${new Date(systemTime).toISOString()}`).toMatch(/healthy/)
        vi.useRealTimers()
      }
    } finally {
      vi.useRealTimers()
    }
    expect(Math.abs(Date.now() - realNow)).toBeLessThan(60_000)
  })

  // The other direction: pinning the clock must not make everything healthy.
  it('still reports a task that is genuinely overdue against the injected clock', async () => {
    const r = await agent([task({ nextRunAt: NOW - 3 * OVERDUE_MS })]).execute(ctx())
    expect(r.summary).toMatch(/overdue/)
  })

  it('tracks the injected clock, so a later clock makes a pending task overdue', async () => {
    const later = createOperationsAgent({
      listTasks: () => [task({ nextRunAt: NOW + 3600_000 })],
      now: () => NOW + 3 * OVERDUE_MS,
    })
    expect((await later.execute(ctx())).summary).toMatch(/overdue/)
  })

  it('summarises what is wrong by kind', async () => {
    const r = await agent([
      task({ id: 'a', latestRun: { status: 'failed', completedAt: NOW, errorMessage: 'boom' } }),
      task({ id: 'b', enabled: false }),
      task({ id: 'c' }),
    ]).execute(ctx())
    expect(r.summary).toMatch(/1 failing/)
    expect(r.summary).toMatch(/1 turned off/)
    expect(r.summary).toMatch(/of 3 task/)
  })

  it('raises the quiet failure as a risk', async () => {
    const r = await agent([task({ nextRunAt: NOW - 3 * OVERDUE_MS })]).execute(ctx())
    expect(r.risks!.join(' ')).toMatch(/without reporting an error/)
  })

  describe('it proposes and never changes', () => {
    it('asks before turning off a failing job', async () => {
      const r = await agent([task({
        latestRun: { status: 'failed', completedAt: NOW, errorMessage: 'boom' },
      })]).execute(ctx())
      expect(r.approvalRequests).toHaveLength(1)
      expect(r.approvalRequests![0]!.proposedAction).toMatchObject({ action: 'disable_scheduled_task' })
      expect(r.approvalRequests![0]!.reasonRequired).toMatch(/never done without asking/)
    })

    // A disabled job is usually a deliberate choice; asking about each one
    // would turn this into something people stop reading.
    it('does not ask about jobs that are merely turned off', async () => {
      const r = await agent([task({ enabled: false })]).execute(ctx())
      expect(r.approvalRequests ?? []).toHaveLength(0)
    })

    it('never returns anything that would write on its own', async () => {
      const r = await agent([task({
        latestRun: { status: 'failed', completedAt: NOW, errorMessage: 'boom' },
      })]).execute(ctx())
      expect(r.memoryCandidates ?? []).toHaveLength(0)
      expect(r.createdTasks ?? []).toHaveLength(0)
      expect(r.evidenceCandidates ?? []).toHaveLength(0)
      expect(r.graphProposals ?? []).toHaveLength(0)
    })

    // Structural, not a promise: with no writable scope there is nowhere for
    // it to change a job even if something later tried to make it.
    it('declares no writable scope at all', () => {
      expect(OPERATIONS_DEFINITION.writableScopes).toEqual([])
      expect(OPERATIONS_DEFINITION.canCreateMemoryCandidates).toBe(false)
      expect(OPERATIONS_DEFINITION.canCreateChildTasks).toBe(false)
    })
  })

  // Every finding is read straight off a stored row.
  it('is fully confident, because it is only reporting stored rows', async () => {
    const r = await agent([task()]).execute(ctx())
    expect(r.confidence).toBe(1)
  })
})
