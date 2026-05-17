# Daemon UI Launcher with Health/Status Check

## Goal

Create a FlowAI system module that lets the user start, stop, restart, monitor, and safely interact with the standalone daemon from the UI while preserving the daemon as an independent runtime.[cite:131]

The UI must feel like the control center for the daemon, but the browser app must not directly spawn OS processes. A launcher/helper layer or desktop shell should handle privileged lifecycle actions because browser-based apps cannot reliably start local processes on their own for security reasons.[cite:131][cite:340][cite:346]

## Product framing

This module should be framed as **System Control** or **Daemon Control**, not just a power toggle. The daemon is the runtime backbone for task execution, scheduling, SQLite persistence, notifications, and operator tooling, so the UI should expose health, status, queue state, and lifecycle controls in one place.[cite:131][cite:223][cite:332]

## Core architecture

| Layer | Responsibility |
|---|---|
| FlowAI UI | Shows daemon state, health metrics, alerts, and control buttons. |
| Launcher Helper | Starts, stops, and restarts the daemon through a small trusted local service or desktop wrapper.[cite:346][cite:353] |
| Daemon | Runs task scheduling, execution engine, SQLite writes, notifications, and tool orchestration.[cite:131][cite:223][cite:335] |
| SQLite | Persists daemon state snapshots, event logs, task state, and notification history.[cite:223][cite:332] |

The UI talks to the launcher for lifecycle operations and to the daemon for health/state once the daemon is online. The launcher should expose only tightly scoped commands for FlowAI and must not act as a general process execution API.[cite:346][cite:353]

## Lifecycle states

The UI should support these states:

- `offline` — daemon unreachable.
- `starting` — launcher acknowledged the start request and health is pending.
- `online` — daemon healthy and ready.
- `degraded` — daemon reachable but one or more subsystems unhealthy.
- `paused` — daemon online but scheduler/execution intake paused.
- `stopping` — graceful shutdown in progress.
- `error` — launcher or daemon returned a fatal startup/runtime error.

These states should be shown consistently in the top-level system panel, global app banner, and any task/calendar areas that depend on the daemon.[cite:332]

## UI surfaces

### 1. System panel

Add a dedicated **System** or **Daemon** panel accessible from the left rail or settings area.

Display:
- Status pill
- Uptime
- Version
- Last heartbeat
- Active jobs count
- Queue depth
- Scheduler state
- Notification subsystem state
- SQLite connection state
- Recent errors count

Controls:
- Start daemon
- Stop daemon
- Restart daemon
- Pause scheduler
- Resume scheduler
- View logs
- Open diagnostics

### 2. Offline banner

When the daemon is offline, show a top-level banner:

> FlowAI daemon is offline. Start it to enable scheduled tasks, inbox execution, notifications, and operator tools.

Primary action: **Start daemon**.
Secondary action: **Diagnostics**.

### 3. Inline dependency states

Any screen that depends on the daemon should show contextual messaging:
- Calendar: “Scheduling unavailable until daemon is online.”
- Task inbox: “Execution state unavailable.”
- Alerts: “Delivery state unavailable.”

## Health model

The daemon should expose a health/status endpoint returning both top-level state and subsystem checks.

Example shape:

```json
{
  "status": "online",
  "version": "0.9.0",
  "uptimeSec": 4210,
  "lastHeartbeatAt": 1715921844000,
  "scheduler": {
    "status": "running",
    "nextWakeAt": 1715921900000,
    "queueDepth": 4
  },
  "database": {
    "status": "online",
    "engine": "sqlite",
    "path": "data/flowai.db"
  },
  "notifications": {
    "status": "degraded",
    "telegram": true,
    "email": true,
    "inApp": true
  },
  "execution": {
    "status": "online",
    "activeRuns": 2,
    "paused": false
  },
  "recentErrors": 1
}
```

## Launcher helper endpoints

The launcher should expose minimal endpoints:

| Endpoint | Method | Purpose |
|---|---|---|
| `/launcher/status` | `GET` | Returns launcher availability and whether daemon process is running. |
| `/launcher/start-daemon` | `POST` | Starts daemon if not already running. |
| `/launcher/stop-daemon` | `POST` | Gracefully shuts down daemon. |
| `/launcher/restart-daemon` | `POST` | Restarts daemon. |
| `/launcher/logs` | `GET` | Returns recent launcher lifecycle logs. |

The daemon itself should expose:

| Endpoint | Method | Purpose |
|---|---|---|
| `/system/health` | `GET` | Full health payload. |
| `/system/status` | `GET` | Lightweight runtime status. |
| `/system/pause-scheduler` | `POST` | Stops intake of new scheduled runs. |
| `/system/resume-scheduler` | `POST` | Resumes schedule processing. |
| `/system/logs` | `GET` | Recent daemon logs and errors. |
| `/system/shutdown` | `POST` | Graceful shutdown, usually called by launcher only. |

## UX behavior

### Start flow

1. User clicks **Start daemon**.
2. UI calls launcher `start-daemon`.
3. Status changes to `starting`.
4. UI polls `system/health` until the daemon reports healthy.
5. UI switches to `online` and refreshes dependent screens.[cite:131][cite:335]

### Stop flow

1. User clicks **Stop daemon**.
2. UI confirms action.
3. Launcher requests graceful shutdown.
4. UI shows `stopping`.
5. When health checks fail cleanly, UI shows `offline`.

### Restart flow

1. User clicks **Restart daemon**.
2. UI keeps current screen but overlays a reconnect state.
3. Launcher restarts daemon.
4. UI reconnects to health endpoint/SSE stream and restores state.

### Pause flow

Pause should not kill the daemon. It should stop new task execution while allowing safe completion of in-flight jobs unless the task policy explicitly permits cancellation.[cite:332][cite:334]

## Data model

### `daemon_state_snapshots`

```sql
id INTEGER PRIMARY KEY,
status TEXT NOT NULL,
version TEXT,
uptime_sec INTEGER,
last_heartbeat_at INTEGER,
scheduler_status TEXT,
queue_depth INTEGER,
active_runs INTEGER,
database_status TEXT,
notifications_status TEXT,
recent_errors INTEGER,
created_at INTEGER NOT NULL
```

### `daemon_events`

```sql
id INTEGER PRIMARY KEY,
event_type TEXT NOT NULL,
level TEXT NOT NULL,
message TEXT NOT NULL,
source TEXT NOT NULL,
metadata_json TEXT,
created_at INTEGER NOT NULL
```

### `launcher_events`

```sql
id INTEGER PRIMARY KEY,
action TEXT NOT NULL,
status TEXT NOT NULL,
message TEXT,
created_at INTEGER NOT NULL
```

## Guardrails

- The browser app must never directly execute arbitrary shell commands to manage the daemon.[cite:346]
- Launcher helper must only manage approved FlowAI processes.
- Stop/restart actions should require confirmation if active runs exist.
- Sensitive modules should support pause before stop.
- Health should degrade gracefully if only one subsystem fails.
- Logs should be inspectable from the UI for trust and debugging.[cite:335]

## Best v1 scope

Build first:
- System panel
- Launcher helper
- Daemon health endpoint
- Start/stop/restart controls
- Pause/resume scheduler
- Uptime, heartbeat, active jobs, queue depth
- Diagnostics/logs drawer
- Offline banner

Later:
- Auto-start on OS login
- Crash recovery policies
- Module-level toggles
- Desktop-wrapper lifecycle integration
- Auto-heal/restart thresholds

## Success criteria

The module is successful when the user can open FlowAI, see whether the daemon is healthy, start it from the UI through a safe launcher layer, stop or restart it without using terminal commands, and understand exactly why the system is online, offline, degraded, or paused.[cite:131][cite:340][cite:332]
