/**
 * Stopping when trying again would not help, and saying why.
 *
 * ── The rule ─────────────────────────────────────────────────────────────
 *
 * Three attempts at *the same* failure and the phase stops. The word doing the
 * work is "same": a model that fixes one error and uncovers the next is making
 * progress and must not be cut off, while one retrying an identical failure
 * with cosmetic edits in between is not going to get there on the fourth go.
 *
 * `limits.ts` has had the fingerprint and the counter since the beginning.
 * Neither was ever called. The budget caught these runs eventually — after a
 * hundred and twenty tool calls — which is a cost ceiling, not a stop: by then
 * the model had written eight layers on top of a workspace that never built.
 *
 * ── Why the block is a document ──────────────────────────────────────────
 *
 * A phase that stops with "blocked: command_failed" tells a person nothing
 * they can act on. What they need is the error, what was tried, what changed
 * on the way, and — the part that decides whether they reach for the rollback
 * — whether the workspace is in a state worth resuming from.
 *
 * That last one cannot be guessed. It is read out of the mutation record: what
 * this run wrote, and whether any of it was ever validated. An unverified
 * change is not a broken one, and saying which is which is the difference
 * between a person resuming and a person starting again.
 */

import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import type { CommandLog, CommandRecord } from './commandLog.js'

export interface BlockReport {
  id: string
  runId: string
  phase: string | null
  task: string | null
  signature: string
  /** The failure, as a person would read it. Redacted. */
  rootError: string
  attempts: number
  /** Each attempt: what ran and what it exited with. */
  commands: Array<{ command: string; argv: string[]; exitCode: number | null; at: string }>
  /** Files this run changed, and whether anything has validated them. */
  files: Array<{ path: string; operation: string; verified: boolean }>
  hypothesis: string | null
  recommendation: string
  rollback: RollbackStatus
  createdAt: string
}

export interface RollbackStatus {
  /** Changes this run made that are still in place. */
  pendingMutations: number
  /** True when nothing this run wrote has been through a passing check. */
  unverifiedChanges: boolean
  /** Whether resuming from here is sound, and why. */
  safeToResume: boolean
  because: string
}

export interface NoProgressOptions {
  maxRepeats?: number
}

const DEFAULT_MAX_REPEATS = 3

export interface NoProgressGuard {
  /** The limit in force, so a caller can say it rather than repeat it. */
  readonly maxRepeats: number
  /**
   * Has this fingerprint already been tried to the limit?
   *
   * Asked *before* running, so the attempt that would be the fourth never
   * happens rather than happening and then being complained about.
   */
  exhausted(runId: string, signature: string): boolean
  /** Write the block, and return what it says. */
  record(params: RecordParams): BlockReport
  /** Blocks on this run that nobody has cleared. */
  open(runId: string): BlockReport[]
  /**
   * Clear the blocks for a fingerprint.
   *
   * Called when something materially different has happened — a source change,
   * or a person saying go on. Not called by a model deciding it has had an
   * idea, which is exactly the case the rule exists for.
   */
  clear(runId: string, signature: string, why: string): number
}

export interface RecordParams {
  runId: string
  phase?: string | null
  task?: string | null
  signature: string
  rootError: string
  hypothesis?: string | null
}

/** What the model should be told to do, chosen by what the failure looks like. */
export function recommendationFor(rootError: string, attempts: number): string {
  const e = rootError.toLowerCase()

  if (/eresolve|peer dep|conflicting peer/.test(e)) {
    return 'The dependency graph cannot be satisfied as declared. Change the versions in '
      + 'package.json with edit_package_manifest rather than running the same install again — '
      + 'or say which package should give way.'
  }
  if (/cannot find module|module_not_found|err_module_not_found/.test(e)) {
    return 'Something is imported that is not installed. Declare it with edit_package_manifest '
      + 'and install it, or remove the import — the same command will fail identically until one '
      + 'of those happens.'
  }
  if (/eacces|eperm|permission denied/.test(e)) {
    return 'The command cannot be run with the permissions this workspace has. It needs a person; '
      + 'it will not start working on a fourth attempt.'
  }
  if (/enotfound|econnrefused|getaddrinfo|network/.test(e)) {
    return 'The network is not reachable from here. Nothing in the workspace will change that — '
      + 'check connectivity, then resume.'
  }
  if (/timed out/.test(e)) {
    return 'The command did not finish inside its limit, three times. Either it needs longer than '
      + 'this phase allows, or it is not terminating — neither is fixed by running it again.'
  }
  return `The same failure ${attempts} times running. A fourth attempt needs something materially `
    + 'different: a different command, a change to the source that addresses this error, or a '
    + 'person saying to carry on.'
}

export function createNoProgressGuard(
  db: Database.Database,
  commands: CommandLog,
  opts: NoProgressOptions = {},
): NoProgressGuard {
  const maxRepeats = opts.maxRepeats ?? DEFAULT_MAX_REPEATS

  const insert = db.prepare(`
    INSERT INTO fcb_blocks
      (id, run_id, phase, task, signature, root_error, attempts, commands_json, files_json,
       hypothesis, recommendation, rollback_json, cleared_at, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,NULL,?)
  `)
  const openForRun = db.prepare(
    'SELECT * FROM fcb_blocks WHERE run_id = ? AND cleared_at IS NULL ORDER BY created_at',
  )
  const clearSig = db.prepare(
    'UPDATE fcb_blocks SET cleared_at = ? WHERE run_id = ? AND signature = ? AND cleared_at IS NULL',
  )
  const mutationsOf = db.prepare(
    'SELECT rel_path, operation, rolled_back FROM fcb_mutations WHERE run_id = ? ORDER BY created_at',
  )
  const okCommands = db.prepare(
    "SELECT COUNT(*) AS n FROM fcb_commands WHERE run_id = ? AND status = 'ok'",
  )

  const toReport = (r: Record<string, unknown>): BlockReport => ({
    id: r.id as string,
    runId: r.run_id as string,
    phase: (r.phase as string) ?? null,
    task: (r.task as string) ?? null,
    signature: r.signature as string,
    rootError: r.root_error as string,
    attempts: Number(r.attempts),
    commands: JSON.parse((r.commands_json as string) || '[]'),
    files: JSON.parse((r.files_json as string) || '[]'),
    hypothesis: (r.hypothesis as string) ?? null,
    recommendation: r.recommendation as string,
    rollback: JSON.parse((r.rollback_json as string) || '{}'),
    createdAt: r.created_at as string,
  })

  return {
    maxRepeats,

    exhausted: (runId, signature) => commands.attempts(runId, signature) >= maxRepeats,

    record(params) {
      const attempts = commands.matching(params.runId, params.signature)

      /*
       * ── Is the workspace worth resuming from? ───────────────────────────
       *
       * "Unverified" is not "broken". It means this run wrote files and
       * nothing has since run successfully over them — no passing test, no
       * build, not even a command that exited zero. A person resuming is
       * resuming onto that, and they should be told so rather than finding
       * out.
       *
       * Every change is snapshotted, so resuming is safe in the sense that
       * matters: nothing is lost either way, and the run can be rolled back.
       */
      const mutations = (mutationsOf.all(params.runId) as Record<string, unknown>[])
        .filter((m) => !Number(m.rolled_back))
      const anythingPassed = Number((okCommands.get(params.runId) as { n: number }).n) > 0

      const rollback: RollbackStatus = {
        pendingMutations: mutations.length,
        unverifiedChanges: mutations.length > 0 && !anythingPassed,
        safeToResume: true,
        because: mutations.length === 0
          ? 'nothing was written, so the workspace is as it was'
          : anythingPassed
            ? `${mutations.length} change(s) are in place and at least one command has since `
              + 'succeeded against them; every one can still be rolled back individually'
            : `${mutations.length} change(s) are in place and nothing has validated them — `
              + 'they are not known to be wrong, only unchecked. Each can be rolled back, '
              + 'or the whole run can be.',
      }

      const report: BlockReport = {
        id: randomUUID(),
        runId: params.runId,
        phase: params.phase ?? null,
        task: params.task ?? null,
        signature: params.signature,
        rootError: params.rootError,
        attempts: Math.max(attempts.length, maxRepeats),
        commands: attempts.map((c: CommandRecord) => ({
          command: c.command, argv: c.argv, exitCode: c.exitCode, at: c.startedAt,
        })),
        files: mutations.map((m) => ({
          path: m.rel_path as string,
          operation: m.operation as string,
          verified: anythingPassed,
        })),
        hypothesis: params.hypothesis ?? null,
        recommendation: recommendationFor(params.rootError, Math.max(attempts.length, maxRepeats)),
        rollback,
        createdAt: new Date().toISOString(),
      }

      insert.run(
        report.id, report.runId, report.phase, report.task, report.signature, report.rootError,
        report.attempts, JSON.stringify(report.commands), JSON.stringify(report.files),
        report.hypothesis, report.recommendation, JSON.stringify(report.rollback), report.createdAt,
      )
      return report
    },

    open: (runId) => (openForRun.all(runId) as Record<string, unknown>[]).map(toReport),

    clear(runId, signature, _why) {
      const info = clearSig.run(new Date().toISOString(), runId, signature)
      return Number(info.changes ?? 0)
    },
  }
}
