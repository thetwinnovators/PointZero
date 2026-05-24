// launcher/LauncherService.js
// Lifecycle manager for the FlowAgent daemon process. No HTTP knowledge.
import { existsSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { spawn } from 'node:child_process'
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

    const tsxCli     = join(DAEMON_DIR, 'node_modules', 'tsx', 'dist', 'cli.mjs')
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
    const nodeArgs = ['--use-system-ca', tsxCli, serverEntry]
    const proc = spawn(process.execPath, nodeArgs, {
      cwd:   DAEMON_DIR,
      env:   { ...process.env, NODE_TLS_REJECT_UNAUTHORIZED: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    this.#proc = proc
    this.#pid  = proc.pid ?? null

    proc.stdout?.on('data', (chunk) => {
      const line = `[daemon] ${chunk.toString().trimEnd()}`
      this.#log(line)
      process.stdout.write(`\x1b[36m${line}\x1b[0m\n`)
    })
    proc.stderr?.on('data', (chunk) => {
      const line = `[daemon:err] ${chunk.toString().trimEnd()}`
      this.#log(line)
      process.stderr.write(`\x1b[31m${line}\x1b[0m\n`)
    })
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

    // Startup health poll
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

    await new Promise((resolve) => {
      if (!this.#proc) { this.#setState('offline'); resolve(); return }

      const timer = setTimeout(() => {
        this.#log('[launcher] force-killing daemon (stop timeout)')
        if (this.#proc) try { this.#proc.kill('SIGKILL') } catch {}
        this.#setState('offline')
        resolve()
      }, STOP_KILL_TIMEOUT_MS)

      this.#proc.once('exit', () => { clearTimeout(timer); this.#setState('offline'); resolve() })
    })
  }

  async restart() {
    await this.stop()
    this.start()
  }

  killOnExit() {
    const kill = () => {
      if (this.#proc) { try { this.#proc.kill('SIGTERM') } catch {} ; this.#proc = null }
    }
    process.once('exit',   kill)
    process.once('SIGINT',  () => { kill(); process.exit(0) })
    process.once('SIGTERM', () => { kill(); process.exit(0) })
  }
}
