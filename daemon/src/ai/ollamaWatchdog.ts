// daemon/src/ai/ollamaWatchdog.ts
//
// Detects and self-heals the "wedged runner" failure mode diagnosed live on
// 2026-07-19: Ollama's control plane (/api/tags, /api/version) answers in
// milliseconds while every INFERENCE request hangs forever — the runner
// process is stuck, and with keep_alive:-1 it is never evicted. Health checks
// pass, every AI feature in the app silently dies.
//
// Detection: a tick probes the control plane, then runs a tiny real
// generation. The wedge signature is control-OK + inference-timeout.
//
// Safety against false positives (a legitimately busy Ollama serializes
// requests, so a long generation makes probes queue):
//   - a restart needs TWO consecutive failed inference probes, one tick apart
//     (default 8 min). Every in-app client aborts its generation at ≤5 min,
//     so nothing legitimate can hold the slot across two spaced probes.
//   - any successful inference resets the strike counter.
//   - after maxRestartsPerWindow restarts in windowMs it gives up (one
//     notification) until a healthy probe resets the window — no restart loops.
//   - if the control plane itself is down or the model isn't pulled, the
//     watchdog does NOTHING: that's container-down / user-config territory,
//     owned by Docker's restart policy and the user, not us.

export interface WatchdogDeps {
  /** Control-plane probe — true only when the API answers AND the model is pulled. */
  probeControl(): Promise<boolean>
  /** Real inference probe — true when a tiny generation completes. Must not hang (caller-side timeout). */
  probeInference(): Promise<boolean>
  /** Restart the Ollama container. Resolves true when the command succeeded. */
  restart(): Promise<boolean>
  /** Notification sink (fire-and-forget). */
  notify(n: {
    eventType: string
    severity: 'info' | 'warning' | 'success'
    title: string
    body?: string
    sourceLabel: string
  }): void
  /** Injectable clock for tests. */
  now?(): number
}

export interface WatchdogOptions {
  strikesToRestart?: number      // default 2
  maxRestartsPerWindow?: number  // default 2
  windowMs?: number              // default 6 h
  intervalMs?: number            // default 8 min
}

export type WatchdogTickState =
  | 'healthy' | 'control-down' | 'strike' | 'restarted' | 'restart-failed' | 'gave-up'

export class OllamaWatchdog {
  private strikes = 0
  private restartTimes: number[] = []
  private gaveUp = false
  private timer: ReturnType<typeof setInterval> | null = null
  private ticking = false

  private readonly strikesToRestart: number
  private readonly maxRestartsPerWindow: number
  private readonly windowMs: number
  private readonly intervalMs: number

  constructor(private readonly deps: WatchdogDeps, opts: WatchdogOptions = {}) {
    this.strikesToRestart     = opts.strikesToRestart     ?? 2
    this.maxRestartsPerWindow = opts.maxRestartsPerWindow ?? 2
    this.windowMs             = opts.windowMs             ?? 6 * 60 * 60_000
    this.intervalMs           = opts.intervalMs           ?? 8 * 60_000
  }

  start(): void {
    this.stop()
    this.timer = setInterval(() => {
      this.tick().catch((e: any) => console.warn('[ollama-watchdog] tick error:', e?.message))
    }, this.intervalMs)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) { clearInterval(this.timer); this.timer = null }
  }

  async tick(): Promise<WatchdogTickState> {
    if (this.ticking) return 'healthy'  // overlapping-tick guard (probes can run ~60s)
    this.ticking = true
    try {
      return await this.evaluate()
    } finally {
      this.ticking = false
    }
  }

  private now(): number { return this.deps.now ? this.deps.now() : Date.now() }

  private async evaluate(): Promise<WatchdogTickState> {
    const controlOk = await this.deps.probeControl().catch(() => false)
    if (!controlOk) {
      // Container down or model missing — not the wedge signature; not ours to fix.
      this.strikes = 0
      return 'control-down'
    }

    const inferenceOk = await this.deps.probeInference().catch(() => false)
    if (inferenceOk) {
      this.strikes = 0
      this.gaveUp = false
      this.restartTimes = []  // healthy inference clears the give-up window
      return 'healthy'
    }

    this.strikes++
    console.warn(`[ollama-watchdog] wedge strike ${this.strikes}/${this.strikesToRestart} — control plane healthy, inference not completing`)
    if (this.strikes < this.strikesToRestart) return 'strike'

    // Confirmed wedge. Backoff check first.
    const cutoff = this.now() - this.windowMs
    this.restartTimes = this.restartTimes.filter((t) => t > cutoff)
    if (this.restartTimes.length >= this.maxRestartsPerWindow) {
      if (!this.gaveUp) {
        this.gaveUp = true
        this.deps.notify({
          eventType: 'ollama_watchdog_gave_up',
          severity: 'warning',
          title: 'Ollama keeps wedging — manual attention needed',
          body: `Auto-restarted ${this.restartTimes.length}× in the last ${Math.round(this.windowMs / 3600_000)}h and inference is hung again. Not restarting further — check GPU/driver health.`,
          sourceLabel: 'Ollama Watchdog',
        })
      }
      return 'gave-up'
    }

    const ok = await this.deps.restart().catch(() => false)
    this.strikes = 0
    if (!ok) {
      this.deps.notify({
        eventType: 'ollama_watchdog_restart_failed',
        severity: 'warning',
        title: 'Ollama restart failed',
        body: 'Inference is wedged (API healthy, generations hanging) but `docker restart ollama` failed — restart it manually.',
        sourceLabel: 'Ollama Watchdog',
      })
      return 'restart-failed'
    }

    this.restartTimes.push(this.now())
    console.warn('[ollama-watchdog] wedge confirmed — restarted the ollama container')
    this.deps.notify({
      eventType: 'ollama_watchdog_restarted',
      severity: 'warning',
      title: 'Ollama auto-restarted',
      body: 'Inference was hung while the API stayed healthy (wedged runner). The watchdog restarted the container; the model reloads on the next request (~15s).',
      sourceLabel: 'Ollama Watchdog',
    })
    return 'restarted'
  }
}
