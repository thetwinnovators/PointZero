/**
 * Is the coding model able to do this before we ask it to do all of it?
 *
 * ── What this is for ─────────────────────────────────────────────────────
 *
 * A build is forty minutes of model calls. Finding out in minute thirty-eight
 * that the model does not emit tool calls is the expensive way to learn it,
 * and it is how several runs here ended: `qwen2.5-coder:7b` reports `tools` in
 * `/api/show` and writes the call out as prose in `message.content`, which an
 * agent loop reads as a turn that did nothing.
 *
 * `/api/show` describes the template, not the behaviour. The only way to know
 * whether a model will call a tool is to give it one and see. So this does:
 * one tool, one trivial instruction, a short budget.
 *
 * ── And the scripts ──────────────────────────────────────────────────────
 *
 * The command policy allows a project script to run unattended when it runs a
 * known build tool. `verifiedScripts` is the stronger claim — preflight
 * started it and watched it work — and this is what earns it. A script is only
 * added after it has run and exited zero *here*, which means an unfamiliar
 * script name cannot be waved through on the strength of looking plausible.
 *
 * Nothing is added speculatively, and nothing is added for a script that was
 * not run. The safe direction when the information is missing is the empty
 * list: the policy then asks, which is the behaviour without this file at all.
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ModelProvider } from '../models/provider.js'
import { classOf } from '../models/providerError.js'
import { runCommand } from '../execution/commandRunner.js'
import type { CheckResult } from './contracts.js'

const PROBE_TIMEOUT_MS = 45_000
/** Long enough for a dev script to say it is up; short enough not to stall. */
const SCRIPT_TIMEOUT_MS = 90_000

export interface CoderPreflight {
  ok: boolean
  checks: CheckResult[]
  /**
   * Scripts this preflight ran and saw exit zero. Empty is the safe answer and
   * the common one — the policy falls back to asking.
   */
  verifiedScripts: string[]
  /** What to offer when the coding model cannot do the work. */
  recovery: RecoveryOption[]
}

export type RecoveryOption =
  | { kind: 'switch_model'; detail: string }
  | { kind: 'hosted_provider'; detail: string }
  | { kind: 'iterate_mode'; detail: string }
  | { kind: 'template'; detail: string }

/** The four ways forward when the coder cannot carry a build on its own. */
export const RECOVERY_OPTIONS: RecoveryOption[] = [
  {
    kind: 'switch_model',
    detail: 'Choose a different local model for the coder role — one that emits tool calls as '
      + 'tool calls rather than describing them.',
  },
  {
    kind: 'hosted_provider',
    detail: 'Point the coder role at a hosted provider. The provider interface is one file; '
      + 'nothing above it changes.',
  },
  {
    kind: 'iterate_mode',
    detail: 'Work task by task in Iterate, where each step is small enough for this model and you '
      + 'see what it did before the next one starts.',
  },
  {
    kind: 'template',
    detail: 'Start from the verified template, which is deterministic, and ask the model only for '
      + 'the parts that differ from it.',
  },
]

const ok = (id: string, label: string, ms: number, measured?: CheckResult['measured']): CheckResult =>
  ({ id, label, status: 'ok', required: true, ms, measured })

const failed = (id: string, label: string, ms: number, detail: string): CheckResult =>
  ({ id, label, status: 'failed', required: true, ms, detail })

/**
 * Give the model one tool and a trivial reason to use it.
 *
 * The task is deliberately the smallest thing that cannot be answered in
 * prose. A model that writes "I will create the file" instead of calling
 * `write_file` has told us what we needed to know, in four seconds rather than
 * in forty minutes.
 */
export async function probeToolUse(
  provider: ModelProvider, model: string, signal?: AbortSignal,
): Promise<CheckResult> {
  const started = Date.now()
  try {
    const turn = await provider.chatWithTools(
      [
        {
          role: 'system',
          content: 'You write code by calling tools. Never describe an edit instead of making it.',
        },
        {
          role: 'user',
          content: 'Create a file called hello.txt containing exactly: hello\n'
            + 'Call the tool. Do not reply with prose.',
        },
      ],
      [{
        name: 'write_file',
        description: 'Create a new file.',
        parameters: {
          type: 'object',
          properties: { path: { type: 'string' }, content: { type: 'string' } },
          required: ['path', 'content'],
          additionalProperties: false,
        },
      }],
      { model, timeoutMs: PROBE_TIMEOUT_MS, signal, temperature: 0 },
    )
    const ms = Date.now() - started

    if (turn.toolCalls.length === 0) {
      return failed(
        'coder.tools', 'the coder model calls tools', ms,
        `${model} answered without calling the tool it was given. `
        + (turn.text ? `It said: "${turn.text.slice(0, 160)}". ` : '')
        + 'A model that describes edits instead of making them produces a build that reports '
        + 'progress and writes nothing. Choose a different model for the coder role.',
      )
    }

    const call = turn.toolCalls[0]!
    if (call.name !== 'write_file' || typeof call.arguments.path !== 'string') {
      return failed(
        'coder.tools', 'the coder model calls tools', ms,
        `${model} called '${call.name}' with arguments that do not match the schema it was given.`,
      )
    }

    return ok('coder.tools', 'the coder model calls tools', ms, {
      model, toolCalls: turn.toolCalls.length, firstTool: call.name,
    })
  } catch (e) {
    const ms = Date.now() - started
    const failure = classOf(e)
    return failed(
      'coder.tools', 'the coder model calls tools', ms,
      `${model} could not be reached for a tool-use probe (${failure}): `
      + `${e instanceof Error ? e.message : String(e)}`,
    )
  }
}

/**
 * Run a script and report whether it worked.
 *
 * Used to earn a place in `verifiedScripts`, so it is deliberately strict:
 * exit zero, inside the time allowed, or it does not count. A script that
 * times out is not verified — it may be a dev server that never exits, and
 * "never exits" is exactly what a `dev` script does, which is why dev scripts
 * are not probed this way.
 */
export async function probeScript(
  workspaceRoot: string, script: string, signal?: AbortSignal,
): Promise<{ script: string; ok: boolean; detail: string; ms: number }> {
  const started = Date.now()
  try {
    const result = await runCommand({
      command: 'npm', args: ['run', script],
      cwd: workspaceRoot,
      timeoutMs: SCRIPT_TIMEOUT_MS,
      signal,
    })
    const ms = Date.now() - started
    return {
      script,
      ok: result.exitCode === 0,
      ms,
      detail: result.exitCode === 0
        ? `npm run ${script} exited 0 in ${ms}ms`
        : `npm run ${script} exited ${result.exitCode}${result.timedOut ? ' (timed out)' : ''}`,
    }
  } catch (e) {
    return {
      script, ok: false, ms: Date.now() - started,
      detail: e instanceof Error ? e.message : String(e),
    }
  }
}

/** Scripts worth probing: ones that terminate. A dev server does not. */
const PROBEABLE = ['typecheck', 'type-check', 'lint', 'test', 'build']

export interface CoderPreflightParams {
  provider: ModelProvider
  model: string
  /** When present, its terminating scripts are probed to earn verification. */
  workspaceRoot?: string | null
  signal?: AbortSignal
}

export async function runCoderPreflight(params: CoderPreflightParams): Promise<CoderPreflight> {
  const checks: CheckResult[] = []

  const toolUse = await probeToolUse(params.provider, params.model, params.signal)
  checks.push(toolUse)

  const verifiedScripts: string[] = []

  if (params.workspaceRoot && existsSync(join(params.workspaceRoot, 'package.json'))) {
    let declared: string[] = []
    try {
      const pkg = JSON.parse(readFileSync(join(params.workspaceRoot, 'package.json'), 'utf8'))
      const scripts = pkg?.scripts
      if (scripts && typeof scripts === 'object' && !Array.isArray(scripts)) {
        declared = Object.keys(scripts)
      }
    } catch {
      // A manifest that will not parse is the manifest check's problem, and it
      // is recorded there. Here it simply means nothing can be verified.
      declared = []
    }

    for (const script of PROBEABLE) {
      if (!declared.includes(script)) continue
      const probe = await probeScript(params.workspaceRoot, script, params.signal)
      checks.push({
        id: `script.${script}`,
        label: `npm run ${script}`,
        status: probe.ok ? 'ok' : 'failed',
        // Not required: a project without a passing lint is not a project that
        // cannot be built. This decides unattended running, nothing more.
        required: false,
        ms: probe.ms,
        detail: probe.ok ? undefined : probe.detail,
      })
      if (probe.ok) verifiedScripts.push(script)
    }
  }

  const requiredFailed = checks.some((c) => c.required && c.status === 'failed')

  return {
    ok: !requiredFailed,
    checks,
    verifiedScripts,
    recovery: requiredFailed ? RECOVERY_OPTIONS : [],
  }
}

export const __testing = { PROBEABLE, PROBE_TIMEOUT_MS, SCRIPT_TIMEOUT_MS }
