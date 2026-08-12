// daemon/src/producers/schedule.ts
//
// A scheduler whose clock survives a restart.
//
// The pattern this replaces was `setInterval(fn, 7 days)`. That looks like a
// weekly job but it is really "seven days from the last time the process
// started" — restart the daemon on day six and the work never happens. Idea
// Scout had been scheduled that way, which is a large part of why FlowAgent
// appeared never to do anything on its own.
//
// Here the last run is written to disk. Restarting is then invisible to the
// schedule: a job that was due while the daemon was down runs shortly after it
// comes back, and a job that ran ten minutes ago waits out its full interval.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export interface JobDef {
  id: string
  /** How often the job should run, in wall-clock terms. */
  intervalMs: number
  /** Grace period after boot before this job is eligible. Lets the daemon
   *  finish starting before heavy work begins. */
  bootDelayMs?: number
  run: () => Promise<void>
}

export interface JobState {
  lastRunAt: string | null
  lastOkAt: string | null
  lastError: string | null
  runs: number
  failures: number
}

export interface JobStatus extends JobState {
  id: string
  intervalMs: number
  nextDueAt: string | null
  running: boolean
}

const EMPTY: JobState = { lastRunAt: null, lastOkAt: null, lastError: null, runs: 0, failures: 0 }

export class DurableScheduler {
  private jobs = new Map<string, JobDef>()
  private state: Record<string, JobState> = {}
  private inFlight = new Set<string>()
  private timer: ReturnType<typeof setInterval> | null = null
  private startedAt = 0

  private readonly tickMs: number
  private readonly now: () => number

  constructor(
    private readonly statePath: string,
    opts: { tickMs?: number; now?: () => number } = {},
  ) {
    this.tickMs = opts.tickMs ?? 60_000
    this.now = opts.now ?? (() => Date.now())
    this.state = this.load()
  }

  register(job: JobDef): void {
    if (this.jobs.has(job.id)) throw new Error(`duplicate job id: ${job.id}`)
    this.jobs.set(job.id, job)
    if (!this.state[job.id]) this.state[job.id] = { ...EMPTY }
  }

  start(): void {
    this.stop()
    this.startedAt = this.now()
    this.timer = setInterval(() => { void this.tick() }, this.tickMs)
    // Never hold the process open for a scheduler tick.
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) { clearInterval(this.timer); this.timer = null }
  }

  /** Run every job that is due. Safe to call directly (tests, manual sweeps). */
  async tick(): Promise<string[]> {
    const ran: string[] = []
    for (const job of this.jobs.values()) {
      if (!this.isDue(job)) continue
      await this.execute(job)
      ran.push(job.id)
    }
    return ran
  }

  /** Manual trigger. Records the run so an on-demand run also resets the
   *  interval — clicking the button should not leave a duplicate scheduled
   *  run queued up minutes later. */
  async runNow(id: string): Promise<void> {
    const job = this.jobs.get(id)
    if (!job) throw new Error(`unknown job: ${id}`)
    await this.execute(job)
  }

  status(): JobStatus[] {
    return [...this.jobs.values()].map((job) => {
      const s = this.state[job.id] ?? EMPTY
      return {
        id: job.id,
        intervalMs: job.intervalMs,
        ...s,
        nextDueAt: s.lastRunAt
          ? new Date(Date.parse(s.lastRunAt) + job.intervalMs).toISOString()
          : null,
        running: this.inFlight.has(job.id),
      }
    })
  }

  private isDue(job: JobDef): boolean {
    if (this.inFlight.has(job.id)) return false
    const now = this.now()
    // Boot grace applies to every job, including overdue ones — a daemon that
    // has just come back should not immediately do all its heavy work.
    if (now - this.startedAt < (job.bootDelayMs ?? 0)) return false
    const last = this.state[job.id]?.lastRunAt
    if (!last) return true
    const lastMs = Date.parse(last)
    // A corrupt or future timestamp (clock change, hand-edited file) must not
    // wedge a job forever — treat it as never having run.
    if (!Number.isFinite(lastMs) || lastMs > now) return true
    return now - lastMs >= job.intervalMs
  }

  private async execute(job: JobDef): Promise<void> {
    if (this.inFlight.has(job.id)) return
    this.inFlight.add(job.id)
    const startedIso = new Date(this.now()).toISOString()
    const prev = this.state[job.id] ?? { ...EMPTY }
    try {
      await job.run()
      this.state[job.id] = {
        lastRunAt: startedIso, lastOkAt: startedIso, lastError: null,
        runs: prev.runs + 1, failures: prev.failures,
      }
    } catch (e: any) {
      // A failing job still records lastRunAt, so a job that throws every time
      // backs off to its normal interval instead of retrying on every tick.
      this.state[job.id] = {
        lastRunAt: startedIso, lastOkAt: prev.lastOkAt,
        lastError: String(e?.message ?? e).slice(0, 500),
        runs: prev.runs + 1, failures: prev.failures + 1,
      }
      console.warn(`[scheduler] job ${job.id} failed:`, e?.message ?? e)
    } finally {
      this.inFlight.delete(job.id)
      this.persist()
    }
  }

  private load(): Record<string, JobState> {
    try {
      // Strip a UTF-8 BOM before parsing. Every Windows tool that touches this
      // file writes one — PowerShell's Out-File does by default — and
      // JSON.parse rejects it, which would silently reset every schedule the
      // first time someone looked at the file with the wrong editor.
      const text = readFileSync(this.statePath, 'utf8').replace(/^﻿/, '')
      const raw = JSON.parse(text)
      return raw && typeof raw === 'object' ? raw : {}
    } catch (e: any) {
      // Losing the schedule silently is how a job quietly stops running, so
      // say it out loud. A missing file on first boot is not an error.
      if (e?.code !== 'ENOENT') {
        console.warn('[scheduler] could not read state, treating every job as never run:', e?.message ?? e)
      }
      return {}
    }
  }

  private persist(): void {
    try {
      mkdirSync(dirname(this.statePath), { recursive: true })
      // Write-then-rename: a crash mid-write must not leave a truncated file
      // that reads as "no job has ever run".
      const tmp = join(dirname(this.statePath), `.${Date.now()}.tmp`)
      writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8')
      renameSync(tmp, this.statePath)
    } catch (e: any) {
      console.warn('[scheduler] could not persist state:', e?.message ?? e)
    }
  }
}
