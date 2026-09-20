// daemon/src/flow-reports/jobManager.ts
//
// Running one analysis, and telling the truth about it while it runs.
//
// ── Progress is arithmetic over finished work ────────────────────────────────
//
// The number comes from units that have actually completed: the boundary check,
// the scan, each section, and the aggregation. Nothing here interpolates
// against a clock. A bar that advances on a timer reaches 100% while work
// remains, and a user who believes it closes the window on a half-finished run.
//
// The weights below are a judgement about which parts take the time, not a
// measurement, and they are deliberately coarse. What must hold is that the
// number only ever rises, and only reaches 1 when the last unit is done.
//
// ── One section failing must not lose the other nine ─────────────────────────
//
// Each analyser runs inside its own try/catch. A failure becomes a `failed`
// section carrying the message, plus an entry in the run's errors, and the run
// finishes as `completed_with_warnings`. A failed section is left UNSCORED
// rather than scored zero: a zero would drag the overall score down as though
// the project were bad at something nobody managed to measure.
//
// ── Cancelled is not a kind of complete ──────────────────────────────────────
//
// A cancelled run keeps whatever finished, never reaches full progress, and
// never takes the `completed` status. Somebody downloading a report of a third
// of their repository, believing it covers all of it, is the worst outcome this
// module can produce.

import { openRepository } from './scanner/boundary.js'
import { scanRepository, type ScanResult, type ScanOptions } from './scanner/scan.js'
import type { FlowReportStore } from './store.js'
import {
  type AnalysisError, type AnalysisSettings, type AnalysisWarning,
  type FlowReportRun, type ReportCategory, type ReportSectionResult, type RunStatus,
} from './types.js'

export interface AnalysisContext {
  /** Repository-relative paths, already bounded and filtered. */
  files: ScanResult['files']
  scan: ScanResult
  settings: AnalysisSettings
  /** The display name, never the path — so no analyser can put a local path
   *  into a finding even by accident. */
  repositoryDisplayName: string
  signal: AbortSignal
}

export interface SectionAnalyzer {
  category: ReportCategory
  run(ctx: AnalysisContext): Promise<ReportSectionResult>
}

export interface ProgressEvent {
  runId: string
  projectId: string
  status?: RunStatus
  progress?: number
  currentStage?: string
  /** Set when a section changed state, so a UI can update one row rather than
   *  re-rendering the list. */
  section?: { category: ReportCategory; status: ReportSectionResult['status'] }
}

type Subscriber = (e: ProgressEvent) => void

/**
 * Relative cost of each phase.
 *
 * Coarse on purpose. Scanning dominates on a large repository and the sections
 * dominate on a small one, so any fixed split is wrong somewhere; what matters
 * is that the weights are stable, so the bar does not jump backwards when the
 * balance turns out differently.
 */
const WEIGHT = { boundary: 1, scan: 6, section: 3, aggregate: 1 }

export interface StartOptions extends ScanOptions {
  settings?: AnalysisSettings
}

export class AnalysisJobManager {
  private readonly store: FlowReportStore
  private readonly subscribers = new Set<Subscriber>()
  private readonly running = new Map<string, { controller: AbortController; done: Promise<void> }>()

  constructor(store: FlowReportStore) {
    this.store = store
  }

  subscribe(fn: Subscriber): () => void {
    this.subscribers.add(fn)
    return () => { this.subscribers.delete(fn) }
  }

  private emit(e: ProgressEvent): void {
    for (const fn of this.subscribers) {
      // One bad subscriber must not take the run down with it.
      try { fn(e) } catch { /* ignore */ }
    }
  }

  /** True while a run is in flight. Used by the routes to refuse a second
   *  concurrent run for the same project. */
  isRunning(runId: string): boolean {
    return this.running.has(runId)
  }

  cancel(runId: string): void {
    this.running.get(runId)?.controller.abort()
  }

  /** Resolves when the run has finished, however it finished. Present for
   *  tests and for a graceful daemon shutdown; callers in the request path
   *  should subscribe instead of awaiting. */
  async wait(runId: string): Promise<void> {
    await this.running.get(runId)?.done
  }

  /**
   * Begin a run and return its record immediately.
   *
   * The work continues in the background so the HTTP request that started it
   * can return, which is what lets the user navigate away from the page.
   */
  async start(
    projectId: string,
    analyzers: SectionAnalyzer[],
    options: StartOptions = {},
  ): Promise<FlowReportRun> {
    const project = this.store.getProject(projectId)
    if (!project) throw new Error('That report project no longer exists.')

    const run = this.store.createRun(projectId)
    const controller = new AbortController()
    const done = this.execute(run.id, projectId, analyzers, options, controller.signal)
      .catch((err) => {
        // A throw out of execute is a bug in this module rather than in an
        // analyser, but it must still leave the run in a readable state.
        this.fail(run.id, projectId, 'run', String(err?.message ?? err))
      })
      .finally(() => { this.running.delete(run.id) })

    this.running.set(run.id, { controller, done })
    return run
  }

  private fail(runId: string, projectId: string, stage: string, message: string): void {
    const existing = this.store.getRun(runId)
    const errors: AnalysisError[] = [...(existing?.errors ?? []), { stage, message }]
    this.store.updateRun(runId, {
      status: 'failed',
      completedAt: new Date().toISOString(),
      errors,
    })
    this.store.appendEvent(runId, 'error', stage, message)
    this.emit({ runId, projectId, status: 'failed' })
  }

  private async execute(
    runId: string,
    projectId: string,
    analyzers: SectionAnalyzer[],
    options: StartOptions,
    signal: AbortSignal,
  ): Promise<void> {
    const project = this.store.getProject(projectId)!
    const settings = options.settings ?? project.settings
    const startedAt = Date.now()

    const totalWeight =
      WEIGHT.boundary + WEIGHT.scan + analyzers.length * WEIGHT.section + WEIGHT.aggregate
    let doneWeight = 0
    let lastProgress = 0

    const advance = (by: number, stage: string, status?: RunStatus): void => {
      doneWeight += by
      // Clamped and ratcheted: a rounding error must never make the bar go
      // backwards, which reads as the run restarting.
      const progress = Math.min(1, Math.max(lastProgress, doneWeight / totalWeight))
      lastProgress = progress
      this.store.updateRun(runId, { progress, currentStage: stage, ...(status ? { status } : {}) })
      this.emit({ runId, projectId, progress, currentStage: stage, ...(status ? { status } : {}) })
    }

    const note = (level: 'info' | 'warn' | 'error', stage: string, message: string): void => {
      this.store.appendEvent(runId, level, stage, message)
    }

    const cancelled = (): boolean => signal.aborted

    // ── 1. Boundary ──
    this.store.updateRun(runId, { status: 'preparing', startedAt: new Date(startedAt).toISOString() })
    this.emit({ runId, projectId, status: 'preparing' })
    note('info', 'preparing', 'Checking repository structure and analysis boundaries')

    const opened = openRepository(project.repositoryPath)
    if (!opened.ok) {
      // The reason is written for the person who picked the folder, not for a
      // log: "does not exist, or is not visible to FlowAgent" rather than a
      // stack trace, because the fix is to choose the folder again.
      this.fail(runId, projectId, 'preparing', opened.reason)
      return
    }
    advance(WEIGHT.boundary, 'Checking repository structure and analysis boundaries')

    if (cancelled()) return this.finishCancelled(runId, projectId, startedAt)

    // ── 2. Scan ──
    this.store.updateRun(runId, { status: 'scanning' })
    this.emit({ runId, projectId, status: 'scanning' })
    note('info', 'scanning', 'Reading project files within the analysis boundary')

    const scan = await scanRepository(opened.boundary, {
      ...options,
      signal,
      includeTests: settings.includeTests,
      includeDocs: settings.includeDocs,
      excludeGenerated: settings.excludeGenerated,
      customIgnore: settings.customIgnore,
      onProgress: (p) => {
        this.emit({
          runId, projectId,
          currentStage: `Reading project files — ${p.filesRead} read`,
        })
      },
    })
    advance(WEIGHT.scan, `Read ${scan.files.length} files, skipped ${scan.skipped.length}`)
    note('info', 'scanning',
      `Read ${scan.files.length} files, skipped ${scan.skipped.length}, in ${scan.durationMs}ms`)

    const warnings: AnalysisWarning[] = []
    const errors: AnalysisError[] = []
    if (scan.truncated && !scan.cancelled) {
      for (const limit of scan.limitsHit) warnings.push({ stage: 'scanning', message: limit })
    }

    if (cancelled() || scan.cancelled) return this.finishCancelled(runId, projectId, startedAt)

    // ── 3. Sections ──
    this.store.updateRun(runId, { status: 'analyzing' })
    this.emit({ runId, projectId, status: 'analyzing' })

    const ctx: AnalysisContext = {
      files: scan.files,
      scan,
      settings,
      repositoryDisplayName: project.repositoryDisplayName,
      signal,
    }

    for (const analyzer of analyzers) {
      if (cancelled()) return this.finishCancelled(runId, projectId, startedAt)

      const category = analyzer.category
      this.store.saveSection(runId, {
        category, status: 'in_progress', score: null, summary: '',
        findings: [], limitations: [], startedAt: new Date().toISOString(),
      })
      this.emit({ runId, projectId, section: { category, status: 'in_progress' } })

      try {
        const result = await analyzer.run(ctx)
        this.store.saveSection(runId, { ...result, completedAt: new Date().toISOString() })
        this.emit({ runId, projectId, section: { category, status: result.status } })
        if (result.status === 'completed_with_warnings') {
          warnings.push({ stage: 'analyzing', message: result.reason ?? `${category} completed with warnings`, category })
        }
        note('info', 'analyzing', `${category}: ${result.status}`)
      } catch (err: any) {
        const message = String(err?.message ?? err)
        // Unscored, not zero. A zero here would be a judgement about a section
        // nobody managed to assess.
        this.store.saveSection(runId, {
          category, status: 'failed', score: null, summary: '',
          findings: [], limitations: [], reason: message,
          completedAt: new Date().toISOString(),
        })
        errors.push({ stage: 'analyzing', message: `${category}: ${message}`, category })
        this.emit({ runId, projectId, section: { category, status: 'failed' } })
        note('error', 'analyzing', `${category} failed: ${message}`)
      }

      advance(WEIGHT.section, `Analysed ${category}`)
    }

    if (cancelled()) return this.finishCancelled(runId, projectId, startedAt)

    // ── 4. Aggregate ──
    // The summary itself is stage 4's work; this reserves the weight so the
    // bar does not sit at 100% while aggregation is still to come.
    this.store.updateRun(runId, { status: 'generating' })
    this.emit({ runId, projectId, status: 'generating' })
    note('info', 'generating', 'Assembling findings and recommendations')
    advance(WEIGHT.aggregate, 'Assembling findings and recommendations')

    const status: RunStatus = errors.length > 0 || warnings.length > 0
      ? 'completed_with_warnings'
      : 'completed'

    this.store.updateRun(runId, {
      status,
      progress: 1,
      currentStage: null,
      completedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
      warnings,
      errors,
    })
    note('info', status, `Run ${status.replace(/_/g, ' ')}`)
    this.emit({ runId, projectId, status, progress: 1 })
  }

  /**
   * Close out a cancelled run.
   *
   * Progress is left where it stopped rather than being set to 1, and the
   * status is `cancelled` rather than any flavour of complete, so nothing
   * downstream can render a partial report as a whole one.
   */
  private finishCancelled(runId: string, projectId: string, startedAt: number): void {
    const existing = this.store.getRun(runId)
    this.store.updateRun(runId, {
      status: 'cancelled',
      currentStage: null,
      completedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
      warnings: [
        ...(existing?.warnings ?? []),
        { stage: 'run', message: 'The run was cancelled. Sections not listed here were never started.' },
      ],
    })
    this.store.appendEvent(runId, 'warn', 'run', 'Run cancelled')
    this.emit({ runId, projectId, status: 'cancelled' })
  }
}
