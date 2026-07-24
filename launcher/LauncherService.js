// launcher/LauncherService.js
// Lifecycle manager for the FlowAgent daemon process. No HTTP knowledge.
//
// The daemon is spawned DETACHED with its output redirected to
// ~/.flowagent/daemon.log, so it survives the Vite dev server closing. The
// trading engine and schedulers therefore keep running when the app isn't
// open; the next app session adopts the running daemon via /health instead
// of spawning a second one. Explicit Stop/Restart in the System panel still
// shut it down gracefully over HTTP.
import { existsSync, readFileSync, openSync, closeSync, readSync, statSync, renameSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { spawn, execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { request } from 'node:http'
import { homedir } from 'node:os'

const __dirname = dirname(fileURLToPath(import.meta.url))

// Walk up from __dirname until we find a daemon/ that has tsx installed.
// This handles git worktrees where daemon/node_modules doesn't exist — the
// walk continues up to the main project root where the real install lives.
function resolveDaemonDir() {
  let dir = join(__dirname, '..')
  for (let i = 0; i < 8; i++) {
    const candidate = join(dir, 'daemon')
    if (existsSync(join(candidate, 'node_modules', 'tsx', 'dist', 'cli.mjs'))) {
      return candidate
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return join(__dirname, '..', 'daemon') // fallback (will surface the normal error)
}

const DAEMON_DIR = resolveDaemonDir()

const MAX_LOGS              = 200
const STARTUP_POLL_MS       = 1_000
const STARTUP_TIMEOUT_MS    = 30_000
const ONLINE_POLL_MS        = 5_000
const HEALTH_FAIL_THRESHOLD = 3
const STOP_KILL_TIMEOUT_MS  = 5_000
const ERROR_RETRY_MS        = 15_000 // retry adopting a daemon that appeared after an error

// Detached-daemon output lands here (the startup task's script uses the same
// file). Rotated once at spawn when it outgrows the cap.
const DAEMON_LOG      = join(homedir(), '.flowagent', 'daemon.log')
const LOG_ROTATE_BYTES = 5 * 1024 * 1024

function rotateLogIfLarge() {
  try {
    if (existsSync(DAEMON_LOG) && statSync(DAEMON_LOG).size > LOG_ROTATE_BYTES) {
      renameSync(DAEMON_LOG, `${DAEMON_LOG}.old`)
    }
  } catch { /* rotation is best-effort */ }
}

/** Last `maxLines` lines of the daemon log (reads at most the final 64 KB). */
export function daemonLogTail(maxLines = 100) {
  try {
    if (!existsSync(DAEMON_LOG)) return []
    const size  = statSync(DAEMON_LOG).size
    const start = Math.max(0, size - 64 * 1024)
    const fd    = openSync(DAEMON_LOG, 'r')
    try {
      const buf = Buffer.alloc(size - start)
      readSync(fd, buf, 0, buf.length, start)
      return buf.toString('utf8').split(/\r?\n/).filter(Boolean).slice(-maxLines)
    } finally { closeSync(fd) }
  } catch { return [] }
}

export class LauncherService {
  #state        = 'offline'
  #proc         = null
  #pid          = null
  #port         = null
  #startedAt    = null
  #lastError    = null
  #logs         = []
  #pollTimer    = null
  #failCount    = 0
  #subscribers  = new Set()

  // ── Read-only accessors ────────────────────────────────────────────────────

  get state() { return this.#state }
  get logs()  { return [...this.#logs] }

  getStatus() {
    return {
      state:      this.#state,
      pid:        this.#pid,
      port:       this.#port,
      uptimeSec:  this.#startedAt ? Math.floor((Date.now() - this.#startedAt) / 1000) : 0,
      startedAt:  this.#startedAt ? new Date(this.#startedAt).toISOString() : null,
      lastError:  this.#lastError,
    }
  }

  subscribe(fn) {
    this.#subscribers.add(fn)
    return () => this.#subscribers.delete(fn)
  }

  // ── Internals ──────────────────────────────────────────────────────────────

  #setState(s) {
    this.#state = s
    for (const fn of this.#subscribers) try { fn(this) } catch {}
  }

  #log(line) {
    this.#logs.push(line)
    if (this.#logs.length > MAX_LOGS) this.#logs.shift()
  }

  #readDaemonCfg() {
    try {
      const file = join(homedir(), '.flowagent', 'daemon.json')
      if (!existsSync(file)) return null
      return JSON.parse(readFileSync(file, 'utf8'))
    } catch { return null }
  }

  #pingHealth(port) {
    return new Promise((resolve) => {
      const req = request(
        { hostname: '127.0.0.1', port, path: '/health', method: 'GET' },
        (res) => { resolve(res.statusCode === 200); res.resume() },
      )
      req.on('error', () => resolve(false))
      req.setTimeout(2_000, () => { req.destroy(); resolve(false) })
      req.end()
    })
  }

  /** Fire the per-user "FlowAgentDaemon" scheduled task (registered by
   *  daemon/scripts/install-startup-task.ps1). Resolves false when the task
   *  doesn't exist or schtasks errors, so callers can fall back to spawning. */
  #runStartupTask() {
    return new Promise((resolve) => {
      execFile('schtasks', ['/run', '/tn', 'FlowAgentDaemon'], { windowsHide: true }, (err) => resolve(!err))
    })
  }

  #postShutdown(port, token) {
    return new Promise((resolve) => {
      const req = request({
        hostname: '127.0.0.1', port,
        path: '/system/shutdown',
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Length': '0' },
      }, () => resolve())
      req.on('error', () => resolve())
      req.setTimeout(3_000, () => { req.destroy(); resolve() })
      req.end()
    })
  }

  #stopPollTimer() {
    if (this.#pollTimer) { clearTimeout(this.#pollTimer); this.#pollTimer = null }
  }

  #scheduleOnlinePoll() {
    this.#stopPollTimer()
    this.#failCount = 0
    const tick = async () => {
      if (this.#state !== 'online' && this.#state !== 'paused' && this.#state !== 'degraded') return
      const cfg = this.#readDaemonCfg()
      const ok  = cfg ? await this.#pingHealth(cfg.port) : false
      if (ok) { this.#failCount = 0 }
      else {
        this.#failCount++
        if (this.#failCount >= HEALTH_FAIL_THRESHOLD) {
          this.#log('[launcher] daemon unreachable — marking offline')
          this.#stopPollTimer()
          this.#proc = null; this.#pid = null
          this.#setState('offline')
          return
        }
      }
      this.#pollTimer = setTimeout(tick, ONLINE_POLL_MS)
    }
    this.#pollTimer = setTimeout(tick, ONLINE_POLL_MS)
  }

  // After an error, retry once in case an external daemon has come up in the
  // meantime (e.g. the user ran `npm run daemon` in a separate terminal).
  #scheduleErrorRetry() {
    this.#stopPollTimer()
    this.#pollTimer = setTimeout(async () => {
      if (this.#state !== 'error' && this.#state !== 'offline') return
      this.#log('[launcher] retrying daemon adoption after error…')
      await this.#doStart()
    }, ERROR_RETRY_MS)
  }

  // ── Public lifecycle ───────────────────────────────────────────────────────

  start() {
    if (['starting', 'online', 'paused', 'degraded'].includes(this.#state)) return
    this.#doStart()
  }

  async #doStart() {
    this.#stopPollTimer()

    // If a daemon is already running (externally or from a previous session),
    // adopt it instead of spawning a second one.
    const existingCfg = this.#readDaemonCfg()
    if (existingCfg) {
      const alive = await this.#pingHealth(existingCfg.port)
      if (alive) {
        this.#port      = existingCfg.port
        this.#startedAt = Date.now()
        this.#lastError = null
        this.#log(`[launcher] found existing daemon on port ${existingCfg.port} — adopting`)
        this.#setState('online')
        this.#scheduleOnlinePoll()
        return
      }
    }

    this.#setState('starting')
    this.#log('[launcher] starting daemon…')

    // Prefer the per-user "FlowAgentDaemon" scheduled task when available:
    // Task Scheduler launches in the real user session, so the daemon gets
    // normal network access even when this Vite runs inside a sandboxed
    // automation environment — a detached child of a sandboxed process loses
    // its network context (feeds fail with "fetch failed" while /health still
    // answers). This also makes the System panel's Restart button safe no
    // matter which environment owns the dev server. Falls back to a direct
    // detached spawn when the task isn't registered (fresh setups).
    const delegated = process.platform === 'win32' && await this.#runStartupTask()
    if (delegated) {
      this.#log('[launcher] delegated start to the FlowAgentDaemon scheduled task')
    } else {
      const tsxCli      = join(DAEMON_DIR, 'node_modules', 'tsx', 'dist', 'cli.mjs')
      const serverEntry = join(DAEMON_DIR, 'src', 'server.ts')

      if (!existsSync(join(DAEMON_DIR, 'package.json'))) {
        this.#lastError = 'daemon directory not found'
        this.#log(`[launcher] error: ${this.#lastError}`)
        this.#setState('error')
        this.#scheduleErrorRetry()
        return
      }
      if (!existsSync(tsxCli)) {
        this.#lastError = 'tsx not found — run npm install in daemon/'
        this.#log(`[launcher] error: ${this.#lastError}`)
        this.#setState('error')
        this.#scheduleErrorRetry()
        return
      }

      // Pass --use-system-ca so the daemon process trusts Windows system CA certs
      // for outbound HTTPS calls (same reason as the Vite dev-server startup flag).
      //
      // Detached + file stdio: the daemon must outlive this Vite process, and a
      // detached child writing to inherited pipes would crash with EPIPE the
      // moment Vite exits — so output goes straight to ~/.flowagent/daemon.log
      // (surfaced in the System panel via daemonLogTail).
      mkdirSync(join(homedir(), '.flowagent'), { recursive: true })
      rotateLogIfLarge()
      const logFd = openSync(DAEMON_LOG, 'a')
      const nodeArgs = ['--use-system-ca', tsxCli, serverEntry]
      let proc
      try {
        // TLS verification stays ON: --use-system-ca (above) trusts the Windows
        // cert store, which is the correct fix for local SSL interception. This
        // process sends brokerage credentials over HTTPS — never weaken it with
        // NODE_TLS_REJECT_UNAUTHORIZED=0.
        proc = spawn(process.execPath, nodeArgs, {
          cwd:      DAEMON_DIR,
          env:      { ...process.env },
          detached: true,
          stdio:    ['ignore', logFd, logFd],
        })
      } finally {
        closeSync(logFd) // child holds its own duplicate of the descriptor
      }
      proc.unref()
      this.#proc = proc
      this.#pid  = proc.pid ?? null

      proc.on('exit', (code, signal) => {
        this.#proc = null; this.#pid = null
        const unexpected = this.#state !== 'stopping'
        if (unexpected && code !== 0 && signal !== 'SIGTERM') {
          this.#log(`[launcher] daemon exited unexpectedly (code=${code} signal=${signal})`)
        }
        this.#stopPollTimer()
        if (unexpected && this.#state === 'online') this.#setState('offline')
        else if (this.#state === 'stopping')        this.#setState('offline')
      })
    }

    // Startup health poll — either path: the daemon rewrites daemon.json on
    // boot; a task-started daemon is adopted with no owned process handle.
    const deadline = Date.now() + STARTUP_TIMEOUT_MS
    await new Promise((resolve) => {
      const poll = async () => {
        if (this.#state !== 'starting') { resolve(); return }
        const cfg = this.#readDaemonCfg()
        if (cfg) {
          const ok = await this.#pingHealth(cfg.port)
          if (ok) {
            this.#port      = cfg.port
            this.#startedAt = Date.now()
            this.#lastError = null
            this.#log(`[launcher] daemon online on port ${cfg.port}`)
            this.#setState('online')
            this.#scheduleOnlinePoll()
            resolve()
            return
          }
        }
        if (Date.now() >= deadline) {
          this.#lastError = 'startup timeout after 30 s'
          this.#log(`[launcher] error: ${this.#lastError}`)
          this.#setState('error')
          if (this.#proc) try { this.#proc.kill('SIGTERM') } catch {}
          this.#scheduleErrorRetry()
          resolve()
          return
        }
        this.#pollTimer = setTimeout(poll, STARTUP_POLL_MS)
      }
      this.#pollTimer = setTimeout(poll, STARTUP_POLL_MS)
    })
  }

  async stop() {
    if (this.#state === 'offline' || this.#state === 'stopping') return
    this.#stopPollTimer()
    this.#setState('stopping')
    this.#log('[launcher] stopping daemon…')

    const cfg = this.#readDaemonCfg()
    if (cfg) await this.#postShutdown(cfg.port, cfg.token)

    if (this.#proc) {
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          this.#log('[launcher] force-killing daemon (stop timeout)')
          if (this.#proc) try { this.#proc.kill('SIGKILL') } catch {}
          this.#setState('offline')
          resolve()
        }, STOP_KILL_TIMEOUT_MS)

        this.#proc.once('exit', () => { clearTimeout(timer); this.#setState('offline'); resolve() })
      })
      return
    }

    // Adopted daemon — no process handle, so wait for /health to actually go
    // dark. Without this, restart() races in while the old daemon is still
    // dying, adopts the corpse, and ends up offline (seen live 2026-07-24).
    if (cfg) {
      const deadline = Date.now() + STOP_KILL_TIMEOUT_MS
      while (Date.now() < deadline && await this.#pingHealth(cfg.port)) {
        await new Promise((r) => setTimeout(r, 250))
      }
    }
    this.#setState('offline')
  }

  async restart() {
    await this.stop()
    this.start()
  }

  // NOTE: there is intentionally no kill-on-exit hook. The daemon is detached
  // precisely so the trading engine and schedulers survive the app closing;
  // only the explicit Stop/Restart controls (or /system/shutdown) end it.
}
