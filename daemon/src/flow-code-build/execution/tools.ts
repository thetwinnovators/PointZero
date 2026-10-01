/**
 * The tools a build agent acts through.
 *
 * The orchestrator never executes a model-written shell string. Every effect
 * the agent can have on the machine is one of these entries, and each one
 * passes through the same three gates before it does anything: the limiter
 * (has this phase spent its budget), the workspace jail (does this path resolve
 * inside the project and away from the denylist), and — for commands — the
 * tier policy and, when it says so, a human.
 *
 * Each tool carries both a Zod schema and a JSON Schema. The Zod one validates
 * at the boundary; the JSON one is what a tool-calling model is shown. They are
 * written side by side rather than derived, to avoid a dependency for one
 * conversion — and a test asserts their required keys agree, because two hand-
 * written descriptions of one thing is exactly where drift starts.
 *
 * `screenshot` from spec §6 is not here. It needs the Playwright renderer that
 * arrives with the critique loop in M3, and a tool that exists but cannot run
 * is worse than one the model has not been offered.
 */

import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { z, type ZodSchema } from 'zod'
import type { Workspace } from './workspace.js'
import { SandboxViolation } from './workspace.js'
import { classifyCommand } from './commandTiers.js'
import { programExists } from './resolveExecutable.js'
import { runCommand, type RunCommandResult } from './commandRunner.js'
import type { ApprovalService } from './approvals.js'
import type { ProcessManager } from './processManager.js'
import type { Limiter } from './limits.js'
import type Database from 'better-sqlite3'
import { createFileService, type WorkspaceFileService } from '../reliability/fileService.js'
import { createCommandLog, type CommandLog } from './commandLog.js'
import { createNoProgressGuard, type NoProgressGuard } from './noProgress.js'
import { redact, processSecrets } from './redaction.js'
import type { EventBus } from '../events.js'

const MAX_READ_BYTES = 2 * 1024 * 1024
const MAX_SEARCH_RESULTS = 200
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'coverage'])

export interface ExecContext {
  runId: string
  projectId: string
  /** Which phase is spending the budget. */
  phase: string
  workspace: Workspace
  /** The unit of work inside the phase, when there is one. */
  task?: string | null
  /** Aborted when the run is cancelled; no command starts once it has fired. */
  signal?: AbortSignal
}

export interface ToolDefinition {
  name: string
  description: string
  schema: ZodSchema
  /** JSON Schema shown to a tool-calling model. */
  parameters: Record<string, unknown>
}

export interface ToolkitOptions {
  approvals: ApprovalService
  processes: ProcessManager
  limiter: Limiter
  /**
   * Where mutation records go.
   *
   * Required rather than optional. It was optional for about an hour, with the
   * file tools falling back to writing directly when it was absent — and a
   * bypass that exists only for tests is still a bypass, and it is the one a
   * future caller finds by accident. Every change to a workspace goes through
   * the file service, so every change is snapshotted, attributed and
   * reversible.
   */
  db: Database.Database
  commandTimeoutMs?: number
  maxOutputChars?: number
  onToolCall?: (call: { tool: string; params: unknown; ctx: ExecContext }) => void
  /** Where command and activity events go, for the terminal and the timeline. */
  events?: EventBus
  /**
   * Scripts preflight actually ran and proved startable.
   *
   * A `dev` script in package.json is a claim; one preflight has started and
   * seen serve is a fact, and only the second earns running unattended.
   */
  verifiedScripts?: string[]
  /** Identical failures before a command is refused. Default three. */
  maxRepeats?: number
}

export interface Toolkit {
  definitions(): ToolDefinition[]
  run(tool: string, params: unknown, ctx: ExecContext): Promise<unknown>
}

const str = { type: 'string' } as const
const obj = (props: Record<string, unknown>, required: string[]) =>
  ({ type: 'object', properties: props, required, additionalProperties: false })

/** Each script and the command it runs, from the workspace's own package.json. */
function workspaceScriptCommands(ws: Workspace): Record<string, string> {
  try {
    const pkg = JSON.parse(readFileSync(ws.resolve('package.json'), 'utf8'))
    const scripts = pkg?.scripts
    if (!scripts || typeof scripts !== 'object' || Array.isArray(scripts)) return {}
    const out: Record<string, string> = {}
    for (const [name, body] of Object.entries(scripts)) {
      if (typeof body === 'string') out[name] = body
    }
    return out
  } catch {
    return {}
  }
}

/** Script names declared by the workspace's own package.json. */
function workspaceScripts(ws: Workspace): string[] {
  try {
    const pkg = JSON.parse(readFileSync(ws.resolve('package.json'), 'utf8'))
    return Object.keys(pkg.scripts ?? {})
  } catch {
    // No package.json yet is the normal state at the start of a build, and a
    // malformed one is the agent's problem to fix — neither is this function's
    // to report. An empty list simply means no script is auto-runnable.
    return []
  }
}

function walk(dir: string, out: string[], root: string, recursive: boolean): void {
  let entries
  try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
  for (const e of entries) {
    if (SKIP_DIRS.has(e.name)) continue
    const full = join(dir, e.name)
    if (e.isDirectory()) {
      out.push(`${relative(root, full).split(sep).join('/')}/`)
      if (recursive) walk(full, out, root, recursive)
    } else {
      out.push(relative(root, full).split(sep).join('/'))
    }
  }
}

/** One command, in one place of one run — the key its failure is remembered by. */
const signatureKey = (ctx: ExecContext, command: string, args: string[]): string =>
  `${ctx.runId}\u0000${ctx.phase}\u0000${command} ${args.join(' ')}`

export function createToolkit(opts: ToolkitOptions): Toolkit {
  const { approvals, processes, limiter, events } = opts

  const commands: CommandLog = createCommandLog(opts.db)
  const noProgress: NoProgressGuard = createNoProgressGuard(opts.db, commands, {
    maxRepeats: opts.maxRepeats,
  })
  const ownSecrets = processSecrets()

  /*
   * The fingerprint of what this command last failed with.
   *
   * Held in memory only as a pointer: the count it is used to look up lives in
   * the database, so a restart loses the pointer and not the history. Losing
   * the pointer costs one extra attempt, which is the right way round — the
   * alternative is refusing a command because of something nobody can see.
   */
  const lastFailureSignature = new Map<string, string>()
  const lastFailureText = new Map<string, string>()

  /*
   * One file service per workspace, built on first use.
   *
   * The service holds prepared statements, so building one per tool call would
   * be wasteful; keying by root means a run that touches one workspace builds
   * exactly one. Nothing else in this file may write to a workspace — a second
   * path that skips the snapshot is a file that cannot be restored, and it
   * would be found by somebody trying to undo damage rather than by a test.
   */
  const services = new Map<string, WorkspaceFileService>()
  const filesFor = (ctx: ExecContext): WorkspaceFileService => {
    const key = ctx.workspace.root
    let service = services.get(key)
    if (!service) { service = createFileService(opts.db, ctx.workspace); services.set(key, service) }
    return service
  }
  const mutationCtx = (ctx: ExecContext, reason?: string) => ({
    runId: ctx.runId, phase: ctx.phase, toolCallId: null, reason: reason ?? null,
  })

  /**
   * Run a command through the tier policy, pausing for a human when the policy
   * says to. Denial and cancellation both come back as a thrown error naming
   * the decision — the caller reports it and does not look for another route.
   */
  async function gatedCommand(
    command: string, args: string[], ctx: ExecContext,
  ): Promise<RunCommandResult> {
    /*
     * ── Nothing starts on a run that has been stopped ─────────────────────
     *
     * Checked here rather than only in the agent loop, because this is the
     * only door. A loop that noticed a cancellation between turns would still
     * let every tool call of the turn it was in run to completion — and those
     * are the calls that start dev servers and install packages.
     */
    if (ctx.signal?.aborted) {
      throw new Error(
        `cancelled: the run was stopped, so \`${command} ${args.join(' ')}\` was not started.`,
      )
    }

    const scriptCommands = workspaceScriptCommands(ctx.workspace)
    const verdict = classifyCommand(command, args, {
      scripts: Object.keys(scriptCommands),
      // What each script actually runs, so the policy judges the command
      // rather than the name the model chose for it.
      scriptCommands,
      // Scripts preflight has started and watched work.
      verifiedScripts: opts.verifiedScripts,
    })

    if (verdict.tier === 'never') {
      commands?.start({
        runId: ctx.runId, phase: ctx.phase, task: ctx.task,
        command, argv: args, cwd: ctx.workspace.root,
        decision: 'refused', decisionKey: verdict.key, decisionWhy: verdict.reason,
      })
      throw new SandboxViolation(`${command} ${args.join(' ')}: ${verdict.reason}`)
    }
    /*
     * ── A package-manager subcommand is not a program ─────────────────────
     *
     * Watched on 2026-09-30: an approval card appeared reading
     *
     *     install --save-dev vite
     *     not a recognised build command
     *
     * because the model emitted `{command: "install", args: [...]}` and lost
     * the `npm`. The same slip made six calls fail earlier with `spawn dev
     * ENOENT`.
     *
     * The first version of this checked whether the program existed, and was
     * wrong: Git for Windows ships GNU coreutils, so `install` is a real
     * program — it copies files and sets permissions. The model's call
     * therefore *ran*, did something unrelated, and exited 1. Existence was
     * never the question.
     *
     * These words are arguments to a package manager and are not plausible as
     * programs in a build workspace. Naming them is a narrow, deterministic
     * rule that catches the actual mistake, and it keeps a person from being
     * asked to approve a command whose own description says it is not
     * recognised — a question they can only answer wrongly.
     */
    const PACKAGE_SUBCOMMAND_HINT: Record<string, string> = {
      install: 'npm install', i: 'npm install', ci: 'npm ci',
      add: 'npm install', uninstall: 'npm uninstall', remove: 'npm uninstall',
      run: 'npm run', exec: 'npx', dlx: 'npx',
    }
    const meant = PACKAGE_SUBCOMMAND_HINT[command.toLowerCase()]
    if (meant) {
      throw new Error(
        `unknown_command: '${command}' is an argument to a package manager, not a program. `
        + `You called \`${command} ${args.join(' ')}\`; you meant \`${meant} ${args.join(' ')}\`. `
        + 'Put the program in `command` and everything else in `args`.',
      )
    }

    if (!existsSync(join(ctx.workspace.root, command)) && !programExists(command)) {
      throw new Error(
        `unknown_command: there is no program called '${command}' on this machine. `
        + `You called \`${command} ${args.join(' ')}\`.`,
      )
    }

    let approvalId: string | null = null
    if (verdict.tier === 'ask') {
      events?.emit({
        type: 'command.awaiting_approval', runId: ctx.runId,
        command: `${command} ${args.join(' ')}`.trim(), reason: verdict.reason,
      })
      const outcome = await approvals.request({
        runId: ctx.runId,
        projectId: ctx.projectId,
        key: verdict.key,
        action: `${command} ${args.join(' ')}`.trim(),
        reason: verdict.reason,
      })
      approvalId = outcome.id ?? null
      if (!outcome.allowed) {
        commands?.start({
          runId: ctx.runId, phase: ctx.phase, task: ctx.task,
          command, argv: args, cwd: ctx.workspace.root,
          decision: 'denied', decisionKey: verdict.key, decisionWhy: verdict.reason,
          approvalId,
        })
        throw new Error(`approval_${outcome.status}: ${command} ${args.join(' ')}`)
      }
    }

    /*
     * ── Refusing the fourth attempt at the third identical failure ────────
     *
     * Asked before the command runs, so the attempt that would be over the
     * limit never happens. Asking afterwards would mean a run that is going
     * nowhere still pays for one more install, one more four-minute test
     * suite, one more everything.
     *
     * The count comes out of the database rather than a counter in this
     * process: a daemon restart mid-build would otherwise hand the model a
     * fresh three attempts at what has already failed six times.
     */
    const priorSignature = noProgress && lastFailureSignature.get(signatureKey(ctx, command, args))
    if (noProgress && priorSignature && noProgress.exhausted(ctx.runId, priorSignature)) {
      const report = noProgress.record({
        runId: ctx.runId, phase: ctx.phase, task: ctx.task,
        signature: priorSignature,
        rootError: lastFailureText.get(signatureKey(ctx, command, args)) ?? 'the same failure, repeatedly',
      })
      events?.emit({
        type: 'command.blocked', runId: ctx.runId,
        command: `${command} ${args.join(' ')}`.trim(),
        attempts: report.attempts, recommendation: report.recommendation,
      })
      throw new Error(
        `no_progress: \`${command} ${args.join(' ')}\` has failed ${report.attempts} times with the `
        + `same error, and was not run again.\n\n${report.rootError}\n\n${report.recommendation}`,
      )
    }

    const record = commands?.start({
      runId: ctx.runId, phase: ctx.phase, task: ctx.task,
      command, argv: args, cwd: ctx.workspace.root,
      decision: verdict.tier === 'ask' ? 'approved' : 'auto',
      decisionKey: verdict.key, decisionWhy: verdict.reason,
      approvalId,
    })
    events?.emit({
      type: 'command.started', runId: ctx.runId,
      command: `${command} ${args.join(' ')}`.trim(),
      decision: verdict.tier === 'ask' ? 'approved' : 'auto',
    })

    /*
     * ── Live output, redacted a line at a time ───────────────────────────
     *
     * Not per chunk. A pipe delivers whatever happened to arrive, so a token
     * can be split across two reads and neither half matches anything — the
     * stored copy would be clean and the terminal would show the secret,
     * which is the worst of both.
     *
     * Lines are the smallest unit a secret reliably sits inside. The tail,
     * with no newline after it, is held until the command finishes rather
     * than emitted half-formed.
     */
    const partial: Record<'stdout' | 'stderr', string> = { stdout: '', stderr: '' }
    const emitLines = (stream: 'stdout' | 'stderr', chunk: string, flush = false): void => {
      if (!events || !record) return
      partial[stream] += chunk
      const pieces = partial[stream].split(/\r?\n/)
      partial[stream] = flush ? '' : (pieces.pop() ?? '')
      for (const line of pieces) {
        if (line === '') continue
        events.emit({
          type: 'command.output', runId: ctx.runId, commandId: record.id,
          stream, chunk: redact(line, ownSecrets).text,
        })
      }
      if (flush && pieces.length === 0) return
    }

    const startedAt = Date.now()
    const result = await runCommand({
      command, args,
      cwd: ctx.workspace.root,
      timeoutMs: opts.commandTimeoutMs,
      maxOutputChars: opts.maxOutputChars,
      signal: ctx.signal,
      onOutput: (stream, chunk) => emitLines(stream, chunk),
    })
    emitLines('stdout', '', true)
    emitLines('stderr', '', true)
    const durationMs = Date.now() - startedAt

    /*
     * ── A command that failed must not come back looking like one that worked ──
     *
     * This returned the result whatever the exit code was. The result carries
     * `exitCode`, so the information was technically present — and a 7B model
     * reading a JSON blob does not weigh it, so it read a failed install as a
     * finished one and said so out loud:
     *
     *     "The webpack-dev-server has been installed successfully."
     *     "I have installed the necessary dependencies."
     *
     * Neither had happened. `npm install -D webpack-cli` exited in 754ms, four
     * times, installing nothing, and was recorded as a success every time —
     * while the install that did work took 10,495ms. The model then built its
     * next three steps on a workspace it had been told the wrong shape of, and
     * the terminal showed a tidy row of ticks throughout.
     *
     * Throwing puts it in front of the model as `ERROR: ...`, which is the same
     * shape as every other tool failure and the one thing it cannot read as
     * success. Tests that fail arrive this way too, which is right: a red suite
     * is something to react to, and the output comes with it.
     */
    /*
     * ── Redacted once, here, and that is the only version anyone sees ─────
     *
     * The same text goes to the model, to the database, to the terminal and
     * into the error message. Redacting separately at each would guarantee
     * they eventually disagree, and the one that drifted would be whichever
     * nobody was looking at.
     *
     * `npm install` prints the registry it authenticated to; a failing script
     * echoes its environment. Neither is caught by refusing to read .env — the
     * file was never read, the value arrived on stdout.
     */
    const safe: RunCommandResult = {
      ...result,
      stdout: redact(result.stdout, ownSecrets).text,
      stderr: redact(result.stderr, ownSecrets).text,
    }
    const combined = [safe.stdout, safe.stderr]
      .map((part) => (part ?? '').trim()).filter(Boolean).join('\n')
    const key = signatureKey(ctx, command, args)

    if (safe.exitCode !== 0) {
      const said = [safe.stderr, safe.stdout]
        .map((part) => (part ?? '').trim()).filter(Boolean).join('\n').slice(0, 1_200)
      const message = `command_failed: ${command} ${args.join(' ')} exited ${safe.exitCode}`
        + (safe.timedOut ? ' (timed out)' : '')
        + (said ? `\n${said}` : ' It printed nothing.')

      const finished = record && commands?.finish(record.id, {
        status: safe.timedOut ? 'timed_out' : 'failed',
        exitCode: safe.exitCode, timedOut: safe.timedOut,
        durationMs, output: combined, errorText: message,
      })

      // Remembered so the *next* attempt at this command is refused before it
      // runs, rather than after it has cost its four minutes.
      if (finished?.signature) {
        lastFailureSignature.set(key, finished.signature)
        lastFailureText.set(key, message)
      }

      limiter.failure(ctx.phase, message)
      events?.emit({
        type: safe.timedOut ? 'command.timed_out' : 'command.failed',
        runId: ctx.runId, command: `${command} ${args.join(' ')}`.trim(),
        exitCode: safe.exitCode, ms: durationMs,
      })
      throw new Error(message)
    }

    // A command that works is a materially different outcome, so the run is
    // no longer repeating itself — whatever it does next starts from zero.
    lastFailureSignature.delete(key)
    lastFailureText.delete(key)

    if (record) commands?.finish(record.id, { status: 'ok', exitCode: 0, durationMs, output: combined })
    events?.emit({
      type: 'command.completed', runId: ctx.runId,
      command: `${command} ${args.join(' ')}`.trim(), exitCode: 0, ms: durationMs,
    })

    return safe
  }

  const defs: Array<ToolDefinition & { handler: (p: any, ctx: ExecContext) => Promise<unknown> }> = [
    {
      name: 'read_file',
      description: 'Read a UTF-8 file from the project workspace. Params: path (relative to the workspace root).',
      schema: z.object({ path: z.string().min(1) }).strict(),
      parameters: obj({ path: str }, ['path']),
      async handler(p, ctx) {
        const abs = ctx.workspace.resolve(p.path)
        const size = statSync(abs).size
        if (size > MAX_READ_BYTES) throw new Error(`file_too_large: ${p.path} is ${size} bytes`)
        return { content: readFileSync(abs, 'utf8'), bytes: size }
      },
    },
    {
      name: 'write_file',
      description:
        'Create a NEW file. Params: path, content. Parent directories are created. '
        + 'This fails if the file already exists — use edit_file to change part of one, or replace_file '
        + 'with a reason to discard all of it. A package.json written here must be a valid one: '
        + 'dependencies map a name to a version string, never a list of names.',
      schema: z.object({ path: z.string().min(1), content: z.string() }).strict(),
      parameters: obj({ path: str, content: str }, ['path', 'content']),
      async handler(p, ctx) {
        const m = filesFor(ctx).create(p.path, p.content, mutationCtx(ctx))
        return { bytesWritten: m.bytesAfter, mutationId: m.id }
      },
    },
    {
      name: 'replace_file',
      description:
        'Discard all of an existing file and write new contents. Params: path, content, reason. '
        + 'High-risk: prefer edit_file for a targeted change. The previous contents are kept and the '
        + 'change can be undone. This will not rewrite package.json — use edit_package_manifest — and '
        + 'it refuses a rewrite of build configuration that would throw most of the file away.',
      schema: z.object({
        path: z.string().min(1), content: z.string(), reason: z.string().min(1),
      }).strict(),
      parameters: obj({ path: str, content: str, reason: str }, ['path', 'content', 'reason']),
      async handler(p, ctx) {
        const m = filesFor(ctx).replace(p.path, p.content, mutationCtx(ctx, p.reason))
        return { bytesWritten: m.bytesAfter, mutationId: m.id, previousKept: Boolean(m.preHash) }
      },
    },
    {
      name: 'edit_file',
      description:
        'Replace an exact string in a file. Params: path, old_string, new_string. '
        + 'old_string must appear exactly once; the call fails otherwise rather than guessing which one was meant.',
      schema: z.object({
        path: z.string().min(1), old_string: z.string().min(1), new_string: z.string(),
      }).strict(),
      parameters: obj({ path: str, old_string: str, new_string: str }, ['path', 'old_string', 'new_string']),
      async handler(p, ctx) {
        const m = filesFor(ctx).patch(p.path, p.old_string, p.new_string, mutationCtx(ctx))
        return { replaced: 1, mutationId: m.id }
      },
    },
    {
      name: 'edit_package_manifest',
      description:
        'Change package.json one field at a time. Params: operations (a list), reason (optional). '
        + 'Each operation is one of: {"op":"add_dependency","name":"react","version":"^18.3.1","dev":false}, '
        + '{"op":"remove_dependency","name":"left-pad"}, {"op":"set_script","name":"dev","command":"vite"}, '
        + '{"op":"remove_script","name":"dev"}. Everything you do not name is left exactly as it is, so '
        + 'this is the ONLY way to change package.json — writing the whole file is refused. '
        + 'Adding a dependency here does not install it; run the install separately.',
      schema: z.object({
        operations: z.array(z.union([
          z.object({
            op: z.literal('add_dependency'), name: z.string().min(1),
            version: z.string().min(1), dev: z.boolean().optional(),
          }).strict(),
          z.object({ op: z.literal('remove_dependency'), name: z.string().min(1) }).strict(),
          z.object({
            op: z.literal('set_script'), name: z.string().min(1), command: z.string().min(1),
          }).strict(),
          z.object({ op: z.literal('remove_script'), name: z.string().min(1) }).strict(),
        ])).min(1),
        reason: z.string().optional(),
      }).strict(),
      parameters: obj({
        operations: {
          type: 'array',
          description: 'One or more operations. Each has an "op" of add_dependency, remove_dependency, '
            + 'set_script or remove_script, plus that operation\'s fields.',
          items: { type: 'object' },
        },
        reason: str,
      }, ['operations']),
      async handler(p, ctx) {
        const m = filesFor(ctx).editManifest(p.operations, mutationCtx(ctx, p.reason))
        return { applied: p.operations.length, mutationId: m.id, bytesWritten: m.bytesAfter }
      },
    },
    {
      name: 'list_files',
      description: 'List files and directories. Params: path (default "."), recursive (default false). '
        + 'node_modules, .git, dist and build are skipped.',
      schema: z.object({ path: z.string().optional(), recursive: z.boolean().optional() }).strict(),
      parameters: obj({ path: str, recursive: { type: 'boolean' } }, []),
      async handler(p, ctx) {
        const abs = ctx.workspace.resolve(p.path ?? '.')
        const out: string[] = []
        walk(abs, out, ctx.workspace.root, p.recursive === true)
        return { entries: out.sort() }
      },
    },
    {
      name: 'search_code',
      description: 'Search file contents with a regular expression. Params: query, glob (substring of the path), max.',
      schema: z.object({
        query: z.string().min(1), glob: z.string().optional(), max: z.number().int().positive().optional(),
      }).strict(),
      parameters: obj({ query: str, glob: str, max: { type: 'integer' } }, ['query']),
      async handler(p, ctx) {
        let re: RegExp
        try { re = new RegExp(p.query, 'i') } catch (e: any) {
          throw new Error(`bad_pattern: ${e.message}`)
        }
        const files: string[] = []
        walk(ctx.workspace.root, files, ctx.workspace.root, true)
        const limit = Math.min(p.max ?? 50, MAX_SEARCH_RESULTS)
        const matches: Array<{ path: string; line: number; text: string }> = []
        for (const rel of files) {
          if (rel.endsWith('/')) continue
          if (p.glob && !rel.includes(p.glob)) continue
          if (matches.length >= limit) break
          const check = ctx.workspace.check(rel)
          if (!check.ok) continue
          let text: string
          try { text = readFileSync(check.path, 'utf8') } catch { continue }
          const lines = text.split('\n')
          for (let i = 0; i < lines.length && matches.length < limit; i++) {
            const line = lines[i] ?? ''
            if (re.test(line)) matches.push({ path: rel, line: i + 1, text: line.slice(0, 300) })
          }
        }
        return { matches, truncated: matches.length >= limit }
      },
    },
    {
      name: 'create_directory',
      description: 'Create a directory, including parents. Params: path.',
      schema: z.object({ path: z.string().min(1) }).strict(),
      parameters: obj({ path: str }, ['path']),
      async handler(p, ctx) {
        mkdirSync(ctx.workspace.resolve(p.path), { recursive: true })
        return { created: true }
      },
    },
    {
      name: 'run_command',
      description:
        'Run a command in the workspace. Params: command (no path separators), args (array). '
        + "The project's own package.json scripts and read-only git run unattended; anything else asks the user first.",
      schema: z.object({
        command: z.string().min(1), args: z.array(z.string()).optional(),
      }).strict(),
      parameters: obj({ command: str, args: { type: 'array', items: str } }, ['command']),
      handler: (p, ctx) => gatedCommand(p.command, p.args ?? [], ctx),
    },
    {
      name: 'run_tests',
      description: "Run the workspace's own test script. Params: args (extra arguments, optional).",
      schema: z.object({ args: z.array(z.string()).optional() }).strict(),
      parameters: obj({ args: { type: 'array', items: str } }, []),
      async handler(p, ctx) {
        if (!workspaceScripts(ctx.workspace).includes('test')) {
          throw new Error('no_test_script: this workspace has no "test" script in package.json')
        }
        const extra = p.args?.length ? ['--', ...p.args] : []
        return gatedCommand('npm', ['run', 'test', ...extra], ctx)
      },
    },
    {
      name: 'start_server',
      description:
        'Start a long-running script (usually "dev") and wait until it reports a URL. '
        + 'Params: script (a package.json script name). Returns the process id, port and URL.',
      schema: z.object({ script: z.string().min(1).optional() }).strict(),
      parameters: obj({ script: str }, []),
      async handler(p, ctx) {
        const script = p.script ?? 'dev'
        const scripts = workspaceScripts(ctx.workspace)
        if (!scripts.includes(script)) {
          throw new Error(`no_such_script: '${script}' is not in package.json (have: ${scripts.join(', ') || 'none'})`)
        }
        return processes.start({
          runId: ctx.runId,
          cwd: ctx.workspace.root,
          command: 'npm',
          args: ['run', script],
        })
      },
    },
    {
      name: 'stop_server',
      description: 'Stop a process started by start_server. Params: id.',
      schema: z.object({ id: z.string().min(1) }).strict(),
      parameters: obj({ id: str }, ['id']),
      async handler(p) {
        return { stopped: await processes.stop(p.id) }
      },
    },
    {
      name: 'inspect_output',
      description: 'Read the tail of a running or stopped process. Params: id, lines (default 100).',
      schema: z.object({ id: z.string().min(1), lines: z.number().int().positive().optional() }).strict(),
      parameters: obj({ id: str, lines: { type: 'integer' } }, ['id']),
      async handler(p) {
        const proc = processes.get(p.id)
        if (!proc) throw new Error(`no_such_process: ${p.id}`)
        return { status: proc.status, exitCode: proc.exitCode, url: proc.url, lines: processes.logs(p.id, p.lines) }
      },
    },
    {
      name: 'git_diff',
      description: 'Show the working-tree diff. Params: staged (default false).',
      schema: z.object({ staged: z.boolean().optional() }).strict(),
      parameters: obj({ staged: { type: 'boolean' } }, []),
      handler: (p, ctx) => gatedCommand('git', p.staged ? ['diff', '--staged'] : ['diff'], ctx),
    },
    {
      name: 'git_commit',
      description: 'Stage everything and commit. Params: message.',
      schema: z.object({ message: z.string().min(1) }).strict(),
      parameters: obj({ message: str }, ['message']),
      async handler(p, ctx) {
        await gatedCommand('git', ['add', '-A'], ctx)
        return gatedCommand('git', ['commit', '-m', p.message], ctx)
      },
    },
  ]

  const byName = new Map(defs.map((d) => [d.name, d]))

  return {
    definitions: () => defs.map(({ name, description, schema, parameters }) => ({ name, description, schema, parameters })),

    async run(tool, params, ctx) {
      const def = byName.get(tool)
      if (!def) throw new Error(`no_such_tool: ${tool}`)

      // Budget first: a phase that has run out stops before it can act, not
      // after. Charged per attempt, including ones that fail validation, so a
      // model cannot loop for free on a malformed call.
      const budget = limiter.tool(ctx.phase)
      if (!budget.ok) throw new Error(`limit_reached: ${budget.reason}`)

      const parsed = def.schema.safeParse(params ?? {})
      if (!parsed.success) {
        throw new Error(`bad_params: ${parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`)
      }

      opts.onToolCall?.({ tool, params: parsed.data, ctx })
      if (!existsSync(ctx.workspace.root)) throw new SandboxViolation('workspace no longer exists')
      return def.handler(parsed.data, ctx)
    },
  }
}
