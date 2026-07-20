// daemon/src/workflows/__tests__/workflowExecutor.test.ts
//
// Covers: claim atomicity (double-claim), run outcome mapping
// (success/partial/failure), one-active-run guard, runaway guard, approval
// parking, notify integration honesty, and boot recovery. Ollama is mocked.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { WorkflowService } from '../workflowService.js'
import { WorkflowExecutor, type ExecutorLlmBridge, type ExecutorNotifier } from '../workflowExecutor.js'
import type { WorkflowStep } from '../types.js'
import type { ToolRegistry } from '../../tools/registry.js'

// ── Test doubles ──────────────────────────────────────────────────────────────

function makeNotifier(deliveries: Array<{ channelType: string; status: string }> = [{ channelType: 'in_app', status: 'delivered' }]) {
  const emitted: any[] = []
  const notifier: ExecutorNotifier = {
    emit: vi.fn(async (payload: any) => {
      emitted.push(payload)
      return { alertId: `alert_${emitted.length}`, deliveries }
    }),
  }
  return { notifier, emitted }
}

function makeOllama(behaviour: 'ok' | 'fail' | ((prompt: string) => Promise<{ text: string; model: string; ms: number }>) = 'ok'): ExecutorLlmBridge {
  if (typeof behaviour === 'function') return { generate: vi.fn(behaviour) }
  if (behaviour === 'fail') {
    return { generate: vi.fn(async () => { throw new Error('Ollama unreachable') }) }
  }
  return { generate: vi.fn(async () => ({ text: 'AI OUTPUT', model: 'test-model', ms: 3 })) }
}

function aiStep(id: string, label = `AI ${id}`): WorkflowStep {
  return { id, type: 'ai', label, detail: 'do the thing' }
}

// ── Suites ────────────────────────────────────────────────────────────────────

describe('WorkflowExecutor', () => {
  let svc: WorkflowService

  beforeEach(() => { svc = new WorkflowService(':memory:') })
  afterEach(() => { svc.close() })

  function makeExecutor(opts: { ollama?: ExecutorLlmBridge | null; notifier?: ExecutorNotifier; registry?: ToolRegistry } = {}) {
    const { notifier, emitted } = makeNotifier()
    const executor = new WorkflowExecutor(svc, opts.notifier ?? notifier, {
      ollama: opts.ollama === undefined ? makeOllama('ok') : opts.ollama,
      registry: opts.registry ?? null,
      intervalMs: 60 * 60_000, // never auto-ticks in tests; tick() is called directly
    })
    return { executor, emitted }
  }

  // ── Claim atomicity ─────────────────────────────────────────────────────────

  describe('claim atomicity', () => {
    it('claimRun succeeds exactly once for the same run (double-claim loses)', () => {
      const wf = svc.createWorkflow({ name: 'WF', steps: [aiStep('s1')] })
      const run = svc.createRun(wf.id, 'manual')
      expect(svc.claimRun(run.id)).toBe(true)
      expect(svc.getRun(run.id)?.status).toBe('running')
      expect(svc.claimRun(run.id)).toBe(false) // second claimant must lose
    })

    it('a run already executed is not picked up again on the next tick', async () => {
      const wf = svc.createWorkflow({ name: 'WF', steps: [aiStep('s1')] })
      const run = svc.createRun(wf.id, 'manual')
      const { executor } = makeExecutor()
      await executor.tick()
      expect(svc.getRun(run.id)?.status).toBe('success')
      const stepRowsAfterFirst = svc.listStepRuns(run.id).length
      await executor.tick() // nothing pending — must be a no-op
      expect(svc.listStepRuns(run.id).length).toBe(stepRowsAfterFirst)
    })
  })

  // ── Outcome mapping ─────────────────────────────────────────────────────────

  describe('run outcome mapping', () => {
    it('all steps succeed → success, with per-step rows and digests', async () => {
      const wf = svc.createWorkflow({ name: 'WF', steps: [aiStep('s1'), aiStep('s2')] })
      const run = svc.createRun(wf.id, 'manual')
      const { executor } = makeExecutor()
      await executor.tick()

      const done = svc.getRun(run.id)!
      expect(done.status).toBe('success')
      expect(done.durationMs).toBeGreaterThanOrEqual(0)
      expect(done.resultSummary).toContain('2/2 steps succeeded')

      const stepRuns = svc.listStepRuns(run.id)
      expect(stepRuns.length).toBe(2)
      expect(stepRuns.every((s) => s.status === 'success')).toBe(true)
      expect(stepRuns.every((s) => s.outputDigest === 'AI OUTPUT')).toBe(true)
      // Outcome mirrored onto the workflow row
      expect(svc.getWorkflow(wf.id)?.lastOutcome).toBe('success')
      expect(svc.getWorkflow(wf.id)?.lastRunAt).not.toBeNull()
    })

    it('ai success + tool step without daemon-native tool → partial (skipped, never faked)', async () => {
      const steps: WorkflowStep[] = [
        aiStep('s1'),
        { id: 's2', type: 'read', label: 'Load topic signals' }, // browser-only step
      ]
      const wf = svc.createWorkflow({ name: 'WF', steps })
      const run = svc.createRun(wf.id, 'manual')
      const { executor } = makeExecutor()
      await executor.tick()

      const done = svc.getRun(run.id)!
      expect(done.status).toBe('partial')
      const stepRuns = svc.listStepRuns(run.id)
      expect(stepRuns[0]?.status).toBe('success')
      expect(stepRuns[1]?.status).toBe('skipped_no_integration')
      expect(svc.getWorkflow(wf.id)?.lastOutcome).toBe('partial')
    })

    it('first step fails → failure even when later steps succeed', async () => {
      let call = 0
      const ollama = makeOllama(async () => {
        call += 1
        if (call === 1) throw new Error('boom')
        return { text: 'RECOVERED', model: 'test-model', ms: 1 }
      })
      const wf = svc.createWorkflow({ name: 'WF', steps: [aiStep('s1'), aiStep('s2')] })
      const run = svc.createRun(wf.id, 'manual')
      const { executor } = makeExecutor({ ollama })
      await executor.tick()

      const done = svc.getRun(run.id)!
      expect(done.status).toBe('failure')
      expect(done.errorMessage).toContain('step 1')
      const stepRuns = svc.listStepRuns(run.id)
      expect(stepRuns[0]?.status).toBe('failed')
      expect(stepRuns[1]?.status).toBe('success') // ai on_error default is continue
    })

    it('mid-run ai failure with earlier success → partial', async () => {
      let call = 0
      const ollama = makeOllama(async () => {
        call += 1
        if (call === 2) throw new Error('boom')
        return { text: 'OK', model: 'test-model', ms: 1 }
      })
      const wf = svc.createWorkflow({ name: 'WF', steps: [aiStep('s1'), aiStep('s2')] })
      const run = svc.createRun(wf.id, 'manual')
      const { executor } = makeExecutor({ ollama })
      await executor.tick()
      expect(svc.getRun(run.id)?.status).toBe('partial')
    })

    it('every step fails → failure', async () => {
      const wf = svc.createWorkflow({ name: 'WF', steps: [aiStep('s1'), aiStep('s2')] })
      const run = svc.createRun(wf.id, 'manual')
      const { executor } = makeExecutor({ ollama: makeOllama('fail') })
      await executor.tick()
      expect(svc.getRun(run.id)?.status).toBe('failure')
    })

    it('workflow with no steps → failure with a clear error', async () => {
      const wf = svc.createWorkflow({ name: 'Empty WF' })
      const run = svc.createRun(wf.id, 'manual')
      const { executor } = makeExecutor()
      await executor.tick()
      const done = svc.getRun(run.id)!
      expect(done.status).toBe('failure')
      expect(done.errorMessage).toContain('no steps')
    })
  })

  // ── One active run per workflow ─────────────────────────────────────────────

  describe('one-active-run guard', () => {
    it('leaves a pending run untouched while another run of the same workflow is running', async () => {
      const wf = svc.createWorkflow({ name: 'WF', steps: [aiStep('s1')] })
      const runA = svc.createRun(wf.id, 'manual')
      expect(svc.claimRun(runA.id)).toBe(true) // runA now 'running'
      const runB = svc.createRun(wf.id, 'manual')

      const { executor } = makeExecutor()
      await executor.tick()
      expect(svc.getRun(runB.id)?.status).toBe('pending') // skipped, not claimed

      // Finish runA — next tick may now claim runB
      svc.updateRun(runA.id, { status: 'success', completedAt: Date.now() })
      await executor.tick()
      expect(svc.getRun(runB.id)?.status).toBe('success')
    })

    it('treats awaiting_approval as active', async () => {
      const wf = svc.createWorkflow({
        name: 'WF',
        steps: [{ id: 's1', type: 'approval', label: 'Review' }],
      })
      const runA = svc.createRun(wf.id, 'manual')
      const runB = svc.createRun(wf.id, 'manual')
      const { executor } = makeExecutor()
      await executor.tick()
      expect(svc.getRun(runA.id)?.status).toBe('awaiting_approval')
      expect(svc.getRun(runB.id)?.status).toBe('pending') // blocked by parked runA
    })
  })

  // ── Approval parking ────────────────────────────────────────────────────────

  it('approval step parks the run and stops executing further steps', async () => {
    const steps: WorkflowStep[] = [
      aiStep('s1'),
      { id: 's2', type: 'approval', label: 'Review draft' },
      aiStep('s3'),
    ]
    const wf = svc.createWorkflow({ name: 'WF', steps })
    const run = svc.createRun(wf.id, 'manual')
    const { executor, emitted } = makeExecutor()
    await executor.tick()

    expect(svc.getRun(run.id)?.status).toBe('awaiting_approval')
    const stepRuns = svc.listStepRuns(run.id)
    expect(stepRuns.length).toBe(2) // s3 never started
    expect(stepRuns[1]?.status).toBe('awaiting_approval')
    expect(emitted.some((e) => e.eventType === 'workflow_approval_required')).toBe(true)
  })

  // ── Notify honesty ──────────────────────────────────────────────────────────

  describe('notify steps', () => {
    it('succeeds when a channel actually delivered', async () => {
      const wf = svc.createWorkflow({
        name: 'WF',
        steps: [{ id: 's1', type: 'notify', label: 'Send digest' }],
      })
      const run = svc.createRun(wf.id, 'manual')
      const { executor } = makeExecutor()
      await executor.tick()
      expect(svc.getRun(run.id)?.status).toBe('success')
      expect(svc.listStepRuns(run.id)[0]?.status).toBe('success')
    })

    it('is skipped_no_integration (run partial) when nothing was delivered', async () => {
      const { notifier } = makeNotifier([
        { channelType: 'in_app', status: 'skipped_disabled' },
        { channelType: 'telegram', status: 'skipped_unconfigured' },
      ])
      const wf = svc.createWorkflow({
        name: 'WF',
        steps: [{ id: 's1', type: 'send', label: 'Send to Telegram', toolId: 'telegram_send_message' }],
      })
      const run = svc.createRun(wf.id, 'manual')
      const { executor } = makeExecutor({ notifier })
      await executor.tick()
      expect(svc.listStepRuns(run.id)[0]?.status).toBe('skipped_no_integration')
      expect(svc.getRun(run.id)?.status).toBe('partial') // never faked as success
    })
  })

  // ── Daemon-native tool execution ────────────────────────────────────────────

  it('executes a tool step whose toolRef matches a daemon-native tool', async () => {
    const runSpy = vi.fn(async () => ({ status: 200, body: 'pong' }))
    const registry: ToolRegistry = {
      list: () => [{ id: 'http.get', displayName: 'HTTP GET', description: '', risk: 'read', group: 'http', paramsSchema: null }],
      run: runSpy,
      shutdown: async () => {},
    }
    const steps: WorkflowStep[] = [
      { id: 's1', type: 'exec', label: 'Ping API', toolRef: 'http.get', params: { url: 'http://localhost/health' } },
    ]
    const wf = svc.createWorkflow({ name: 'WF', steps })
    const run = svc.createRun(wf.id, 'manual')
    const { executor } = makeExecutor({ registry })
    await executor.tick()

    expect(runSpy).toHaveBeenCalledWith('http.get', { url: 'http://localhost/health' }, expect.anything())
    expect(svc.getRun(run.id)?.status).toBe('success')
    expect(svc.listStepRuns(run.id)[0]?.outputDigest).toContain('pong')
  })

  // ── Runaway guard ───────────────────────────────────────────────────────────

  it('auto-disables a workflow after 6 completed runs in 60 min and cancels the next run', async () => {
    const wf = svc.createWorkflow({ name: 'Chatty WF', steps: [aiStep('s1')] })
    for (let i = 0; i < 6; i++) {
      const r = svc.createRun(wf.id, 'manual')
      svc.claimRun(r.id)
      svc.updateRun(r.id, { status: 'success', completedAt: Date.now() })
    }
    const seventh = svc.createRun(wf.id, 'manual')
    const { executor, emitted } = makeExecutor()
    await executor.tick()

    expect(svc.getRun(seventh.id)?.status).toBe('cancelled')
    expect(svc.getRun(seventh.id)?.errorMessage).toContain('runaway guard')
    expect(svc.getWorkflow(wf.id)?.enabled).toBe(false)
    expect(emitted.some((e) => e.eventType === 'workflow_auto_disabled')).toBe(true)
  })

  // ── Boot recovery ───────────────────────────────────────────────────────────

  describe('boot recovery', () => {
    it('marks stale running runs as failure ("daemon restart") on executor start', async () => {
      const wf = svc.createWorkflow({ name: 'WF', steps: [aiStep('s1')] })
      const run = svc.createRun(wf.id, 'manual')
      svc.claimRun(run.id)
      // Backdate the claim so it looks stranded by a crash 11 minutes ago
      svc.updateRun(run.id, { startedAt: Date.now() - 11 * 60_000 })

      const { executor } = makeExecutor()
      const res = executor.recoverOnBoot()
      expect(res.failed).toBe(1)
      const recovered = svc.getRun(run.id)!
      expect(recovered.status).toBe('failure')
      expect(recovered.errorMessage).toBe('daemon restart')
    })

    it('leaves fresh running runs alone', () => {
      const wf = svc.createWorkflow({ name: 'WF', steps: [aiStep('s1')] })
      const run = svc.createRun(wf.id, 'manual')
      svc.claimRun(run.id) // started just now
      const { executor } = makeExecutor()
      const res = executor.recoverOnBoot()
      expect(res.failed).toBe(0)
      expect(svc.getRun(run.id)?.status).toBe('running')
    })

    it('cancels pending runs older than the stale window (service-level)', async () => {
      const wf = svc.createWorkflow({ name: 'WF', steps: [aiStep('s1')] })
      const stale = svc.createRun(wf.id, 'manual')
      await new Promise((r) => setTimeout(r, 10))
      const res = svc.recoverStaleRuns({ pendingStaleMs: 5, runningStaleMs: 10 * 60_000 })
      expect(res.cancelled).toBe(1)
      expect(svc.getRun(stale.id)?.status).toBe('cancelled')
    })

    it('keeps fresh pending runs (24h default window)', () => {
      const wf = svc.createWorkflow({ name: 'WF', steps: [aiStep('s1')] })
      const fresh = svc.createRun(wf.id, 'manual')
      const { executor } = makeExecutor()
      const res = executor.recoverOnBoot()
      expect(res.cancelled).toBe(0)
      expect(svc.getRun(fresh.id)?.status).toBe('pending')
    })
  })

  // ── Disabled workflows ──────────────────────────────────────────────────────

  it('cancels scheduler runs of a disabled workflow but still honours manual runs', async () => {
    const wf = svc.createWorkflow({ name: 'WF', enabled: false, steps: [aiStep('s1')] })
    const schedRun = svc.createRun(wf.id, 'scheduler')
    const manualRun = svc.createRun(wf.id, 'manual')
    const { executor } = makeExecutor()
    await executor.tick()
    expect(svc.getRun(schedRun.id)?.status).toBe('cancelled')
    expect(svc.getRun(manualRun.id)?.status).toBe('success')
  })
})
