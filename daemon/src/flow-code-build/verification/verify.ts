/**
 * Running a check, and recording what it proved.
 *
 * ── One bridge, on purpose ───────────────────────────────────────────────
 *
 * This is the only place that turns "a command ran" into "a check passed".
 * Everything else that wants to claim something about a build has to come
 * through here, which means the claim is always a function of an exit code
 * rather than of anybody's opinion about one.
 *
 * The shape is the same every time: run the command through the toolkit —
 * which records it, redacts it and refuses it if it has already failed three
 * times — then read the row it wrote and write a check pointing at that row.
 * The check never holds a copy of the output. A duplicate is a second thing to
 * keep in step, and the first time they disagree the one being read will be
 * the wrong one.
 *
 * ── Why a missing script is `skipped` and not `failed` ───────────────────
 *
 * A project with no `typecheck` script has not failed its typecheck. It has
 * not got one. Recording that as a failure would make every honest small
 * project look broken, and recording it as a pass would be a lie — so it is
 * neither, with the reason attached.
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Workspace } from '../execution/workspace.js'
import type { Toolkit, ExecContext } from '../execution/tools.js'
import type { CommandLog } from '../execution/commandLog.js'
import type { CheckKind, CheckState, CompletionContract } from './contract.js'

export interface VerifyDeps {
  toolkit: Toolkit
  commands: CommandLog
  checks: CompletionContract
  ctx: ExecContext
  log?: (line: string) => void
}

export interface VerifyOutcome {
  kind: CheckKind
  state: CheckState
  detail: string | null
  /** The command record this check rests on, when there is one. */
  evidenceId: string | null
}

/** The script a check runs, and what it means when the project has not got it. */
interface ScriptCheck {
  kind: CheckKind
  /** Script names to try, in order of preference. */
  scripts: string[]
  /** Said when none of them exist. */
  absent: string
  /**
   * Warnings in the output that do not make it a failure.
   *
   * A lint pass that exits zero with warnings is a pass worth reading, not a
   * failure — and a build that exits zero having printed `warning` is the
   * ordinary state of most projects.
   */
  warnPattern?: RegExp
}

const SCRIPT_CHECKS: ScriptCheck[] = [
  {
    kind: 'typecheck',
    scripts: ['typecheck', 'type-check', 'tsc'],
    absent: 'this project declares no typecheck script',
  },
  {
    kind: 'lint',
    scripts: ['lint'],
    absent: 'this project declares no lint script',
    warnPattern: /\bwarning\b/i,
  },
  {
    kind: 'tests',
    scripts: ['test'],
    absent: 'this project declares no test script',
    warnPattern: /\bskipped\b|\btodo\b/i,
  },
  {
    kind: 'build',
    scripts: ['build'],
    absent: 'this project declares no build script, so there is nothing to prove it compiles',
    warnPattern: /\bwarning\b|chunks? are larger/i,
  },
]

/** The scripts a workspace actually declares. */
function scriptsOf(workspace: Workspace): Record<string, string> {
  try {
    const pkg = JSON.parse(readFileSync(join(workspace.root, 'package.json'), 'utf8'))
    const scripts = pkg?.scripts
    if (!scripts || typeof scripts !== 'object' || Array.isArray(scripts)) return {}
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(scripts)) if (typeof v === 'string') out[k] = v
    return out
  } catch {
    return {}
  }
}

/**
 * Run one script-backed check.
 *
 * Both outcomes are recorded. A failure is as much a result as a pass, and a
 * build that quietly stopped recording the moment something went wrong would
 * be back to inferring from absence.
 */
export async function verifyScript(
  deps: VerifyDeps, workspace: Workspace, spec: ScriptCheck,
): Promise<VerifyOutcome> {
  const declared = scriptsOf(workspace)
  const script = spec.scripts.find((s) => declared[s])

  if (!script) {
    deps.checks.record({
      runId: deps.ctx.runId, kind: spec.kind, state: 'skipped', detail: spec.absent,
    })
    return { kind: spec.kind, state: 'skipped', detail: spec.absent, evidenceId: null }
  }

  const before = deps.commands.forRun(deps.ctx.runId).length
  let threw: Error | null = null
  try {
    await deps.toolkit.run('run_command', { command: 'npm', args: ['run', script] }, deps.ctx)
  } catch (e) {
    threw = e instanceof Error ? e : new Error(String(e))
  }

  // The row the toolkit just wrote. Read back rather than kept, so the check
  // rests on what was recorded and not on what this function believed.
  const written = deps.commands.forRun(deps.ctx.runId).slice(before)
  const record = written.find((c) => c.argv.includes(script)) ?? written[written.length - 1]

  if (!record) {
    /*
     * The command never reached the recorder: refused by the policy, or
     * refused by the no-progress rule, or an unknown program. There is no
     * exit code to reason about, so this is blocked rather than failed.
     */
    const detail = threw?.message ?? 'the command did not run and left no record'
    deps.checks.record({ runId: deps.ctx.runId, kind: spec.kind, state: 'blocked', detail })
    return { kind: spec.kind, state: 'blocked', detail, evidenceId: null }
  }

  const output = record.output ?? ''
  const state: CheckState = record.status === 'ok'
    ? (spec.warnPattern?.test(output) ? 'passed_with_warnings' : 'passed')
    : 'failed'

  const detail = record.status === 'ok'
    ? `npm run ${script} exited 0 in ${record.durationMs}ms`
    : `npm run ${script} exited ${record.exitCode}${record.timedOut ? ' (timed out)' : ''}`

  deps.checks.record({
    runId: deps.ctx.runId,
    kind: spec.kind,
    state,
    evidenceKind: 'command',
    evidenceId: record.id,
    detail,
    measured: { exitCode: record.exitCode, durationMs: record.durationMs, script },
  })
  deps.log?.(`${spec.kind}: ${state} — ${detail}`)

  return { kind: spec.kind, state, detail, evidenceId: record.id }
}

/** Every script-backed check, in order. */
export async function verifyScripts(deps: VerifyDeps, workspace: Workspace): Promise<VerifyOutcome[]> {
  const out: VerifyOutcome[] = []
  for (const spec of SCRIPT_CHECKS) out.push(await verifyScript(deps, workspace, spec))
  return out
}

/**
 * The manifest check, which needs no command.
 *
 * Its evidence is the file: a package.json that parses, validates and declares
 * what it needs to. Pointing at the file is honest here in a way that pointing
 * at a command would not be — nothing was run.
 */
export function verifyManifest(
  deps: VerifyDeps, workspace: Workspace,
  validate: (m: unknown) => { ok: boolean; problems: Array<{ message: string }> },
): VerifyOutcome {
  const path = join(workspace.root, 'package.json')
  if (!existsSync(path)) {
    const detail = 'there is no package.json, so nothing describes how this project runs'
    deps.checks.record({ runId: deps.ctx.runId, kind: 'manifest', state: 'failed', detail })
    return { kind: 'manifest', state: 'failed', detail, evidenceId: null }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'))
  } catch (e) {
    const detail = `package.json is not valid JSON: ${e instanceof Error ? e.message : String(e)}`
    deps.checks.record({
      runId: deps.ctx.runId, kind: 'manifest', state: 'failed',
      evidenceKind: 'artifact', evidenceId: 'package.json', detail,
    })
    return { kind: 'manifest', state: 'failed', detail, evidenceId: 'package.json' }
  }

  const validity = validate(parsed)
  const detail = validity.ok
    ? 'package.json parses and declares a usable manifest'
    : validity.problems.map((p) => p.message).join(' ')

  deps.checks.record({
    runId: deps.ctx.runId, kind: 'manifest',
    state: validity.ok ? 'passed' : 'failed',
    evidenceKind: 'artifact', evidenceId: 'package.json', detail,
  })
  return {
    kind: 'manifest',
    state: validity.ok ? 'passed' : 'failed',
    detail,
    evidenceId: 'package.json',
  }
}

/** A check whose evidence is a file the run produced. */
export function recordArtifactCheck(
  deps: VerifyDeps, kind: CheckKind, relPath: string, workspace: Workspace,
  opts: { detail?: string; measured?: Record<string, unknown> } = {},
): VerifyOutcome {
  const exists = existsSync(join(workspace.root, relPath))
  const detail = opts.detail ?? (exists ? `${relPath} was written` : `${relPath} was not produced`)

  if (!exists) {
    deps.checks.record({ runId: deps.ctx.runId, kind, state: 'blocked', detail })
    return { kind, state: 'blocked', detail, evidenceId: null }
  }

  deps.checks.record({
    runId: deps.ctx.runId, kind, state: 'passed',
    evidenceKind: 'artifact', evidenceId: relPath, detail, measured: opts.measured ?? null,
  })
  return { kind, state: 'passed', detail, evidenceId: relPath }
}

export const __testing = { SCRIPT_CHECKS, scriptsOf }
