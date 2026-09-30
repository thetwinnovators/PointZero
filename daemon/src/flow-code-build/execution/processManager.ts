/**
 * Long-lived processes a build starts — dev servers, watchers.
 *
 * Separate from one-shot command execution because the failure mode is
 * different. A command that hangs wastes a timeout; a dev server that is
 * started and never tracked survives the run, holds its port, and is still
 * serving the previous build when the next one starts. So every process is
 * owned by a run from the moment it spawns, and there are three ways it dies:
 * the run stops it, the run is cancelled, or the daemon exits.
 *
 * ── Killing it properly ──────────────────────────────────────────────────
 *
 * `npm run dev` is a shim that spawns node, which spawns the bundler. Killing
 * the child Node knows about leaves the two underneath it running, still
 * holding the port — which looks exactly like a dev server that refused to
 * stop. So the whole tree goes: `taskkill /T` on Windows, a negative-PID signal
 * to the process group elsewhere, which is why processes are spawned detached
 * on POSIX.
 *
 * These are the manager's own children, so this does not go through the agent
 * command policy — that governs what a model may ask for, not how the daemon
 * cleans up after it.
 */

import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { resolveExecutable } from './resolveExecutable.js'
import { scrubbedEnv } from './commandRunner.js'

/** Lines kept per process. Enough to diagnose a crash, bounded for memory. */
const MAX_LOG_LINES = 500
/** Lines of output carried on the error when a process dies before it is up. */
const EXIT_CONTEXT_LINES = 12
const MAX_LINE_CHARS = 2_000
const DEFAULT_READY_TIMEOUT = 60_000

export type ProcessStatus = 'starting' | 'running' | 'exited' | 'stopped' | 'failed'

export interface ManagedProcess {
  id: string
  runId: string
  command: string
  args: string[]
  cwd: string
  pid?: number
  /** Parsed from the server's own output, when it announces one. */
  port?: number
  url?: string
  status: ProcessStatus
  startedAt: string
  exitedAt?: string
  exitCode?: number
  error?: string
}

export interface StartParams {
  runId: string
  cwd: string
  command: string
  args: string[]
  /** Scrubbed environment; nothing is inherited unless passed here. */
  env?: Record<string, string>
  /** Wait for this in the output before reporting ready. */
  readyPattern?: RegExp
  readyTimeoutMs?: number
}

export interface ProcessManager {
  start(params: StartParams): Promise<ManagedProcess>
  stop(id: string): Promise<boolean>
  stopRun(runId: string): Promise<number>
  stopAll(): Promise<number>
  list(runId?: string): ManagedProcess[]
  get(id: string): ManagedProcess | undefined
  /** Tail of this process's combined output. */
  logs(id: string, lines?: number): string[]
}

export interface ProcessManagerOptions {
  /** Streamed to the run's live log. */
  onLog?: (id: string, line: string) => void
  onStatus?: (proc: ManagedProcess) => void
}

/** Vite, Next and friends all print a localhost URL when they are ready. */
const URL_LINE = /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):(\d{2,5})\S*/i

interface Entry {
  meta: ManagedProcess
  child: ChildProcess
  logs: string[]
}

function killTree(pid: number): void {
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, shell: false })
    } else {
      // Negative pid signals the whole group; requires detached: true at spawn.
      process.kill(-pid, 'SIGTERM')
    }
  } catch {
    // Already gone, or the group no longer exists. Either way there is nothing
    // left to kill, and a failure here must not stop the rest of the cleanup.
  }
}

export function createProcessManager(opts: ProcessManagerOptions = {}): ProcessManager {
  const procs = new Map<string, Entry>()

  const push = (entry: Entry, chunk: string): void => {
    for (const raw of chunk.split(/\r?\n/)) {
      if (!raw) continue
      const line = raw.length > MAX_LINE_CHARS ? `${raw.slice(0, MAX_LINE_CHARS)}… [truncated]` : raw
      entry.logs.push(line)
      if (entry.logs.length > MAX_LOG_LINES) entry.logs.shift()
      opts.onLog?.(entry.meta.id, line)

      if (entry.meta.port === undefined) {
        const m = URL_LINE.exec(line)
        if (m) {
          entry.meta.port = Number(m[1])
          entry.meta.url = m[0]
        }
      }
    }
  }

  const setStatus = (entry: Entry, status: ProcessStatus): void => {
    entry.meta.status = status
    opts.onStatus?.({ ...entry.meta })
  }

  return {
    start(params) {
      const id = randomUUID()
      const meta: ManagedProcess = {
        id,
        runId: params.runId,
        command: params.command,
        args: params.args,
        cwd: params.cwd,
        status: 'starting',
        startedAt: new Date().toISOString(),
      }

      // Same reason as commandRunner: a Windows `.cmd` shim cannot be spawned
      // without a shell, and a dev server is not worth reintroducing one for.
      const exe = resolveExecutable(params.command)
      const child = spawn(exe.file, [...exe.prefixArgs, ...params.args], {
        cwd: params.cwd,
        // The same scrubbed environment one-shot commands get — a dev server
        // has no more business seeing the daemon's environment than they do,
        // and its output is read back just the same.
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

      const entry: Entry = { meta, child, logs: [] }
      procs.set(id, entry)
      meta.pid = child.pid

      child.stdout?.on('data', (d) => push(entry, d.toString('utf8')))
      child.stderr?.on('data', (d) => push(entry, d.toString('utf8')))

      return new Promise<ManagedProcess>((resolve, reject) => {
        let done = false
        const finish = (fn: () => void): void => { if (!done) { done = true; clearTimeout(timer); fn() } }

        const timer = setTimeout(() => {
          // Not a failure: a watcher that prints nothing is still running. The
          // caller gets it as-is and can read the logs.
          finish(() => { setStatus(entry, 'running'); resolve({ ...meta }) })
        }, params.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT)

        const ready = (): void => finish(() => { setStatus(entry, 'running'); resolve({ ...meta }) })

        const watch = (chunk: Buffer): void => {
          const text = chunk.toString('utf8')
          if (params.readyPattern ? params.readyPattern.test(text) : URL_LINE.test(text)) ready()
        }
        child.stdout?.on('data', watch)
        child.stderr?.on('data', watch)

        child.on('error', (err) => {
          meta.error = err.message
          setStatus(entry, 'failed')
          finish(() => reject(new Error(`process_failed: ${err.message}`)))
        })

        child.on('close', (code) => {
          meta.exitCode = code ?? -1
          meta.exitedAt = new Date().toISOString()
          if (meta.status !== 'stopped') setStatus(entry, code === 0 ? 'exited' : 'failed')
          /*
           * Exiting before it was ready is a real failure — the caller asked
           * for a running server and there is not one.
           *
           * The last few lines it printed come with it. They were being
           * captured all along and thrown away at exactly the moment they were
           * worth something: "npm exited with 1 before it was ready" sent a
           * reader looking through the whole project for a fault that npm had
           * already named on the line above.
           */
          const tail = entry.logs.slice(-EXIT_CONTEXT_LINES).map((l) => l.trim()).filter(Boolean)
          const said = tail.length ? `\n${tail.join('\n')}` : ' It printed nothing.'
          finish(() => reject(new Error(
            `process_exited: ${meta.command} exited with ${code} before it was ready.${said}`,
          )))
        })
      })
    },

    // Stopped processes are kept, not forgotten. The reason a server was
    // stopped is usually in the last few lines it printed, and those lines are
    // needed *after* it is down — by the debug step, and by the run report.
    async stop(id) {
      const entry = procs.get(id)
      if (!entry) return false
      if (entry.meta.pid !== undefined && entry.meta.status === 'running') killTree(entry.meta.pid)
      setStatus(entry, 'stopped')
      entry.meta.exitedAt = new Date().toISOString()
      return true
    },

    async stopRun(runId) {
      let n = 0
      for (const entry of procs.values()) {
        if (entry.meta.runId !== runId || entry.meta.status === 'stopped') continue
        if (entry.meta.pid !== undefined) killTree(entry.meta.pid)
        setStatus(entry, 'stopped')
        entry.meta.exitedAt = new Date().toISOString()
        n++
      }
      return n
    },

    // Only used when the daemon is going down, so the logs are cleared too —
    // nothing will be left to read them.
    async stopAll() {
      let n = 0
      for (const entry of procs.values()) {
        if (entry.meta.status === 'stopped') continue
        if (entry.meta.pid !== undefined) killTree(entry.meta.pid)
        setStatus(entry, 'stopped')
        n++
      }
      procs.clear()
      return n
    },

    list(runId) {
      return [...procs.values()]
        .filter((e) => !runId || e.meta.runId === runId)
        .map((e) => ({ ...e.meta }))
    },

    get(id) {
      const e = procs.get(id)
      return e ? { ...e.meta } : undefined
    },

    logs(id, lines = 100) {
      const e = procs.get(id)
      if (!e) return []
      return e.logs.slice(-Math.max(1, lines))
    },
  }
}

/**
 * Stop everything this manager owns when the daemon goes down.
 *
 * Returned so the caller can unregister — a manager per run would otherwise
 * accumulate listeners on `process` and trip Node's max-listeners warning.
 */
export function cleanUpOnExit(manager: ProcessManager): () => void {
  const handler = (): void => { void manager.stopAll() }
  process.once('exit', handler)
  process.once('SIGINT', handler)
  process.once('SIGTERM', handler)
  return () => {
    process.off('exit', handler)
    process.off('SIGINT', handler)
    process.off('SIGTERM', handler)
  }
}
