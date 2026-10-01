/**
 * What has to be true before a build may say it is done.
 *
 * ── The thing this replaces ──────────────────────────────────────────────
 *
 * A run reached Done because every phase returned `{status: 'done'}`, and a
 * phase returned that because a model said it had finished. Nothing in the
 * chain had looked at the project. That is how a run reported eight layers
 * built when it had built none, and how "The webpack-dev-server has been
 * installed successfully" became a completed phase while nothing was
 * installed.
 *
 * The contract here is the opposite shape. Done is not something a run
 * declares; it is a conclusion drawn from rows that something measured. The
 * only way to add such a row is to point at a command record — a real exit
 * code from a real process — or at a file on disk. There is no evidence kind
 * meaning "the model said so", which is deliberate: the gap it would open is
 * exactly the one being closed.
 *
 * ── `not_run` is an answer ───────────────────────────────────────────────
 *
 * Every check starts there and stays there until something performs it.
 * Absence is not success and is not failure: a build whose tests were never
 * run has not passed its tests, and saying "no test results" is both true and
 * useful, where inferring either direction is neither.
 */

import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'

/**
 * The checks a build can be held to.
 *
 * Deliberately a closed list. An open one would let a phase invent a check,
 * pass it, and count it — which is the narration problem with extra steps.
 */
export const CHECK_KINDS = [
  'preflight',
  'manifest',
  'typecheck',
  'lint',
  'tests',
  'build',
  'preview',
  'accessibility',
  'screenshots',
  'report',
] as const
export type CheckKind = (typeof CHECK_KINDS)[number]

export type CheckState =
  /** Measured, and it worked. */
  | 'passed'
  /** Measured, it worked, and something is worth reading about it. */
  | 'passed_with_warnings'
  /** Measured, and it did not work. */
  | 'failed'
  /** Could not be attempted because something it depends on failed. */
  | 'blocked'
  /** Deliberately not required for this build, with a stated reason. */
  | 'skipped'
  /** Nobody has performed it. The default, and never an inference. */
  | 'not_run'

/** Where the proof lives. There is no value here meaning "a model said so". */
export type EvidenceKind =
  /** A row in fcb_commands: an argv, an exit code and the output it printed. */
  | 'command'
  /** A file written into the workspace or the run's artifacts. */
  | 'artifact'
  /** A recorded mutation — used where the proof is that a file changed. */
  | 'mutation'
  /** Only valid for skipped and not_run, where there is nothing to point at. */
  | 'none'

export interface CheckRecord {
  id: string
  runId: string
  kind: CheckKind
  state: CheckState
  evidenceKind: EvidenceKind
  evidenceId: string | null
  detail: string | null
  measured: Record<string, unknown> | null
  createdAt: string
}

/** States that assert something worked, and therefore need something to show. */
const NEEDS_EVIDENCE: ReadonlySet<CheckState> = new Set<CheckState>([
  'passed', 'passed_with_warnings', 'failed',
])

export interface RecordCheckParams {
  runId: string
  kind: CheckKind
  state: CheckState
  evidenceKind?: EvidenceKind
  evidenceId?: string | null
  detail?: string | null
  measured?: Record<string, unknown> | null
}

// ── What each kind of build has to prove ───────────────────────────────────

export type BuildKind = 'web_app'

/**
 * The required set, per build type.
 *
 * `preview` is in here and `accessibility` is not, which is a judgement worth
 * stating rather than burying. A local-first web app that does not start is
 * not a web app, so a preview that renders is the floor. Accessibility is
 * measured and reported, and a run is not held at the gate for it, because the
 * axe pass needs a browser that is not present on every machine — holding the
 * gate on it would make Done depend on the machine rather than the build.
 */
const REQUIRED: Record<BuildKind, CheckKind[]> = {
  web_app: ['preflight', 'manifest', 'build', 'preview', 'screenshots', 'report'],
}

/** Measured and reported, never gating. */
const ADVISORY: Record<BuildKind, CheckKind[]> = {
  web_app: ['typecheck', 'lint', 'tests', 'accessibility'],
}

export const requiredChecksFor = (kind: BuildKind = 'web_app'): CheckKind[] => [...REQUIRED[kind]]
export const advisoryChecksFor = (kind: BuildKind = 'web_app'): CheckKind[] => [...ADVISORY[kind]]

// ── The conclusion ─────────────────────────────────────────────────────────

export type RunConclusion =
  | 'done'
  | 'done_with_warnings'
  | 'awaiting_user'
  | 'blocked'
  | 'failed'
  | 'cancelled'

export interface Verdict {
  conclusion: RunConclusion
  /** Every required check and where it stands. */
  required: Array<{ kind: CheckKind; state: CheckState; detail: string | null; evidenceId: string | null }>
  advisory: Array<{ kind: CheckKind; state: CheckState; detail: string | null; evidenceId: string | null }>
  /** Required checks that nothing has performed. */
  missing: CheckKind[]
  /** Required checks that were performed and did not pass. */
  failing: CheckKind[]
  /** One sentence a person can act on. */
  summary: string
  /** What to do next, when there is something. */
  nextAction: string | null
}

export interface CompletionContract {
  /**
   * Write a check result.
   *
   * Refuses `passed`, `passed_with_warnings` and `failed` without evidence.
   * Not a lint rule — the throw is the mechanism, because a caller that has
   * nothing to point at has nothing to report.
   */
  record(params: RecordCheckParams): CheckRecord
  /** The latest state of every check for a run. */
  latest(runId: string): Map<CheckKind, CheckRecord>
  /** Every check row, oldest first, for the report. */
  history(runId: string): CheckRecord[]
  /** Draw the conclusion from what is recorded, and nothing else. */
  evaluate(runId: string, opts?: EvaluateOptions): Verdict
}

export interface EvaluateOptions {
  kind?: BuildKind
  /** The run's own status, which overrides evidence for the two it must. */
  runStatus?: string | null
  /** Open blocks from the no-progress guard. */
  blocked?: boolean
  /** True when something is waiting on a person. */
  awaiting?: boolean
}

const toRecord = (r: Record<string, unknown>): CheckRecord => ({
  id: r.id as string,
  runId: r.run_id as string,
  kind: r.kind as CheckKind,
  state: r.state as CheckState,
  evidenceKind: r.evidence_kind as EvidenceKind,
  evidenceId: (r.evidence_id as string) ?? null,
  detail: (r.detail as string) ?? null,
  measured: r.measured_json ? JSON.parse(r.measured_json as string) : null,
  createdAt: r.created_at as string,
})

export function createCompletionContract(db: Database.Database): CompletionContract {
  const insert = db.prepare(`
    INSERT INTO fcb_checks
      (id, run_id, kind, state, evidence_kind, evidence_id, detail, measured_json, created_at)
    VALUES (?,?,?,?,?,?,?,?,?)
  `)
  const byRun = db.prepare('SELECT * FROM fcb_checks WHERE run_id = ? ORDER BY created_at, rowid')

  const contract: CompletionContract = {
    record(params) {
      const evidenceKind = params.evidenceKind ?? 'none'

      if (NEEDS_EVIDENCE.has(params.state)) {
        if (evidenceKind === 'none' || !params.evidenceId) {
          throw new Error(
            `evidence_required: a check cannot be recorded as '${params.state}' without evidence. `
            + `Point at the command record, artifact or mutation that shows it (kind '${params.kind}').`,
          )
        }
      }

      const row: CheckRecord = {
        id: randomUUID(),
        runId: params.runId,
        kind: params.kind,
        state: params.state,
        evidenceKind,
        evidenceId: params.evidenceId ?? null,
        detail: params.detail ?? null,
        measured: params.measured ?? null,
        createdAt: new Date().toISOString(),
      }
      insert.run(
        row.id, row.runId, row.kind, row.state, row.evidenceKind, row.evidenceId,
        row.detail, row.measured ? JSON.stringify(row.measured) : null, row.createdAt,
      )
      return row
    },

    history: (runId) => (byRun.all(runId) as Record<string, unknown>[]).map(toRecord),

    latest(runId) {
      // Last write per kind wins: a check re-run after a fix is the one that
      // counts, and the earlier failure stays in history where it belongs.
      const out = new Map<CheckKind, CheckRecord>()
      for (const row of contract.history(runId)) out.set(row.kind, row)
      return out
    },

    evaluate(runId, opts = {}) {
      const kind = opts.kind ?? 'web_app'
      const latest = contract.latest(runId)

      const stateOf = (k: CheckKind): CheckRecord =>
        latest.get(k) ?? {
          id: '', runId, kind: k, state: 'not_run' as CheckState,
          evidenceKind: 'none' as EvidenceKind, evidenceId: null,
          detail: null, measured: null, createdAt: '',
        }

      const shape = (k: CheckKind) => {
        const r = stateOf(k)
        return { kind: k, state: r.state, detail: r.detail, evidenceId: r.evidenceId }
      }

      const required = requiredChecksFor(kind).map(shape)
      const advisory = advisoryChecksFor(kind).map(shape)

      const missing = required.filter((c) => c.state === 'not_run').map((c) => c.kind)
      /*
       * `skipped` is in here, and that is the point of the word "required".
       *
       * Skipping is a decision, and for a required check it is not the build's
       * decision to make — a run that skips its own build step and calls the
       * result Done has simply renamed the problem. Where something genuinely
       * cannot be measured, the honest state is `blocked`, which names the
       * dependency that failed, and which holds the gate the same way.
       *
       * This was reachable until a test went looking for it: `missing` counted
       * only not_run and `failing` only failed and blocked, so a required
       * check recorded as skipped fell between them and Done was reached.
       */
      const failing = required
        .filter((c) => c.state === 'failed' || c.state === 'blocked' || c.state === 'skipped')
        .map((c) => c.kind)
      const warned = [...required, ...advisory].filter((c) => c.state === 'passed_with_warnings')

      /*
       * ── Order matters, and this is the order ─────────────────────────────
       *
       * Cancelled and awaiting are facts about the run, not about the build,
       * and they outrank the evidence: a run somebody stopped is cancelled
       * whatever its checks say, and one waiting on an approval has not failed
       * — it has not finished being asked.
       *
       * Then blocked, then failing checks, then missing ones. Done is last and
       * requires getting past all of them, which is the only way round that
       * cannot be reached by accident.
       */
      let conclusion: RunConclusion
      let summary: string
      let nextAction: string | null = null

      if (opts.runStatus === 'cancelled') {
        conclusion = 'cancelled'
        summary = 'Cancelled. Nothing further ran.'
        nextAction = 'Start again, or pick it up in Iterate from where it stopped.'
      } else if (opts.blocked) {
        conclusion = 'blocked'
        summary = 'Stopped: the same failure repeated, so trying again was refused.'
        nextAction = 'Read the block report, change something it names, then resume.'
      } else if (opts.awaiting) {
        conclusion = 'awaiting_user'
        summary = 'Waiting for you.'
        nextAction = 'Answer the open question to carry on.'
      } else if (failing.length > 0) {
        conclusion = 'failed'
        const skipped = required.filter((c) => failing.includes(c.kind) && c.state === 'skipped')
        summary = `${failing.length} required check(s) did not pass: ${failing.join(', ')}.`
          + (skipped.length > 0
            ? ` ${skipped.map((s) => s.kind).join(', ')} ${skipped.length === 1 ? 'was' : 'were'} `
              + 'skipped, and a required check is not the build\'s to skip.'
            : '')
        nextAction = `Fix ${failing[0]}, then re-run the checks.`
      } else if (missing.length > 0) {
        /*
         * Not failed. Nothing has gone wrong — the work simply is not finished,
         * and calling that a failure would make an unfinished build and a
         * broken one look the same in the one place they must not.
         */
        conclusion = 'awaiting_user'
        summary = `Not finished: ${missing.length} required check(s) have no result yet `
          + `(${missing.join(', ')}).`
        nextAction = `Run ${missing[0]} to completion, or say what should happen instead.`
      } else if (warned.length > 0) {
        conclusion = 'done_with_warnings'
        summary = `Done, with ${warned.length} thing(s) worth reading: `
          + `${warned.map((w) => w.kind).join(', ')}.`
        nextAction = 'Read the warnings; the build runs either way.'
      } else {
        conclusion = 'done'
        summary = 'Done. Every required check has a recorded result and all of them passed.'
      }

      return { conclusion, required, advisory, missing, failing, summary, nextAction }
    },
  }

  return contract
}
