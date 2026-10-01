/**
 * What ran, what decided it could, and what it did.
 *
 * ── Why the record is separate from the tool call ────────────────────────
 *
 * `fcb_tool_calls` says that `run_command` was called with some arguments.
 * That is the model's request, not the event. What actually happened — the
 * argv as spawned, the directory, the tier that let it through, the exit code,
 * the output — had no home at all, which is why "it said the install worked"
 * could only ever be argued about rather than looked up.
 *
 * ── Why the attempt count is a query ─────────────────────────────────────
 *
 * The no-progress rule is "this same failure, a third time". Holding that
 * count in a process makes it a count of attempts *since the last restart*,
 * and a daemon that restarts mid-build would hand the model a fresh three
 * tries at the thing that has already failed six times. Counting rows makes it
 * a count of attempts, full stop.
 */

import { createHash, randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import { signatureOf } from './limits.js'
import { redact, processSecrets } from './redaction.js'

export type PolicyDecision = 'auto' | 'approved' | 'denied' | 'refused'
export type CommandStatus = 'running' | 'ok' | 'failed' | 'timed_out' | 'refused' | 'cancelled'

export interface CommandRecord {
  id: string
  runId: string
  phase: string | null
  task: string | null
  command: string
  argv: string[]
  cwd: string
  decision: PolicyDecision
  decisionKey: string | null
  decisionWhy: string | null
  approvalId: string | null
  status: CommandStatus
  exitCode: number | null
  timedOut: boolean
  durationMs: number | null
  outputHash: string | null
  /** Redacted. Never the raw bytes. */
  output: string | null
  signature: string | null
  startedAt: string
  finishedAt: string | null
}

export interface StartParams {
  runId: string
  phase?: string | null
  task?: string | null
  command: string
  argv: string[]
  cwd: string
  decision: PolicyDecision
  decisionKey?: string | null
  decisionWhy?: string | null
  approvalId?: string | null
}

export interface FinishParams {
  status: CommandStatus
  exitCode?: number | null
  timedOut?: boolean
  durationMs?: number | null
  /** Raw; it is redacted on the way in and never stored otherwise. */
  output?: string | null
  /** The error text the fingerprint is taken from, for a failure. */
  errorText?: string | null
}

export interface CommandLog {
  /** Record a command as it starts, before anything runs. */
  start(params: StartParams): CommandRecord
  /** Record how it ended. Returns the completed record. */
  finish(id: string, params: FinishParams): CommandRecord
  /** How many times this run has already hit this fingerprint. */
  attempts(runId: string, signature: string): number
  /** Every command of a run, oldest first. */
  forRun(runId: string, limit?: number): CommandRecord[]
  /** The failures sharing one fingerprint, for the blocked report. */
  matching(runId: string, signature: string): CommandRecord[]
}

const now = (): string => new Date().toISOString()
const hashOf = (text: string): string =>
  createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex')

const toRecord = (r: Record<string, unknown>): CommandRecord => ({
  id: r.id as string,
  runId: r.run_id as string,
  phase: (r.phase as string) ?? null,
  task: (r.task as string) ?? null,
  command: r.command as string,
  argv: JSON.parse((r.argv_json as string) || '[]'),
  cwd: r.cwd as string,
  decision: r.decision as PolicyDecision,
  decisionKey: (r.decision_key as string) ?? null,
  decisionWhy: (r.decision_why as string) ?? null,
  approvalId: (r.approval_id as string) ?? null,
  status: r.status as CommandStatus,
  exitCode: r.exit_code === null || r.exit_code === undefined ? null : Number(r.exit_code),
  timedOut: Boolean(r.timed_out),
  durationMs: (r.duration_ms as number) ?? null,
  outputHash: (r.output_hash as string) ?? null,
  output: (r.output as string) ?? null,
  signature: (r.signature as string) ?? null,
  startedAt: r.started_at as string,
  finishedAt: (r.finished_at as string) ?? null,
})

/**
 * The fingerprint of a command failure.
 *
 * The command is part of it, not just the message. Two different commands
 * failing with "exited 1" are two different problems, and collapsing them
 * would block a run on its second unrelated failure — the thing `signatureOf`
 * was careful not to do on messages alone.
 */
export function commandSignature(command: string, argv: string[], errorText: string): string {
  const what = [command, ...argv].join(' ').toLowerCase()
  return `${signatureOf(what)} :: ${signatureOf(errorText)}`
}

export function createCommandLog(db: Database.Database): CommandLog {
  const insert = db.prepare(`
    INSERT INTO fcb_commands
      (id, run_id, phase, task, command, argv_json, cwd, decision, decision_key, decision_why,
       approval_id, status, exit_code, timed_out, duration_ms, output_hash, output, signature,
       started_at, finished_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,NULL,0,NULL,NULL,NULL,NULL,?,NULL)
  `)
  const update = db.prepare(`
    UPDATE fcb_commands
       SET status = ?, exit_code = ?, timed_out = ?, duration_ms = ?,
           output_hash = ?, output = ?, signature = ?, finished_at = ?
     WHERE id = ?
  `)
  const byId = db.prepare('SELECT * FROM fcb_commands WHERE id = ?')
  const countSig = db.prepare(
    'SELECT COUNT(*) AS n FROM fcb_commands WHERE run_id = ? AND signature = ?',
  )
  const bySig = db.prepare(
    'SELECT * FROM fcb_commands WHERE run_id = ? AND signature = ? ORDER BY started_at, rowid',
  )
  const byRun = db.prepare(
    'SELECT * FROM fcb_commands WHERE run_id = ? ORDER BY started_at, rowid LIMIT ?',
  )

  // Read once: the daemon's own environment does not change under it, and
  // reading it per command would scan every variable on every call.
  const ownSecrets = processSecrets()

  return {
    start(params) {
      const id = randomUUID()
      const startedAt = now()
      insert.run(
        id, params.runId, params.phase ?? null, params.task ?? null,
        params.command, JSON.stringify(params.argv), params.cwd,
        params.decision, params.decisionKey ?? null, params.decisionWhy ?? null,
        params.approvalId ?? null, 'running', startedAt,
      )
      return toRecord(byId.get(id) as Record<string, unknown>)
    },

    finish(id, params) {
      const existing = byId.get(id) as Record<string, unknown> | undefined
      if (!existing) throw new Error(`no_such_command: ${id}`)

      const clean = redact(params.output ?? '', ownSecrets)
      const signature = params.errorText
        ? commandSignature(
          existing.command as string,
          JSON.parse((existing.argv_json as string) || '[]'),
          // Fingerprint the redacted text: a secret that differs between two
          // attempts would otherwise make the same failure look like two.
          redact(params.errorText, ownSecrets).text,
        )
        : null

      update.run(
        params.status,
        params.exitCode ?? null,
        params.timedOut ? 1 : 0,
        params.durationMs ?? null,
        clean.text ? hashOf(clean.text) : null,
        clean.text || null,
        signature,
        now(),
        id,
      )
      return toRecord(byId.get(id) as Record<string, unknown>)
    },

    attempts: (runId, signature) =>
      Number((countSig.get(runId, signature) as { n: number }).n),

    forRun: (runId, limit = 500) =>
      (byRun.all(runId, limit) as Record<string, unknown>[]).map(toRecord),

    matching: (runId, signature) =>
      (bySig.all(runId, signature) as Record<string, unknown>[]).map(toRecord),
  }
}
