# Alerts & Messaging — v1 Design

**Date:** 2026-05-17  
**Status:** Approved  
**Scope:** In-app notification center + Telegram delivery, daemon-backed SQLite, simple polling

---

## 1. Purpose

Alerts & Messaging is the communication layer for FlowAI. It translates system events into user-facing signals and gives the user control over which events reach which channels.

v1 delivers:
- In-app notification center (TopBar bell tray + `/alerts` page)
- Telegram delivery from the daemon (fires even when browser is closed)
- Durable delivery log in SQLite
- Per-event channel preferences
- Test-send actions for each channel

Email, quiet hours, SSE, and digest scheduling are explicit Phase 2 items.

---

## 2. Architecture

```
┌─────────────────────────────────────────────────────┐
│  Browser                                             │
│                                                      │
│  NotificationBell (TopBar) ← polling 5 s             │
│  NotificationTray          ← polling 5 s (open only) │
│  /alerts page              ← on mount + actions      │
│  useNotifications hook (shared cache)                │
│                                                      │
│  Browser-side emitters:                              │
│   • LauncherService → daemon_offline / degraded      │
│   • ApprovalDialog  → approval_needed                │
│   • Operator task   → task_started                   │
│        │ POST /notifications/emit                    │
└────────┼────────────────────────────────────────────┘
         ↓
┌─────────────────────────────────────────────────────┐
│  Daemon (notification service)                       │
│                                                      │
│  notificationService.ts                              │
│   • emit() — store alert, create deliveries, send    │
│   • Telegram delivery via direct HTTPS               │
│   • in_app delivery = stored alert row (no API call) │
│                                                      │
│  Daemon-internal emitters:                           │
│   • Scheduler task hooks (task_completed, failed)    │
│   • Health monitor (daemon_degraded)                 │
│                                                      │
│  SQLite (main daemon DB)                             │
│   notification_channels                              │
│   notification_policies                              │
│   notification_event_preferences                     │
│   notification_alerts                                │
│   notification_deliveries                            │
└─────────────────────────────────────────────────────┘
         ↓
    Telegram API (direct HTTPS from daemon process)
```

### Key boundaries

- **Daemon owns delivery and persistence.** It sends Telegram, stores alert records, and is the single source of truth for notification state.
- **Browser owns display.** It polls two cheap endpoints (`/unread-count`, `/alerts`) and emits events for browser-detected transitions.
- **Polling cadence is surface-specific:** unread count every 5 s always; tray alerts every 5 s while open; `/alerts` page on mount and after write actions with optional 30 s background refresh.
- **Polling suspends** when daemon state is not `online` — no wasted requests when the daemon is down.
- **Telegram credentials** are stored in `notification_channels.config_json` in the daemon's SQLite DB. The browser POSTs them once during channel setup. After that, the daemon handles everything independently.
- **`daemon_offline` is a browser-side, live-UI event only.** The daemon cannot store an alert for its own unreachability at the moment it goes down. While the daemon is unreachable, the browser displays the offline state via the DaemonOfflineBanner and optionally a local tray alert — but nothing is persisted. When the daemon comes back online, the browser does not retroactively emit a stored `daemon_offline` alert; the DaemonOfflineBanner clearing is the recovery signal. If Telegram delivery of a `daemon_offline` event is desired in future, a health-monitor watchdog in the daemon itself (detecting its own restart) is the correct implementation path.
- **v1 uses simple polling, not SSE.** SSE is a Phase 2 refinement.

---

## 3. Data Model

All tables are added to the **main daemon SQLite database** (not a separate file).

### `notification_channels`

One row per channel. Holds credentials and connection state.

```sql
CREATE TABLE notification_channels (
  id               TEXT PRIMARY KEY,
  channel_type     TEXT NOT NULL,
  -- 'in_app' | 'telegram'
  enabled          INTEGER NOT NULL DEFAULT 1,
  connection_state TEXT NOT NULL DEFAULT 'unconfigured',
  -- 'connected' | 'unconfigured' | 'error'
  config_json      TEXT,
  -- telegram: { "token": "...", "chatId": "..." } — strictly typed, validated on write
  -- in_app: NULL or {}
  last_test_at     INTEGER,
  last_test_status TEXT,
  -- 'ok' | 'failed'
  last_test_error  TEXT,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL
);
```

Telegram `config_json` shape is strictly `{ token: string, chatId: string }`. Any missing field sets `connection_state = 'unconfigured'`. No other keys are stored.

Seed rows created on first boot: `id = 'chan_inapp'` (always enabled, no config needed), `id = 'chan_telegram'` (disabled until user configures).

### `notification_policies`

One row for v1 (`id = 'default'`). Extensible per-agent in Phase 2.

```sql
CREATE TABLE notification_policies (
  id               TEXT PRIMARY KEY,
  in_app_enabled   INTEGER NOT NULL DEFAULT 1,
  telegram_enabled INTEGER NOT NULL DEFAULT 0,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL
);
```

### `notification_event_preferences`

Per-event-type channel matrix, keyed to a policy. Service falls back to global policy defaults when no row exists for an event type.

```sql
CREATE TABLE notification_event_preferences (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  policy_id        TEXT NOT NULL DEFAULT 'default',
  event_type       TEXT NOT NULL,
  in_app_enabled   INTEGER NOT NULL DEFAULT 1,
  telegram_enabled INTEGER NOT NULL DEFAULT 0,
  severity_min     TEXT NOT NULL DEFAULT 'info',
  -- 'info' | 'success' | 'warning' | 'critical'
  UNIQUE(policy_id, event_type)
);

CREATE INDEX idx_nep_policy_event ON notification_event_preferences(policy_id, event_type);
```

### `notification_alerts`

Canonical event record. Created once per event, regardless of how many channels deliver it.

```sql
CREATE TABLE notification_alerts (
  id           TEXT PRIMARY KEY,
  -- 'alert_' + ulid()
  event_type   TEXT NOT NULL,
  severity     TEXT NOT NULL,
  -- 'info' | 'success' | 'warning' | 'critical'
  title        TEXT NOT NULL,
  body         TEXT,
  source_type  TEXT,
  -- 'scheduler' | 'launcher' | 'operator' | 'user'
  source_id    TEXT,
  metadata_json TEXT,
  read_at      INTEGER,
  -- NULL = unread
  occurred_at  INTEGER NOT NULL,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);

CREATE INDEX idx_na_read_at      ON notification_alerts(read_at);
CREATE INDEX idx_na_event_type   ON notification_alerts(event_type);
CREATE INDEX idx_na_occurred_at  ON notification_alerts(occurred_at DESC);
CREATE INDEX idx_na_source       ON notification_alerts(source_type, source_id);
```

### `notification_deliveries`

One row per channel per alert. Multiple rows exist for a single `alert_id` — one for `in_app`, one for `telegram` (if enabled).

```sql
CREATE TABLE notification_deliveries (
  id                  TEXT PRIMARY KEY,
  alert_id            TEXT NOT NULL REFERENCES notification_alerts(id),
  channel_type        TEXT NOT NULL,
  -- 'in_app' | 'telegram'
  channel_id          TEXT,
  status              TEXT NOT NULL DEFAULT 'pending',
  -- 'pending' | 'delivered' | 'failed' | 'skipped_unconfigured' | 'skipped_disabled'
  provider_message_id TEXT,
  -- Telegram message_id when delivered
  error_message       TEXT,
  attempted_at        INTEGER,
  delivered_at        INTEGER,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL
);

CREATE INDEX idx_nd_alert_id     ON notification_deliveries(alert_id);
CREATE INDEX idx_nd_channel_type ON notification_deliveries(channel_type);
CREATE INDEX idx_nd_status       ON notification_deliveries(status);
```

**Skipped status distinction:**
- `skipped_unconfigured` — channel has no valid credentials (e.g. Telegram token/chatId absent)
- `skipped_disabled` — channel is configured but disabled by policy or event preference

This distinction is visible in the delivery log so the user can act on it.

---

## 4. Default Event Preferences (Seeded on First Boot)

| event_type | in_app | telegram |
|---|---|---|
| `task_completed` | ✓ | ✓ |
| `task_failed` | ✓ | ✓ |
| `approval_needed` | ✓ | ✓ |
| `daemon_offline` | ✓ | ✓ |
| `daemon_degraded` | ✓ | off |
| `task_started` | ✓ | off |
| `digest_ready` | ✓ | off |

Global policy defaults: `in_app_enabled = 1`, `telegram_enabled = 0` — Telegram delivery is inactive until the user connects the channel.

---

## 5. Notification Service (`daemon/src/services/notificationService.ts`)

Single module. The only place that touches `notification_*` tables and sends to Telegram.

### Public interface

```typescript
// Core
emit(payload: NotificationEmitPayload): Promise<EmitResult>

// Policy / preferences (kept logically separate in service layer)
getPolicy(): Promise<NotificationPolicy>
updatePolicy(patch: Partial<NotificationPolicy>): Promise<void>
getEventPreferences(): Promise<NotificationEventPreference[]>
upsertEventPreference(pref: EventPreferencePatch): Promise<void>

// Channels
getChannels(): Promise<NotificationChannel[]>
updateChannel(type: ChannelType, patch: ChannelPatch): Promise<void>
testChannel(type: ChannelType): Promise<TestResult>

// Alerts
listAlerts(opts: AlertQuery): Promise<AlertPage>
getAlert(id: string): Promise<Alert | null>
getUnreadCount(): Promise<number>
markRead(alertId: string): Promise<void>
markAllRead(): Promise<void>

// Delivery log
listDeliveries(opts: DeliveryQuery): Promise<DeliveryPage>
```

### `emit()` flow

```
emit(payload)
  │
  ├─ Generate id = 'alert_' + ulid()
  ├─ Insert notification_alerts row (occurred_at defaults to Date.now())
  │
  ├─ Resolve channels to notify:
  │   1. Load global policy
  │   2. Load event_preference for payload.eventType (fallback to policy if absent)
  │   3. Result: Set<'in_app' | 'telegram'>
  │
  ├─ For channel = 'in_app':
  │   ├─ Load notification_channels row for 'chan_inapp'
  │   ├─ If disabled by policy → insert delivery { status: 'skipped_disabled' }
  │   └─ Otherwise → insert delivery { status: 'delivered', delivered_at: now }
  │       (no external call — the stored alert IS the in-app notification)
  │
  └─ For channel = 'telegram' (if telegram_enabled in resolved preferences):
      ├─ Load notification_channels row for 'chan_telegram'
      ├─ If disabled by policy → insert { status: 'skipped_disabled' }
      ├─ If config missing/invalid → insert { status: 'skipped_unconfigured' }
      ├─ Otherwise:
      │   ├─ Insert delivery { status: 'pending' }
      │   ├─ Format message: severity emoji + bold title + body + source context
      │   ├─ POST to api.telegram.org/bot{token}/sendMessage
      │   ├─ On success → update { status: 'delivered', provider_message_id, delivered_at }
      │   └─ On failure → update { status: 'failed', error_message }
      └─ Return EmitResult { alertId, deliveries: [...] }
```

### `emit()` deduplication

No automatic dedupe key in v1. Callers are responsible for guarding against double-emission (e.g. using a ref flag on state transitions). The delivery log makes duplicate alerts visible if they occur.

### Telegram message format

```
{severity_emoji} <b>{title}</b>

{body}

Source: {sourceType} / {sourceId}   ← omitted when absent
```

Severity emoji map: `info → ℹ️`, `success → ✅`, `warning → ⚠️`, `critical → 🔴`.

---

## 6. Daemon Routes (`daemon/src/routes/notifications.ts`)

All routes mount under `/notifications`. Accessed from browser via `/api/daemon-proxy/notifications/*`.

```
POST   /notifications/emit
GET    /notifications/alerts
GET    /notifications/alerts/unread-count
GET    /notifications/alerts/:id
POST   /notifications/alerts/read-all
PATCH  /notifications/alerts/:id/read

GET    /notifications/preferences
PUT    /notifications/preferences/policy
PUT    /notifications/preferences/events/:eventType

GET    /notifications/channels
PUT    /notifications/channels/:type
POST   /notifications/channels/:type/test

GET    /notifications/deliveries
```

Policy and event-preference updates are separate endpoints even though the `/alerts` page Preferences tab may submit them together — the service layer keeps them logically distinct.

### Query contracts

**AlertQuery** (`GET /alerts`):
```
limit        number    default 50, max 200
before       string    alert ID cursor for pagination
eventType    string    filter by event type
severity     string    'info' | 'success' | 'warning' | 'critical'
unreadOnly   boolean
sourceType   string    'scheduler' | 'launcher' | 'operator' | 'user'
sourceId     string    specific task/job ID
```

**DeliveryQuery** (`GET /deliveries`):
```
limit        number    default 50, max 200
before       string    delivery ID cursor
alertId      string    filter to one alert's deliveries
channelType  string    'in_app' | 'telegram'
status       string    'pending' | 'delivered' | 'failed' | 'skipped_unconfigured' | 'skipped_disabled'
```

---

## 7. Browser API Client (`src/notifications/notificationsApi.js`)

Thin wrapper over the daemon proxy. All notification calls flow through this module.

```javascript
// Alerts
getUnreadCount()
listAlerts(query)
getAlert(id)
markRead(id)
markAllRead()
emit(payload)

// Preferences
getPreferences()        // returns { policy, eventPreferences }
updatePolicy(patch)
upsertEventPreference(pref)

// Channels
getChannels()
updateChannel(type, patch)
testChannel(type)

// Delivery log
listDeliveries(query)
```

---

## 8. Browser Hook (`src/notifications/useNotifications.js`)

Single shared hook. `trayOpen` is local UI state owned by `NotificationBell` — the hook exposes only data and write actions.

```
State:
  unreadCount     number
  alerts          Alert[]         loaded for tray / page
  loading         boolean
  error           string | null

Actions:
  markRead(id)           optimistic update → reconcile on response
  markAllRead()          optimistic → reconcile
  refresh()              manual reload
  emit(payload)          browser-originated events

Polling:
  unread-count           5 s, always (when daemon online)
  tray alerts            5 s, only while tray is open
  /alerts page           on mount + after write actions + optional 30 s while visible
  suspended              automatically when daemonState !== 'online'
```

**Shared cache:** both the tray and the `/alerts` page read from the same hook instance. Write actions (`markRead`, `markAllRead`) apply an optimistic update to the shared state immediately, then reconcile on API response. This keeps both surfaces consistent without a second fetch.

**`resolveAlertDestination(alert)`** — centralized helper:
```javascript
// Returns a route string or null
// sourceType='scheduler', sourceId='task_abc' → '/operator/tasks/task_abc'  (when that route exists)
// sourceType='operator',  sourceId='job_xyz'  → '/operator/jobs/job_xyz'    (when that route exists)
// fallback (unrecognised sourceType or no sourceId) → `/alerts/${alert.id}`
```
Route patterns are forward-looking; the helper should gracefully fall back to `/alerts/:id` for any unrecognised source type until those destination routes exist.

---

## 9. Browser Components

### `NotificationBell` (mounts in `TopBar.jsx`)

Bell icon with unread badge. Clicking toggles `trayOpen` (local state). Badge hidden when `unreadCount === 0`; capped display at `99+`.

### `NotificationTray`

Floating panel anchored below the bell. Closes on outside click or Escape key.

```
┌────────────────────────────────┐
│ Alerts           Mark all read │
├────────────────────────────────┤
│ ✅ Task "Research" completed   │  ← severity chip + time-ago
│   2 minutes ago                │     click → resolveAlertDestination()
├────────────────────────────────┤
│ ⚠️  Daemon degraded             │  ← unread indicator dot
│   5 minutes ago                │
├────────────────────────────────┤
│       View all alerts →        │
└────────────────────────────────┘
```

Clicking any row: marks read (optimistic), navigates to destination.

### `/alerts` page (`src/views/Alerts.jsx`)

Four tabs:

| Tab | Content |
|---|---|
| **Alerts** | Alert list with filters (eventType, severity, unreadOnly, sourceType) + cursor pagination |
| **Delivery log** | Delivery rows: alert title, channel badge, status chip, time, error text |
| **Channels** | Telegram connection card + test button; in-app card (always connected) |
| **Preferences** | Global policy toggles + event matrix (in-app / Telegram per event type) |

---

## 10. Browser-Side Event Emitters

These call `notificationsApi.emit()` for events the daemon cannot self-detect. Each emitter guards against double-fire using a ref or state-transition check.

| Emitter location | Event type | Trigger condition |
|---|---|---|
| `LauncherService` subscriber | `daemon_offline` | State transitions **to** `'offline'`; not on every render. Emitted only once per offline transition; re-emitted if daemon recovers and goes offline again. Note: the alert is stored in-app only if the daemon is reachable when the event fires. |
| `LauncherService` subscriber | `daemon_degraded` | State transitions **to** `'degraded'` |
| `ApprovalDialog` | `approval_needed` | Dialog opens for an operator action; guarded so reopening the same dialog does not re-emit |
| Operator task submit | `task_started` | User submits a task manually; fires once per submission |

The daemon emits `task_completed`, `task_failed`, and `daemon_degraded` internally via scheduler hooks and the health monitor, so the browser does not duplicate those.

---

## 11. Error Handling

| Scenario | Behaviour |
|---|---|
| Telegram delivery fails | `notification_deliveries` row set to `status = 'failed'` with `error_message`. Alert is still stored and visible in-app. No automatic retry in v1. Delivery log shows failure; user can re-test via Channels tab. |
| Daemon offline when browser calls `emit()` | API call fails silently. No alert is created. The `daemon_offline` event itself is the signal — no secondary alert needed. |
| Telegram not configured | `in_app` delivery row created normally. Telegram row set to `skipped_unconfigured`. |
| Telegram disabled by policy | `in_app` delivery row created normally. Telegram row set to `skipped_disabled`. |
| `in_app` channel disabled | `in_app` delivery row set to `skipped_disabled`. Alert is still stored (it is the canonical record) but unread count excludes it. |
| Partial failure (in-app OK, Telegram fails) | Both delivery rows exist with their respective statuses. User sees alert in-app; delivery log shows Telegram failure. |

---

## 12. Navigation

**Left rail:** Add `/alerts` between `/signals` and `/memory`. It is an operational awareness surface, not a research surface.

**Route in `App.jsx`:**
```jsx
const Alerts = lazy(() => import('./views/Alerts.jsx'))
<Route path="/alerts" element={<Alerts />} />
```

**`NotificationBell`** mounts in `TopBar.jsx` alongside existing controls.

---

## 13. Emit Payload Contract

```typescript
interface NotificationEmitPayload {
  eventType:   string
  severity:    'info' | 'success' | 'warning' | 'critical'
  title:       string
  body?:       string
  sourceType?: 'scheduler' | 'launcher' | 'operator' | 'user'
  sourceId?:   string       // task ID, job ID, etc.
  occurredAt?: number       // unix ms; defaults to Date.now()
  metadata?:   Record<string, unknown>
}
```

---

## 14. Alert Lifecycle (v1)

v1 supports **read / unread** state only.

- `read_at = NULL` → unread
- `read_at = <timestamp>` → read
- No dismiss, archive, or delete in v1

Alert archival, bulk dismiss, and retention policy (e.g. auto-delete after 90 days) are **Phase 2** items.

---

## 15. Phase 2 Items (Explicitly Out of v1 Scope)

| Feature | Reason deferred |
|---|---|
| Quiet hours | Timezone-aware scheduling, suppression queues, and deferred delivery behaviour |
| Email delivery | OAuth/SMTP credential UX, deliverability complexity |
| SSE push | Replace polling with event-stream subscription |
| Retry on Telegram failure | Needs retry queue and backoff logic in daemon |
| Per-agent notification policies | Multiple policy rows; routing by source agent |
| Digest scheduling | Scheduled summary delivery; depends on quiet hours |
| Notification encryption at rest | Encrypt `config_json` Telegram token at rest |
| Webhook channel | Outbound HTTP to external systems |
| Slack / Discord channels | Optional team-style integrations |
| Alert archival / dismiss / delete | v1 supports read/unread only |
