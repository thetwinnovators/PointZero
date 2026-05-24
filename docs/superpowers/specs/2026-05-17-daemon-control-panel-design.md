# Daemon Control Panel — Design Spec

**Date:** 2026-05-17
**Approach:** Option C — Vite plugin + `LauncherService` class

---

## Goal

Let the user start, stop, restart, monitor, and safely interact with the standalone FlowAgent daemon from the UI — without ever needing a terminal command — while keeping the daemon as an independent runtime the browser app never touches directly.

---

## Architecture

```
Browser  →  Vite plugin routes  →  LauncherService class  →  Daemon process
             /api/launcher/*          (launcher/LauncherService.js)
             /api/daemon-proxy/*  ─────────────────────────────────────────→  /system/*
```

| Layer | Responsibility |
|---|---|
| Browser | Shows daemon state, health metrics, alerts, and lifecycle controls |
| Vite plugin | Instantiates LauncherService; wires `/api/launcher/*` HTTP routes; existing daemon proxy unchanged |
| LauncherService | Owns all child-process knowledge: spawn, kill, restart, health polling, state machine, log capture |
| Daemon `/system/*` | Exposes health payload, pause/resume, shutdown, logs over authenticated HTTP |

---

## File Map

### New files

| File | Purpose |
|---|---|
| `launcher/LauncherService.js` | State machine + lifecycle logic. No HTTP knowledge. |
| `src/lib/daemon/launcherApi.js` | Browser client for `/api/launcher/*` — 5 thin fetch wrappers |
| `src/lib/daemon/systemApi.js` | Browser client for `/api/daemon-proxy/system/*` |
| `src/hooks/useDaemonStatus.js` | React hook: polls every 5 s, drives start/stop transitions, returns unified state |
| `src/views/SystemPanel.jsx` | Dedicated System Control page at `/system` |
| `src/components/layout/DaemonOfflineBanner.jsx` | App-wide amber banner when daemon is offline/error |

### Modified files

| File | What changes |
|---|---|
| `vite-plugin-daemon-info.js` | Import LauncherService; replace inline `startDaemon` block; add 5 `/api/launcher/*` routes |
| `daemon/src/server.ts` | Register `/system/*` routes; pass `queue`, `flowTrade`, `startedAt` ref into them |
| `daemon/src/queue/jobQueue.ts` | Add `pause()`, `resume()`, `isPaused` getter |
| `daemon/src/flow-trade/index.ts` | Add `pause()` / `resume()` — delegates to `Scheduler.clear()` and reschedule |
| `src/App.jsx` | Add `/system` route + `<DaemonOfflineBanner />` above `<main>` |
| `src/components/layout/LeftRail.jsx` | Add `{ to: '/system', label: 'System', icon: Server }` pinned at bottom |
| `src/components/settings/LocalOperatorPanel.jsx` | Add "Open System panel →" link when connected |

**13 files total — 6 new, 7 modified.**

---

## Section 1: LauncherService

Lives in `launcher/LauncherService.js`. Pure lifecycle logic, no HTTP.

### State machine

```
offline ──start()──► starting ──health ok──► online ──stop()──► stopping ──► offline
                         │                     │                                  ▲
                         └──timeout/3 fails──► error ──start()──► starting        │
                                                                                   │
                                          online ◄──health ok──  (health fails 3×)│
                                            │                                      │
                                         pause()                                   │
                                            ▼                                      │
                                          paused ──resume()──► online             │
                                                                                   │
                                          stopping ──process exit──► offline ──────┘
```

**States:**
- `offline` — daemon unreachable or not yet started
- `starting` — launcher acknowledged start; health pending
- `online` — daemon healthy and ready
- `degraded` — daemon reachable but `recentErrors > 0`
- `paused` — daemon online but scheduler/execution intake paused
- `stopping` — graceful shutdown in progress
- `error` — fatal startup or runtime error

### Public interface

```js
class LauncherService {
  get state()    // current state string
  get logs()     // string[] — last 200 lines of lifecycle output

  async start()    // no-op if already starting/online; spawns daemon, polls health
  async stop()     // POST /system/shutdown; kill after 5 s if no exit
  async restart()  // stop() then start()
  getStatus()      // { state, pid, port, uptimeSec, startedAt, lastError }
}
```

### What it absorbs from the current plugin

The `startDaemon()` function (lines 20–63 of `vite-plugin-daemon-info.js`) moves into LauncherService wholesale. The plugin shrinks from ~170 lines to ~60.

### Health polling

- During `start()`: poll `GET /health` every 1 s for up to 30 s. First 200 → `online`. Timeout → `error`.
- While `online`: poll every 5 s. Three consecutive failures → `offline`.

### Launcher HTTP routes (wired by Vite plugin)

| Route | Method | Action |
|---|---|---|
| `/api/launcher/status` | GET | `launcher.getStatus()` |
| `/api/launcher/start-daemon` | POST | `launcher.start()` |
| `/api/launcher/stop-daemon` | POST | `launcher.stop()` |
| `/api/launcher/restart-daemon` | POST | `launcher.restart()` |
| `/api/launcher/logs` | GET | `launcher.logs` |

---

## Section 2: Daemon `/system/*` endpoints

Six new authenticated routes added as a block in `daemon/src/server.ts`, sharing existing `queue`, `store`, `flowTrade`, and `eventLog` references.

### `GET /system/health`

Full payload, polled by `useDaemonStatus` every 5 s:

```json
{
  "status": "online",
  "version": "0.0.1",
  "uptimeSec": 4210,
  "lastHeartbeatAt": 1715921844000,
  "scheduler": { "status": "running", "queueDepth": 4 },
  "execution":  { "status": "online",  "activeRuns": 2, "paused": false },
  "database":   { "status": "online",  "engine": "sqlite" },
  "recentErrors": 0
}
```

`status` is `"degraded"` when `recentErrors > 0`. `uptimeSec` from `process.uptime()`.

### `GET /system/status`

Lightweight — `{ status, uptimeSec, activeRuns, queueDepth }`. Used for polling when full health is not needed.

### `POST /system/pause-scheduler`

Sets `queue.pause()` (new flag — `tick()` checks it before starting new work). Calls `flowTrade.pause()` (delegates to `Scheduler.clear()` + sets a `paused` flag). In-flight jobs run to completion.

### `POST /system/resume-scheduler`

Calls `queue.resume()` + `flowTrade.resume()` (reschedules next daily reset and EOD sweep from current time).

### `GET /system/logs`

Returns last 100 entries from `eventLog`, sorted by timestamp. Adds a bulk query method to `EventLog` that iterates across all job IDs.

### `POST /system/shutdown`

Calls `app.close()` then `process.exit(0)` after 500 ms drain. Only the launcher should call this; auth token protects it.

### JobQueue changes (`daemon/src/queue/jobQueue.ts`)

Add:
```ts
private paused = false
pause()  { this.paused = true }
resume() { this.paused = false; this.tick() }
get isPaused() { return this.paused }
```

`tick()` gains an early return when `this.paused`.

### FlowTradeModule changes (`daemon/src/flow-trade/index.ts`)

Add `pause()` / `resume()` methods. `pause()` calls `this.scheduler.clear()` and sets `this._paused = true`. `resume()` clears the flag and re-calls the schedule-next-reset and schedule-next-sweep logic.

---

## Section 3: Frontend

### `src/lib/daemon/launcherApi.js`

Five fetch wrappers over `/api/launcher/*`. Returns parsed JSON; throws on non-2xx.

### `src/lib/daemon/systemApi.js`

Same pattern for `/api/daemon-proxy/system/*`. The existing proxy injects the auth header — no token management needed here.

### `src/hooks/useDaemonStatus.js`

```js
const { state, health, start, stop, restart, pause, resume, logs } = useDaemonStatus()
```

- Polls `getLauncherStatus()` every 5 s
- When daemon is up, also polls `getDaemonHealth()` every 5 s (staggered 2.5 s)
- During `start()`: tightens poll to 1 s until `state === 'online'`
- Action functions call the API then trigger an immediate re-poll

### `src/views/SystemPanel.jsx`

Route `/system`. Three rows:

**Top row:** Status pill · Uptime · Version · Last heartbeat · Active jobs · Queue depth

**Middle row:** Subsystem cards — Scheduler, Execution, Database — each with a green/amber/red status dot

**Bottom row:** Start · Stop · Restart buttons (Stop/Restart show confirmation if `activeRuns > 0`) · Pause/Resume toggle · "View logs" button (opens a drawer with last 100 daemon + launcher lines)

### `src/components/layout/DaemonOfflineBanner.jsx`

Slim amber bar. Mounted in `App.jsx` above `<main>`. Visible when `state === 'offline' || state === 'error'`.

Contents: warning icon · "FlowAI daemon is offline. Start it to enable scheduled tasks, notifications, and operator tools." · **Start daemon** button · **Diagnostics** link to `/system`.

Disappears automatically when state returns to `online`.

---

## UX flows

### Start
1. User clicks Start daemon
2. UI calls `POST /api/launcher/start-daemon`
3. State → `starting`, banner changes to "Starting…"
4. Hook polls health at 1 s intervals
5. On first healthy response → state `online`, banner disappears

### Stop
1. User clicks Stop daemon (confirm if `activeRuns > 0`)
2. `POST /api/launcher/stop-daemon`
3. State → `stopping`
4. When health polls fail cleanly → state `offline`, banner reappears

### Restart
1. User clicks Restart
2. UI overlays reconnect state on current screen
3. Launcher: stop + start
4. Hook detects `starting` → `online` transition, restores UI

### Pause
Does not kill the daemon. Stops new job intake and flow-trade scheduling while allowing in-flight jobs to finish.

---

## Guardrails

- Browser never executes shell commands — all lifecycle actions go through `/api/launcher/*`
- Launcher manages only the FlowAgent daemon process
- Stop/Restart require confirmation if `activeRuns > 0`
- Auth token protects all `/system/*` endpoints
- Health degrades gracefully if one subsystem fails (status `degraded`, not `offline`)

---

## Out of scope (v1)

- Auto-start on OS login
- Crash recovery / auto-restart thresholds
- Module-level toggles
- Desktop wrapper / Electron lifecycle integration
- SQLite `daemon_state_snapshots` and `daemon_events` tables (logging stays in-memory for v1)
