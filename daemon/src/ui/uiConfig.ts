// daemon/src/ui/uiConfig.ts
//
// Where FlowAgent lives, and why it may not move.
//
// ── 5273 is a data address ───────────────────────────────────────────────────
//
// The entire application state — documents, topics, settings, about 1.7 MB —
// is in localStorage, and localStorage is keyed by ORIGIN. The origin is
// http://localhost:5273 because .claude/launch.json carried `autoPort: true`
// and Claude Code happened to allocate 5273.
//
// Serve the app on any other port and it opens completely empty, with every
// document still on disk and unreachable. So this constant is not a preference
// and not a default: it is the address of the user's data. Changing it is a
// data migration, not a config change.
//
// ── Opt-in, so nothing breaks until it is switched on ────────────────────────
//
// Without FLOWAGENT_SERVE_UI the daemon behaves exactly as it always has: its
// own sticky port from daemon.json, no static serving. Vite keeps 5273 during
// development. The two modes want the same port and are therefore mutually
// exclusive by construction, which is correct — nobody runs both at once.

export const UI_PORT = 5273

export interface UiMode {
  serveUi: boolean
  /** The port to bind, or null to leave the existing behaviour alone. */
  port: number | null
}

export function uiMode(env: Record<string, string | undefined>): UiMode {
  const serveUi = env.FLOWAGENT_SERVE_UI === '1'
  if (!serveUi) return { serveUi: false, port: null }
  const override = Number(env.FLOWAGENT_UI_PORT)
  return { serveUi: true, port: Number.isFinite(override) && override > 0 ? override : UI_PORT }
}

/**
 * The port to actually bind: the pinned (or overridden) UI port when serving
 * the UI, otherwise the daemon's own configured port — falling back to 0,
 * meaning "let the OS choose," exactly as before this module existed.
 *
 * This is the one place that decides which of `mode.port` and
 * `configuredPort` wins. It exists as its own pure function, rather than
 * inlined at the call site, so that precedence is a tested decision: nothing
 * else about server.ts's startup path needs a running server to verify.
 */
export function portToBind(mode: UiMode, configuredPort: number): number {
  if (mode.serveUi) return mode.port ?? UI_PORT
  return configuredPort ?? 0
}

/**
 * What to say when the port is taken.
 *
 * Falling back to another port would automate the exact data loss this module
 * exists to prevent, so the daemon refuses. The message has to carry the
 * consequence, because "EADDRINUSE" reads as a triviality and somebody will
 * "fix" it by picking a free port.
 */
export function portConflictMessage(port: number): string {
  return [
    `FlowAgent cannot start: port ${port} is already in use.`,
    '',
    `${port} is where your documents live. localStorage is keyed by origin, so`,
    'serving the app anywhere else would open an empty FlowAgent over data that',
    'is still on disk. The daemon refuses to pick another port for that reason.',
    '',
    'If you are developing, Vite wants this port too — stop the daemon first:',
    '  Stop-ScheduledTask -TaskName FlowAgentDaemon',
    '',
    'Otherwise find what is holding it:',
    `  Get-NetTCPConnection -LocalPort ${port} | Select-Object OwningProcess`,
  ].join('\n')
}

/**
 * Whether a listen() failure is the one conflict this module exists to
 * report: the pinned UI port already being taken. EADDRINUSE while NOT
 * serving the UI is the daemon's ordinary port behaviour and none of this
 * module's business — it must propagate unchanged, which is why `serveUi`
 * gates this before the error code is even looked at.
 */
export function isPinnedPortConflict(mode: UiMode, err: unknown): boolean {
  if (!mode.serveUi) return false
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'EADDRINUSE'
}
