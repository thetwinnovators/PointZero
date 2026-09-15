// daemon/src/core/driver/taskDriver.ts
//
// The thing that turns the crank.
//
// Everything else in the OS was built so that work *could* progress. Nothing
// made it progress on its own — `advance` had to be called by a person clicking
// a button. This calls it.
//
// ── Why this is mostly restraint ─────────────────────────────────────────────
//
// A naive driver is four lines: every tick, advance every runnable task. That
// version is actively harmful, and the current state of this machine
// demonstrates why — Flow Research is blocked because SearXNG's engines are
// CAPTCHA-blocked upstream. A driver without backoff would retry that every
// tick forever, hammering an endpoint that is already refusing us, and the
// refusal would get harder rather than softer.
//
// So the interesting parts here are all limits:
//
//   backoff       a blocked or failed task waits, and waits longer each time
//   concurrency   one task at a time by default, because these calls leave the
//                 machine and cost something
//   tick budget   a bound on work per tick, so one busy moment cannot become a
//                 stampede
//   attempt cap   a hard ceiling on how many times one task is ever executed
//   stall guard   a task that stops making progress stops being driven, rather
//                 than being advanced forever at zero yield
//   pause         an off switch, because the first thing you want from
//                 something autonomous is the ability to stop it
//
// ── Durable without new state ────────────────────────────────────────────────
//
// Backoff is derived from `updatedAt` and `attempts`, which are already
// persisted on the task. That matters: in-memory backoff resets on restart, and
// a daemon that restarts during an outage would come back and immediately
// hammer the thing that was failing. Deriving it from stored fields means a
// restart changes nothing about when the next attempt is due.

import {
  isTerminal,
  type AgentTask, type TaskStatus,
} from '../contracts/index.js'
import type { FlowOsStore } from '../store/flowOsStore.js'
import { MAX_ATTEMPTS, type FlowOrchestrator } from '../orchestrator/orchestrator.js'

/** Statuses the driver will act on. Everything else is either finished, or
 *  waiting on a person — and driving those is a wasted cycle at best. */
export const DRIVABLE_STATUSES: readonly TaskStatus[] = ['queued', 'planning', 'running'] as const

/** Statuses that may be retried after a wait. Blocked can clear on its own
 *  (a tool comes back); failed needs the recoverable flag as well. */
export const RETRYABLE_STATUSES: readonly TaskStatus[] = ['blocked', 'failed'] as const

export interface DriverConfig {
  /** How often to look for work. */
  tickMs: number
  /** Tasks advanced concurrently. One by default: these calls leave the machine
   *  and cost real requests, and parallelism buys little when the bottleneck is
   *  someone else's rate limit. */
  maxConcurrent: number
  /** Advances per tick, across all tasks. */
  maxAdvancesPerTick: number
  /** First wait after a task blocks or fails. */
  baseBackoffMs: number
  /** Ceiling on that wait, so a long outage does not push the next attempt
   *  past the point of usefulness. */
  maxBackoffMs: number
  /** Consecutive advances with no observable progress before the driver gives
   *  up on a task. */
  maxStalledAdvances: number
  /** How many times one task may ever be executed. Counted from the task's own
   *  persisted `attempts`, so this is a ceiling on the whole life of the task
   *  rather than on one run of the daemon. Defaults to the orchestrator's
   *  `MAX_ATTEMPTS` rather than to a number of its own — see there. */
  maxAttempts: number
}

export const DEFAULT_DRIVER_CONFIG: DriverConfig = {
  tickMs: 15_000,
  maxConcurrent: 1,
  maxAdvancesPerTick: 3,
  baseBackoffMs: 60_000,        // a minute after the first block
  maxBackoffMs: 30 * 60_000,    // half an hour at the ceiling
  maxStalledAdvances: 3,
  maxAttempts: MAX_ATTEMPTS,    // one ceiling, declared in the orchestrator
}

/**
 * Whether this task has had every automatic execution it is going to get.
 *
 * ── Why this is counted from the task and not from the driver ────────────────
 *
 * The stall guard below already limits retries, and it was not enough, twice.
 * It lives in memory, so every restart of the daemon handed a dead task a fresh
 * allowance: one task reached 49 attempts that way, and while I was verifying
 * an unrelated fix a restart of mine handed a hopeless web search two more goes
 * on top of the three it had already spent.
 *
 * `attempts` is on the task, in the database, incremented by the store on each
 * transition into `running`. Reading it here means the ceiling is a fact about
 * the task rather than about how long this process happens to have been up, and
 * a restart changes nothing — which is the only version of this limit that
 * actually holds.
 *
 * It is the same ceiling `retryTask` enforces, imported rather than restated,
 * so there is no number at which the driver stops and the orchestrator would
 * still have said yes.
 *
 * The stall guard below is not redundant despite firing later: it catches a
 * task that keeps advancing while `running` without getting anywhere, which
 * never increments `attempts` and so never reaches this at all.
 */
export function retriesExhausted(
  task: Pick<AgentTask, 'attempts'>, cfg: Pick<DriverConfig, 'maxAttempts'>,
): boolean {
  return task.attempts >= cfg.maxAttempts
}

/**
 * How long a task should wait before being retried.
 *
 * Exponential in `attempts`, which is already persisted, so the schedule
 * survives a restart. Attempt 1 waits the base, attempt 2 twice that, and so
 * on to the ceiling.
 */
export function backoffFor(attempts: number, cfg: DriverConfig): number {
  const n = Math.max(0, attempts - 1)
  return Math.min(cfg.maxBackoffMs, cfg.baseBackoffMs * 2 ** n)
}

/**
 * Whether a retryable task has waited long enough.
 *
 * `updatedAt` is when it last changed, which for a blocked or failed task is
 * when it stopped — so this is "has the backoff elapsed since it failed".
 */
export function retryDue(task: AgentTask, cfg: DriverConfig, now: Date): boolean {
  const since = now.getTime() - Date.parse(task.updatedAt)
  if (!Number.isFinite(since)) return false
  return since >= backoffFor(task.attempts, cfg)
}

/**
 * A cheap description of "where this task has got to".
 *
 * Compared before and after an advance to tell real movement from a call that
 * changed nothing. Deliberately includes the step and the plan's completed
 * count: a task can stay `running` across a whole plan, so status alone would
 * read four genuine steps as four stalls.
 *
 * `attempts` is deliberately NOT here, and that was a bug before it was a
 * decision. Every advance increments it, so including it made every retry look
 * like progress and the stall guard never fired — which is the precise
 * condition it exists to catch, since a task that blocks, retries and blocks
 * again has attempted more and achieved nothing.
 */
export function progressFingerprint(store: FlowOsStore, task: AgentTask): string {
  const plan = task.planId ? store.getPlan(task.planId) : null
  const done = plan?.steps.filter((s) => s.status === 'completed' || s.status === 'skipped').length ?? 0
  return [task.status, task.currentStepId ?? '-', done].join('|')
}

export type SkipReason =
  | 'waiting_for_approval'
  | 'terminal'
  | 'backing_off'
  | 'unrecoverable'
  | 'stalled'
  | 'budget'
  /** Out of automatic attempts. Distinct from `unrecoverable`, which says the
   *  work cannot succeed, and from `stalled`, which says it stopped moving.
   *  This one says only that the machine has stopped asking — the task may well
   *  succeed if a person tries it again. */
  | 'attempt_limit'

export interface TickResult {
  advanced: string[]
  skipped: Array<{ taskId: string; reason: SkipReason }>
  errors: Array<{ taskId: string; message: string }>
}

export class TaskDriver {
  private timer: ReturnType<typeof setInterval> | null = null
  private inFlight = new Set<string>()
  /** Consecutive no-progress advances, per task. Not persisted on purpose: a
   *  restart is new information, and a task that looked stalled deserves one
   *  fresh look rather than being written off permanently. */
  private stalls = new Map<string, number>()
  private paused = false
  private ticking = false

  constructor(
    private readonly store: FlowOsStore,
    private readonly orchestrator: FlowOrchestrator,
    private readonly cfg: DriverConfig = DEFAULT_DRIVER_CONFIG,
    private readonly now: () => Date = () => new Date(),
  ) {}

  start(): void {
    this.stop()
    this.timer = setInterval(() => { void this.tick() }, this.cfg.tickMs)
    // Never hold the process open for a driver tick.
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) { clearInterval(this.timer); this.timer = null }
  }

  pause(): void { this.paused = true }
  resume(): void {
    this.paused = false
    // A resumed driver forgets its stall counts. The user pausing and
    // restarting is an explicit "try again", and honouring it is the point.
    this.stalls.clear()
  }

  status() {
    return {
      running: this.timer != null,
      paused: this.paused,
      inFlight: [...this.inFlight],
      stalled: [...this.stalls.entries()]
        .filter(([, n]) => n >= this.cfg.maxStalledAdvances)
        .map(([id]) => id),
      config: this.cfg,
    }
  }

  /**
   * One pass.
   *
   * Re-entrant calls return immediately rather than queueing: a tick that
   * overran its interval means the work is slower than the tick, and starting a
   * second pass on top would advance the same tasks twice.
   */
  async tick(): Promise<TickResult> {
    const result: TickResult = { advanced: [], skipped: [], errors: [] }
    if (this.paused || this.ticking) return result

    this.ticking = true
    try {
      const now = this.now()
      const candidates = this.pickCandidates(now, result)

      for (const task of candidates) {
        if (result.advanced.length >= this.cfg.maxAdvancesPerTick) {
          result.skipped.push({ taskId: task.id, reason: 'budget' })
          continue
        }
        if (this.inFlight.size >= this.cfg.maxConcurrent) {
          result.skipped.push({ taskId: task.id, reason: 'budget' })
          continue
        }
        await this.advanceOne(task, result)
      }
    } finally {
      this.ticking = false
    }
    return result
  }

  /**
   * Which tasks are due, best first.
   *
   * Drivable work comes before retryable work, so a task that can move now is
   * never held up by one waiting out a backoff.
   */
  private pickCandidates(now: Date, result: TickResult): AgentTask[] {
    const drivable = this.store.listTasks({ status: [...DRIVABLE_STATUSES], limit: 100 })
    const retryable = this.store.listTasks({ status: [...RETRYABLE_STATUSES], limit: 100 })
    // Scanned but never driven. Included so the skip list is a complete answer
    // to "what is not moving, and why" — leaving them out made the
    // waiting-for-approval branch below unreachable, and a driver that cannot
    // say why work is stalled is only half a driver.
    const waiting = this.store.listTasks({ status: ['waiting_for_approval'], limit: 100 })

    const out: AgentTask[] = []

    for (const task of [...drivable, ...retryable, ...waiting]) {
      if (this.inFlight.has(task.id)) continue

      if (isTerminal(task.status)) {
        result.skipped.push({ taskId: task.id, reason: 'terminal' })
        continue
      }
      if (task.status === 'waiting_for_approval') {
        // Only a person clears this, and driving it changes nothing.
        result.skipped.push({ taskId: task.id, reason: 'waiting_for_approval' })
        continue
      }
      if ((this.stalls.get(task.id) ?? 0) >= this.cfg.maxStalledAdvances) {
        result.skipped.push({ taskId: task.id, reason: 'stalled' })
        continue
      }

      if (RETRYABLE_STATUSES.includes(task.status)) {
        // Retrying something that cannot succeed is a loop, not persistence.
        if (task.status === 'failed' && task.error && !task.error.recoverable) {
          result.skipped.push({ taskId: task.id, reason: 'unrecoverable' })
          continue
        }
        // ── The same question, asked 49 times ──
        //
        // The in-memory stall counter above is the only thing that was stopping
        // a blocked task from being driven forever, and it is deliberately not
        // persisted — so every daemon restart handed the same dead task another
        // three attempts. One task reached 49 attempts and 177 identical
        // blocked runs that way, one every thirty minutes, each one Flow Lab
        // being asked to design an experiment around a hypothesis that had
        // already been found untestable and had not changed since.
        //
        // The system already knew. `selfClearing === false` means an agent
        // declared this shortfall one that will not resolve on its own, and the
        // card had been saying "this will not clear on its own" the whole time
        // while the driver retried it on the half hour. Reading the same
        // judgement here is what makes the two agree.
        //
        // Strictly `=== false`. Null means nothing said either way, and a task
        // nobody annotated keeps its retries — writing one off on missing
        // information is the failure the blockage report exists to avoid.
        if (
          task.status === 'blocked'
          && this.orchestrator.blockageReport(task.id)?.selfClearing === false
        ) {
          result.skipped.push({ taskId: task.id, reason: 'unrecoverable' })
          continue
        }
        // Checked after the two above, because both of those say something
        // about the work itself and this one only says we have stopped asking.
        // When a task is both, the more informative reason is the one to
        // report.
        if (retriesExhausted(task, this.cfg)) {
          result.skipped.push({ taskId: task.id, reason: 'attempt_limit' })
          continue
        }
        if (!retryDue(task, this.cfg, now)) {
          result.skipped.push({ taskId: task.id, reason: 'backing_off' })
          continue
        }
      }

      out.push(task)
    }
    return out
  }

  private async advanceOne(task: AgentTask, result: TickResult): Promise<void> {
    this.inFlight.add(task.id)
    const before = progressFingerprint(this.store, task)
    try {
      // A failed task has to be put back in the queue before it can run; the
      // orchestrator refuses the transition otherwise, and rightly so.
      if (task.status === 'failed') {
        await this.orchestrator.retryTask(task.id)
      }
      await this.orchestrator.advance(task.id)

      const after = this.store.getTask(task.id)
      const moved = after ? progressFingerprint(this.store, after) !== before : true
      if (moved) this.stalls.delete(task.id)
      else this.stalls.set(task.id, (this.stalls.get(task.id) ?? 0) + 1)

      result.advanced.push(task.id)
    } catch (e: any) {
      // The orchestrator settles the task itself on failure, so an error here
      // is a driver-level fault — a refused retry, a missing record. Recorded
      // and skipped rather than thrown, because one bad task must not stop the
      // tick for every other one.
      result.errors.push({ taskId: task.id, message: String(e?.message ?? e).slice(0, 200) })
      this.stalls.set(task.id, (this.stalls.get(task.id) ?? 0) + 1)
    } finally {
      this.inFlight.delete(task.id)
    }
  }
}
