// daemon/src/workflows/workflowExecutor.ts
//
// Consumes the 'pending' workflow_runs the scheduler (or a manual POST) creates
// and actually executes them — the piece that makes "scheduled" real (workflows
// redesign spec §3.2). Claims runs atomically, executes steps sequentially,
// writes one workflow_step_runs row per step, and finishes each run with an
// honest outcome: success | partial | failure (spec §3.4 — skipped integrations
// are never faked as success).

import type { WorkflowService } from './workflowService.js'
import type { ToolRegistry } from '../tools/registry.js'
import type { Workflow, WorkflowRun, WorkflowStep, WorkflowStepRunStatus } from './types.js'

const TICK_INTERVAL_MS = 15_000
const TOOL_TIMEOUT_MS = 30_000
const PRIOR_CONTEXT_CAP = 2_000   // chars of prior step output fed to ai steps
const DIGEST_CAP = 500            // chars stored in workflow_step_runs.output_digest
const RUNAWAY_WINDOW_MS = 60 * 60_000
const RUNAWAY_MAX_RUNS = 6
const RUNNING_STALE_MS = 10 * 60_000
const PENDING_STALE_MS = 24 * 60 * 60_000

/** Minimal surface of the daemon Ollama client the executor needs (mockable in tests). */
export interface ExecutorLlmBridge {
  generate(prompt: string, opts?: { model?: string; temperature?: number }): Promise<{ text: string; model: string; ms: number }>
}

/** Minimal surface of NotificationService the executor needs (mockable in tests). */
export interface ExecutorNotifier {
  emit(payload: {
    eventType: string
    severity: 'info' | 'success' | 'warning' | 'critical'
    title: string
    body?: string
    sourceType?: 'scheduler' | 'launcher' | 'operator' | 'user'
    sourceId?: string
    workflowName?: string | null
    sourceLabel?: string | null
    resultSummary?: string | null
    deepLink?: string | null
    durationMs?: number | null
  }): Promise<{ alertId: string; deliveries: Array<{ channelType: string; status: string }> }>
}

export interface WorkflowExecutorOptions {
  ollama?: ExecutorLlmBridge | null
  registry?: ToolRegistry | null
  intervalMs?: number
}

type StepOutcome = 'success' | 'failed' | 'skipped_no_integration'

interface StepResult {
  outcome: StepOutcome
  /** Full-ish output text kept in memory as context for later ai steps. */
  output?: string
  /** Truncated record persisted to workflow_step_runs.output_digest. */
  digest?: string | null
  error?: string | null
}

function buildAiPrompt(step: WorkflowStep, wf: Workflow, outputs: Array<{ label: string; text: string }>): string {
  const parts = [`You are executing the step "${step.label}" of the workflow "${wf.name}".`]
  if (wf.description) parts.push(`Workflow purpose: ${wf.description}`)
  if (step.detail) parts.push(`Step instructions: ${step.detail}`)
  if (outputs.length) {
    let ctx = outputs.map((o) => `[${o.label}]\n${o.text}`).join('\n\n')
    if (ctx.length > PRIOR_CONTEXT_CAP) ctx = ctx.slice(-PRIOR_CONTEXT_CAP)
    parts.push(`Output from earlier steps:\n${ctx}`)
  }
  parts.push('Write the output for this step now. Be concise, specific, and useful. Return only the step output with no preamble.')
  return parts.join('\n\n')
}

function safeDigest(value: unknown): string {
  try {
    const s = typeof value === 'string' ? value : JSON.stringify(value)
    return (s ?? '').slice(0, DIGEST_CAP)
  } catch {
    return String(value).slice(0, DIGEST_CAP)
  }
}

export class WorkflowExecutor {
  private timer: ReturnType<typeof setInterval> | null = null
  private ticking = false

  constructor(
    private readonly svc: WorkflowService,
    private readonly notif: ExecutorNotifier,
    private readonly opts: WorkflowExecutorOptions = {},
  ) {}

  start(): void {
    if (this.timer) return
    this.recoverOnBoot()
    this.tick().catch((e) => console.error('[WorkflowExecutor] tick error', e))
    this.timer = setInterval(
      () => this.tick().catch((e) => console.error('[WorkflowExecutor] tick error', e)),
      this.opts.intervalMs ?? TICK_INTERVAL_MS,
    )
  }

  stop(): void {
    if (this.timer) { clearInterval(this.timer); this.timer = null }
    this.ticking = false
  }

  /**
   * Boot recovery (spec §3.2): 'running' runs older than 10 min were stranded
   * by a crash → 'failure' ("daemon restart"); 'pending' older than 24 h →
   * 'cancelled' so a backlog can't fire long after it was relevant.
   */
  recoverOnBoot(): { failed: number; cancelled: number } {
    const res = this.svc.recoverStaleRuns({
      runningStaleMs: RUNNING_STALE_MS,
      pendingStaleMs: PENDING_STALE_MS,
    })
    if (res.failed || res.cancelled) {
      console.warn(`[WorkflowExecutor] boot recovery: ${res.failed} stale running run(s) → failure, ${res.cancelled} stale pending run(s) → cancelled`)
    }
    return res
  }

  async tick(): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    try {
      const pending = this.svc.listPendingRuns()
      for (const run of pending) {
        try {
          await this.processPendingRun(run)
        } catch (err: any) {
          console.error('[WorkflowExecutor] run failed unexpectedly:', run.id, err?.message ?? err)
          // Never leave a claimed run stuck in 'running'
          const current = this.svc.getRun(run.id)
          if (current?.status === 'running') {
            this.svc.updateRun(run.id, {
              status: 'failure',
              completedAt: Date.now(),
              errorMessage: `executor error: ${err?.message ?? err}`,
            })
          }
        }
      }
    } finally {
      this.ticking = false
    }
  }

  private async processPendingRun(run: WorkflowRun): Promise<void> {
    const wf = this.svc.getWorkflow(run.workflowId)
    if (!wf) {
      this.svc.updateRun(run.id, { status: 'failure', completedAt: Date.now(), errorMessage: 'workflow not found' })
      return
    }

    // Scheduler runs of a disabled workflow are cancelled; manual runs still
    // execute because the user explicitly asked for them.
    if (!wf.enabled && run.triggerType === 'scheduler') {
      this.svc.updateRun(run.id, { status: 'cancelled', completedAt: Date.now(), errorMessage: 'workflow disabled' })
      return
    }

    // Safeguard (a): one active run per workflow — leave this one pending and
    // let a later tick pick it up once the active run finishes.
    if (this.svc.hasActiveRun(wf.id)) return

    // Safeguard (b): runaway guard — ≥6 completed runs in the last 60 min.
    const recent = this.svc.countRunsCompletedSince(wf.id, Date.now() - RUNAWAY_WINDOW_MS)
    if (recent >= RUNAWAY_MAX_RUNS) {
      this.svc.setWorkflowEnabled(wf.id, false)
      this.svc.updateRun(run.id, {
        status: 'cancelled',
        completedAt: Date.now(),
        errorMessage: `runaway guard: ${recent} runs completed in the last 60 min — workflow auto-disabled`,
      })
      await this.notif.emit({
        eventType: 'workflow_auto_disabled',
        severity: 'warning',
        title: wf.name,
        workflowName: wf.name,
        body: `Auto-disabled after ${recent} runs completed within 60 minutes (runaway guard). Re-enable it from the Workflows page.`,
        sourceType: 'scheduler',
        sourceId: wf.id,
        deepLink: `/workflows?wf=${wf.id}`,
      }).catch(() => {})
      return
    }

    // Atomic claim: pending → running. changes === 1 means we won.
    if (!this.svc.claimRun(run.id)) return

    await this.executeRun(run.id, wf)
  }

  private async executeRun(runId: string, wf: Workflow): Promise<void> {
    const startedAt = this.svc.getRun(runId)?.startedAt ?? Date.now()
    const steps: WorkflowStep[] = Array.isArray(wf.steps) ? wf.steps : []

    if (!steps.length) {
      this.finishRun(runId, wf, startedAt, 'failure', 'Workflow has no steps defined.', 'workflow has no steps')
      return
    }

    const outcomes: StepOutcome[] = []
    const outputs: Array<{ label: string; text: string }> = []
    let lastAiDigest: string | null = null
    let firstError: string | null = null

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i]!
      const stepId = step.id ?? `s${i + 1}`
      const label = step.label ?? stepId
      const stepRun = this.svc.createStepRun({
        runId, stepId, stepType: String(step.type ?? 'unknown'), startedAt: Date.now(),
      })

      // 'approval' parks the whole run and stops execution — the frontend
      // resolves it later through PATCH /workflows/:id/runs/:runId.
      if (step.type === 'approval') {
        this.svc.updateStepRun(stepRun.id, { status: 'awaiting_approval', endedAt: Date.now() })
        this.svc.updateRun(runId, {
          status: 'awaiting_approval',
          resultSummary: `Parked at step ${i + 1} ("${label}") awaiting approval.`,
        })
        await this.notif.emit({
          eventType: 'workflow_approval_required',
          severity: 'info',
          title: wf.name,
          workflowName: wf.name,
          body: `Step ${i + 1} ("${label}") needs your approval.`,
          sourceType: 'scheduler',
          sourceId: runId,
          deepLink: `/workflows?run=${runId}`,
        }).catch(() => {})
        return
      }

      let result: StepResult
      try {
        result = await this.executeStep(step, wf, runId, outputs, lastAiDigest)
      } catch (err: any) {
        result = { outcome: 'failed', error: err?.message ?? String(err) }
      }

      const status: WorkflowStepRunStatus =
        result.outcome === 'success' ? 'success'
        : result.outcome === 'failed' ? 'failed'
        : 'skipped_no_integration'
      this.svc.updateStepRun(stepRun.id, {
        status,
        endedAt: Date.now(),
        error: result.error ?? null,
        outputDigest: result.digest ?? null,
      })

      if (result.output) {
        outputs.push({ label, text: result.output })
        if (step.type === 'ai') lastAiDigest = result.digest ?? null
      }
      outcomes.push(result.outcome)
      if (result.outcome === 'failed' && !firstError) {
        firstError = `step ${i + 1} ("${label}"): ${result.error ?? 'failed'}`
      }
    }

    // Honest outcome mapping (spec §3.4):
    //   failure — first step failed (abort semantics) or nothing succeeded while something failed
    //   success — every step succeeded
    //   partial — anything in between (skipped integrations, mid-run failures)
    const total = outcomes.length
    const ok = outcomes.filter((o) => o === 'success').length
    const failed = outcomes.filter((o) => o === 'failed').length
    const skipped = outcomes.filter((o) => o === 'skipped_no_integration').length

    let status: 'success' | 'partial' | 'failure'
    if (outcomes[0] === 'failed') status = 'failure'
    else if (ok === total) status = 'success'
    else if (ok === 0 && failed > 0) status = 'failure'
    else status = 'partial'

    const summaryParts = [`${ok}/${total} steps succeeded`]
    if (skipped) summaryParts.push(`${skipped} skipped (no integration)`)
    if (failed) summaryParts.push(`${failed} failed`)
    if (lastAiDigest) summaryParts.push(lastAiDigest.slice(0, 200))

    this.finishRun(
      runId, wf, startedAt, status, summaryParts.join(' · '),
      status === 'failure' ? (firstError ?? 'run failed') : firstError,
    )
  }

  private async executeStep(
    step: WorkflowStep,
    wf: Workflow,
    runId: string,
    outputs: Array<{ label: string; text: string }>,
    lastAiDigest: string | null,
  ): Promise<StepResult> {
    if (step.type === 'ai') return this.executeAiStep(step, wf, outputs)
    if (step.type === 'notify' || step.type === 'send') return this.executeNotifyStep(step, wf, runId, lastAiDigest)
    // read | compute | exec | action | search — only daemon-native tools run headlessly
    return this.executeToolStep(step, runId)
  }

  private async executeAiStep(
    step: WorkflowStep,
    wf: Workflow,
    outputs: Array<{ label: string; text: string }>,
  ): Promise<StepResult> {
    const bridge = this.opts.ollama
    if (!bridge) {
      // on_error default for ai steps is 'continue' — record the failure, keep going
      return { outcome: 'failed', error: 'LLM bridge unavailable (no Ollama client configured)' }
    }
    try {
      const res = await bridge.generate(buildAiPrompt(step, wf, outputs))
      const text = (res.text ?? '').trim()
      if (!text) return { outcome: 'failed', error: 'LLM returned an empty response' }
      return { outcome: 'success', output: text, digest: text.slice(0, DIGEST_CAP) }
    } catch (err: any) {
      return { outcome: 'failed', error: `LLM bridge failure: ${err?.message ?? err}` }
    }
  }

  private async executeNotifyStep(
    step: WorkflowStep,
    wf: Workflow,
    runId: string,
    lastAiDigest: string | null,
  ): Promise<StepResult> {
    try {
      const bodyLines = [step.detail || `Workflow step "${step.label}" fired.`]
      if (lastAiDigest) bodyLines.push('', lastAiDigest)
      const result = await this.notif.emit({
        eventType: 'workflow_step_notify',
        severity: 'info',
        title: wf.name,
        workflowName: wf.name,
        body: bodyLines.join('\n'),
        sourceLabel: step.label ?? null,
        sourceType: 'scheduler',
        sourceId: `${runId}:${step.id ?? 'step'}`,
        deepLink: `/workflows?run=${runId}`,
      })
      const delivered = result.deliveries.filter((d) => d.status === 'delivered')
      const deduped = result.deliveries.some((d) => d.status === 'deduped')
      if (!delivered.length && !deduped) {
        // Never fake success (spec §3.4): nothing actually reached the user.
        return {
          outcome: 'skipped_no_integration',
          error: 'no notification channel configured or enabled — nothing was sent',
        }
      }
      const channels = delivered.map((d) => d.channelType).join(', ')
      return {
        outcome: 'success',
        output: `Notification sent via ${channels || 'a previous identical delivery'}.`,
        digest: `sent: ${channels || 'deduped'}`,
      }
    } catch (err: any) {
      return { outcome: 'failed', error: `notification emit failed: ${err?.message ?? err}` }
    }
  }

  private async executeToolStep(step: WorkflowStep, runId: string): Promise<StepResult> {
    const ref = step.toolRef ?? step.toolId
    const registry = this.opts.registry
    if (ref && registry && registry.list().some((t) => t.id === ref)) {
      try {
        const result = await this.runToolWithTimeout(registry, ref, step.params ?? {}, runId)
        const digest = safeDigest(result)
        return { outcome: 'success', output: digest, digest }
      } catch (err: any) {
        return { outcome: 'failed', error: `tool ${ref} failed: ${err?.message ?? err}` }
      }
    }
    return {
      outcome: 'skipped_no_integration',
      error: ref
        ? `tool "${ref}" is not a daemon-native tool — v1 daemon cannot run browser/MCP tools; run this workflow from the browser`
        : `step type "${step.type}" requires browser tools — v1 daemon cannot execute it headlessly`,
    }
  }

  private async runToolWithTimeout(
    registry: ToolRegistry,
    toolId: string,
    params: unknown,
    runId: string,
  ): Promise<unknown> {
    const ctrl = new AbortController()
    let timer: ReturnType<typeof setTimeout> | null = null
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        ctrl.abort()
        reject(new Error(`timed out after ${TOOL_TIMEOUT_MS / 1000}s`))
      }, TOOL_TIMEOUT_MS)
    })
    try {
      return await Promise.race([
        registry.run(toolId, params, { jobId: runId, emit: () => {}, signal: ctrl.signal }),
        timeout,
      ])
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  private finishRun(
    runId: string,
    wf: Workflow,
    startedAt: number,
    status: 'success' | 'partial' | 'failure',
    resultSummary: string,
    errorMessage?: string | null,
  ): void {
    const completedAt = Date.now()
    const durationMs = Math.max(0, completedAt - startedAt)
    this.svc.updateRun(runId, {
      status,
      completedAt,
      durationMs,
      resultSummary,
      ...(errorMessage ? { errorMessage } : {}),
    })
    this.notif.emit({
      eventType: status === 'failure' ? 'workflow_failed' : 'workflow_completed',
      severity: status === 'success' ? 'success' : 'warning',
      title: wf.name,
      workflowName: wf.name,
      body: status === 'failure' ? (errorMessage ?? resultSummary) : resultSummary,
      sourceType: 'scheduler',
      sourceId: runId,
      durationMs,
      resultSummary,
      deepLink: `/workflows?run=${runId}`,
    }).catch(() => {})
  }
}
