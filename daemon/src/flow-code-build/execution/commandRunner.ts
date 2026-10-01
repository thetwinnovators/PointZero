/**
 * One-shot command execution for a build.
 *
 * ── Why not `adapters/shellAdapter` ──────────────────────────────────────
 *
 * That adapter spreads `process.env` into every child. For the daemon's own
 * agents that is fine; for a build it is not, because whatever a command prints
 * comes back as a tool result — into the model's context and into the stored
 * run log. A single `npm config list` or a crash dump would put the daemon's
 * whole environment somewhere it can never be withdrawn from. Rather than
 * change a shared adapter that other agents depend on, builds run through this.
 *
 * The differences are all of that kind: nothing inherited but PATH, output
 * capped so a runaway process cannot exhaust memory or a context window, and
 * the timeout kills the tree rather than the one process Node can see.
 */

import { spawn } from 'node:child_process'
import { resolveExecutable } from './resolveExecutable.js'

export interface RunCommandParams {
  command: string
  args: string[]
  cwd: string
  timeoutMs?: number
  /** Added on top of the scrubbed base. Never includes secrets. */
  env?: Record<string, string>
  maxOutputChars?: number
  /** Aborted when the run is cancelled; the process tree is killed with it. */
  signal?: AbortSignal
  /** Called with output as it arrives, for a terminal that shows it live. */
  onOutput?: (stream: 'stdout' | 'stderr', chunk: string) => void
}

export interface RunCommandResult {
  stdout: string
  stderr: string
  exitCode: number
  durationMs: number
  timedOut: boolean
  /** True when output hit the cap and was cut. */
  truncated: boolean
  /** True when it was stopped because the run was cancelled. */
  cancelled: boolean
}

const DEFAULT_TIMEOUT = 120_000
const DEFAULT_MAX_OUTPUT = 100_000

/**
 * Whether this Node accepts `--use-system-ca` from NODE_OPTIONS.
 *
 * It was allowlisted in 22.15 and 23.8. Node 20 knows the flag but refuses it
 * there and exits before running anything, so setting it unconditionally would
 * break every command on an older runtime.
 */
function systemCaAllowed(): boolean {
  const [maj = 0, min = 0] = process.versions.node.split('.').map(Number)
  return maj >= 24 || (maj === 23 && min >= 8) || (maj === 22 && min >= 15)
}

/**
 * The minimum a build tool needs to find its interpreter and write temp files.
 * Everything else — tokens, keys, proxy credentials, the daemon's own config —
 * stays out.
 *
 * The two TLS variables are the exception, and they earn it. This machine runs
 * antivirus that terminates TLS and re-signs with its own root, so a child with
 * a bare environment cannot reach the npm registry at all — it fails with
 * UNABLE_TO_VERIFY_LEAF_SIGNATURE, which reads like a network fault and is not
 * one. Trusting the machine's own certificate store is a property of the
 * machine, not a secret: neither variable carries a credential, and without
 * them a build can never install a dependency here.
 */
export function scrubbedEnv(extra?: Record<string, string>): Record<string, string> {
  const base: Record<string, string> = {
    PATH: process.env.PATH ?? '',
    // npm and node refuse to run without these on Windows.
    SystemRoot: process.env.SystemRoot ?? '',
    COMSPEC: process.env.COMSPEC ?? '',
    TEMP: process.env.TEMP ?? process.env.TMPDIR ?? '',
    TMP: process.env.TMP ?? process.env.TMPDIR ?? '',
    HOME: process.env.HOME ?? '',
    USERPROFILE: process.env.USERPROFILE ?? '',
    // Keeps npm from rewriting output with colour codes the model then reads.
    NO_COLOR: '1',
    CI: '1',
  }

  // A CA bundle the daemon was told to trust, passed on rather than rediscovered.
  if (process.env.NODE_EXTRA_CA_CERTS) base.NODE_EXTRA_CA_CERTS = process.env.NODE_EXTRA_CA_CERTS
  if (systemCaAllowed()) base.NODE_OPTIONS = '--use-system-ca'

  for (const [k, v] of Object.entries(base)) if (!v) delete base[k]
  return { ...base, ...(extra ?? {}) }
}

export function runCommand(params: RunCommandParams): Promise<RunCommandResult> {
  const timeoutMs = params.timeoutMs ?? DEFAULT_TIMEOUT
  const cap = params.maxOutputChars ?? DEFAULT_MAX_OUTPUT
  const start = Date.now()

  // Resolved before spawn so a Windows batch shim becomes `node <entry>.js`
  // rather than needing a shell. Throws for a shim with nothing behind it.
  const exe = resolveExecutable(params.command)

  return new Promise<RunCommandResult>((resolve, reject) => {
    const child = spawn(exe.file, [...exe.prefixArgs, ...params.args], {
      cwd: params.cwd,
      /*
       * ── stdin is closed, so a prompt cannot hang the build ────────────
       *
       * Node defaults every stream to a pipe. That gives the child an stdin
       * nobody ever writes to and nobody ever closes, so a tool that asks a
       * question waits on it for ever. webpack-cli did exactly that:
       *
       *     CLI for webpack must be installed.
       *     Do you want to install 'webpack-cli' (yes/no):
       *
       * and the dev server sat there until the ready timeout, reported as
       * "started but announced no URL" — a hang dressed as a mystery.
       *
       * 'ignore' hands it /dev/null instead. A read returns EOF at once, and
       * a prompting tool gives up and exits with a message that says what it
       * wanted. CI=1 is already in the scrubbed environment and most tools
       * honour it; this is for the ones that do not.
       */
      stdio: ['ignore', 'pipe', 'pipe'],
      env: scrubbedEnv(params.env),
      shell: false,
      windowsHide: true,
      detached: process.platform !== 'win32',
    })

    let stdout = ''
    let stderr = ''
    let truncated = false
    let timedOut = false
    let cancelled = false

    const collect = (into: 'out' | 'err') => (d: Buffer): void => {
      const text = d.toString('utf8')
      params.onOutput?.(into === 'out' ? 'stdout' : 'stderr', text)
      if (into === 'out') {
        if (stdout.length >= cap) { truncated = true; return }
        stdout += text.slice(0, cap - stdout.length)
        if (stdout.length >= cap) truncated = true
      } else {
        if (stderr.length >= cap) { truncated = true; return }
        stderr += text.slice(0, cap - stderr.length)
        if (stderr.length >= cap) truncated = true
      }
    }
    child.stdout?.on('data', collect('out'))
    child.stderr?.on('data', collect('err'))

    /**
     * The tree, not just the child.
     *
     * `npm run dev` is a shim: killing it leaves the server it started holding
     * the port, and the next attempt fails for a reason that has nothing to do
     * with the code.
     */
    const killTree = (): void => {
      try {
        if (process.platform === 'win32' && child.pid !== undefined) {
          spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, shell: false })
        } else if (child.pid !== undefined) {
          process.kill(-child.pid, 'SIGKILL')
        }
      } catch { child.kill('SIGKILL') }
    }

    const timer = setTimeout(() => { timedOut = true; killTree() }, timeoutMs)

    // A cancelled run must not leave a four-minute install running to the end.
    const onAbort = (): void => { cancelled = true; killTree() }
    params.signal?.addEventListener('abort', onAbort, { once: true })
    const done = (): void => {
      clearTimeout(timer)
      params.signal?.removeEventListener('abort', onAbort)
    }

    child.on('error', (err) => {
      done()
      reject(new Error(`command_failed: ${err.message}`))
    })

    child.on('close', (code) => {
      done()
      resolve({
        stdout,
        stderr,
        exitCode: timedOut || cancelled ? -1 : (code ?? -1),
        durationMs: Date.now() - start,
        timedOut,
        truncated,
        cancelled,
      })
    })
  })
}

export const __testing = { scrubbedEnv }
