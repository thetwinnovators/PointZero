# Alerts & Messaging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a daemon-backed notification system with in-app bell tray, `/alerts` page, and Telegram delivery that fires even when the browser is closed.

**Architecture:** The daemon owns delivery (Telegram via direct HTTPS) and persistence (SQLite in the main `opts.dbPath` DB). The browser polls two lightweight endpoints for the bell badge and tray, and emits browser-detected events (daemon offline/degraded, approval needed) via POST. Scheduler task hooks fire daemon-internally via EventLog subscription.

**Tech Stack:** Fastify + better-sqlite3 (daemon), React + Vitest + Vitest Testing Library (browser), lucide-react icons, existing `telegramService` pattern replaced by daemon-direct HTTPS.

**Spec:** `docs/superpowers/specs/2026-05-17-alerts-messaging-design.md`

---

## File Map

### New daemon files
| File | Responsibility |
|---|---|
| `daemon/src/notifications/types.ts` | TypeScript interfaces for all notification domain objects |
| `daemon/src/notifications/db.ts` | SQLite schema DDL + `initNotificationDb(db)` |
| `daemon/src/notifications/notificationService.ts` | `NotificationService` class — emit, policy, channels, alert CRUD |
| `daemon/src/notifications/routes.ts` | Fastify route registration — `registerNotificationRoutes(app, svc, requireAuth)` |

### Modified daemon files
| File | Change |
|---|---|
| `daemon/src/server.ts` | Instantiate `NotificationService`, call `registerNotificationRoutes`, wire EventLog hooks |

### New browser files
| File | Responsibility |
|---|---|
| `src/notifications/notificationsApi.js` | Thin fetch wrapper for all `/api/daemon-proxy/notifications/*` calls |
| `src/notifications/resolveAlertDestination.js` | Pure helper — maps `(sourceType, sourceId)` to a browser route |
| `src/notifications/useNotifications.js` | React hook — polling, shared cache, optimistic write actions |
| `src/notifications/NotificationBell.jsx` | Bell icon + unread badge (mounts in TopBar) |
| `src/notifications/NotificationTray.jsx` | Floating alert panel anchored to bell |
| `src/views/Alerts.jsx` | `/alerts` page — Alerts / Delivery log / Channels / Preferences tabs |
| `src/notifications/__tests__/notificationsApi.test.js` | API client unit tests |
| `src/notifications/__tests__/resolveAlertDestination.test.js` | Navigation helper tests |
| `src/notifications/__tests__/useNotifications.test.js` | Hook tests |
| `src/notifications/__tests__/NotificationBell.test.jsx` | Bell render tests |

### Modified browser files
| File | Change |
|---|---|
| `src/App.jsx` | Add lazy `/alerts` route |
| `src/components/layout/TopBar.jsx` | Mount `NotificationBell` between Briefs and Settings buttons |
| `src/components/layout/LeftRail.jsx` | Add `/alerts` nav item in operational group |

---

## Task 1: Notification TypeScript types

**Files:**
- Create: `daemon/src/notifications/types.ts`

- [ ] **Step 1: Create the types file**

```typescript
// daemon/src/notifications/types.ts

export type Severity = 'info' | 'success' | 'warning' | 'critical'
export type ChannelType = 'in_app' | 'telegram'
export type ConnectionState = 'connected' | 'unconfigured' | 'error'
export type DeliveryStatus =
  | 'pending'
  | 'delivered'
  | 'failed'
  | 'skipped_unconfigured'
  | 'skipped_disabled'

export interface TelegramChannelConfig {
  token: string
  chatId: string
}

export interface NotificationChannel {
  id: string
  channelType: ChannelType
  enabled: boolean
  connectionState: ConnectionState
  config: TelegramChannelConfig | null  // null for in_app
  lastTestAt: number | null
  lastTestStatus: 'ok' | 'failed' | null
  lastTestError: string | null
  createdAt: number
  updatedAt: number
}

export interface NotificationPolicy {
  id: string
  inAppEnabled: boolean
  telegramEnabled: boolean
  createdAt: number
  updatedAt: number
}

export interface NotificationEventPreference {
  id: number
  policyId: string
  eventType: string
  inAppEnabled: boolean
  telegramEnabled: boolean
  severityMin: Severity
}

export interface NotificationAlert {
  id: string
  eventType: string
  severity: Severity
  title: string
  body: string | null
  sourceType: 'scheduler' | 'launcher' | 'operator' | 'user' | null
  sourceId: string | null
  metadata: Record<string, unknown> | null
  readAt: number | null
  occurredAt: number
  createdAt: number
  updatedAt: number
}

export interface NotificationDelivery {
  id: string
  alertId: string
  channelType: ChannelType
  channelId: string | null
  status: DeliveryStatus
  providerMessageId: string | null
  errorMessage: string | null
  attemptedAt: number | null
  deliveredAt: number | null
  createdAt: number
  updatedAt: number
}

// ── Emit payload ──────────────────────────────────────────────────────────────

export interface NotificationEmitPayload {
  eventType: string
  severity: Severity
  title: string
  body?: string
  sourceType?: 'scheduler' | 'launcher' | 'operator' | 'user'
  sourceId?: string
  occurredAt?: number   // unix ms; defaults to Date.now()
  metadata?: Record<string, unknown>
}

export interface EmitResult {
  alertId: string
  deliveries: Array<{ channelType: ChannelType; status: DeliveryStatus }>
}

// ── Query / page types ────────────────────────────────────────────────────────

export interface AlertQuery {
  limit?: number          // default 50, max 200
  before?: string         // alert ID cursor
  eventType?: string
  severity?: Severity
  unreadOnly?: boolean
  sourceType?: string
  sourceId?: string
}

export interface AlertPage {
  alerts: NotificationAlert[]
  totalUnread: number
  hasMore: boolean
  nextCursor: string | null
}

export interface DeliveryQuery {
  limit?: number
  before?: string         // delivery ID cursor
  alertId?: string
  channelType?: ChannelType
  status?: DeliveryStatus
}

export interface DeliveryPage {
  deliveries: NotificationDelivery[]
  hasMore: boolean
  nextCursor: string | null
}

export interface TestResult {
  ok: boolean
  error?: string
  providerMessageId?: string
}

export interface ChannelPatch {
  enabled?: boolean
  config?: TelegramChannelConfig
}

export interface EventPreferencePatch {
  policyId?: string
  eventType: string
  inAppEnabled?: boolean
  telegramEnabled?: boolean
  severityMin?: Severity
}
```

- [ ] **Step 2: Commit**

```bash
git add daemon/src/notifications/types.ts
git commit -m "feat(notifications): add TypeScript types for notification domain"
```

---

## Task 2: Daemon SQLite schema

**Files:**
- Create: `daemon/src/notifications/db.ts`

- [ ] **Step 1: Create the schema + initializer**

```typescript
// daemon/src/notifications/db.ts
import type Database from 'better-sqlite3'

const TABLES = [
  `CREATE TABLE IF NOT EXISTS notification_channels (
    id               TEXT PRIMARY KEY,
    channel_type     TEXT NOT NULL,
    enabled          INTEGER NOT NULL DEFAULT 1,
    connection_state TEXT NOT NULL DEFAULT 'unconfigured',
    config_json      TEXT,
    last_test_at     INTEGER,
    last_test_status TEXT,
    last_test_error  TEXT,
    created_at       INTEGER NOT NULL,
    updated_at       INTEGER NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS notification_policies (
    id               TEXT PRIMARY KEY,
    in_app_enabled   INTEGER NOT NULL DEFAULT 1,
    telegram_enabled INTEGER NOT NULL DEFAULT 0,
    created_at       INTEGER NOT NULL,
    updated_at       INTEGER NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS notification_event_preferences (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    policy_id        TEXT NOT NULL DEFAULT 'default',
    event_type       TEXT NOT NULL,
    in_app_enabled   INTEGER NOT NULL DEFAULT 1,
    telegram_enabled INTEGER NOT NULL DEFAULT 0,
    severity_min     TEXT NOT NULL DEFAULT 'info',
    UNIQUE(policy_id, event_type)
  )`,

  `CREATE TABLE IF NOT EXISTS notification_alerts (
    id            TEXT PRIMARY KEY,
    event_type    TEXT NOT NULL,
    severity      TEXT NOT NULL,
    title         TEXT NOT NULL,
    body          TEXT,
    source_type   TEXT,
    source_id     TEXT,
    metadata_json TEXT,
    read_at       INTEGER,
    occurred_at   INTEGER NOT NULL,
    created_at    INTEGER NOT NULL,
    updated_at    INTEGER NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS notification_deliveries (
    id                   TEXT PRIMARY KEY,
    alert_id             TEXT NOT NULL REFERENCES notification_alerts(id),
    channel_type         TEXT NOT NULL,
    channel_id           TEXT,
    status               TEXT NOT NULL DEFAULT 'pending',
    provider_message_id  TEXT,
    error_message        TEXT,
    attempted_at         INTEGER,
    delivered_at         INTEGER,
    created_at           INTEGER NOT NULL,
    updated_at           INTEGER NOT NULL
  )`,
]

const INDEXES = [
  `CREATE INDEX IF NOT EXISTS idx_nep_policy_event ON notification_event_preferences(policy_id, event_type)`,
  `CREATE INDEX IF NOT EXISTS idx_na_read_at      ON notification_alerts(read_at)`,
  `CREATE INDEX IF NOT EXISTS idx_na_event_type   ON notification_alerts(event_type)`,
  `CREATE INDEX IF NOT EXISTS idx_na_occurred_at  ON notification_alerts(occurred_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_na_source       ON notification_alerts(source_type, source_id)`,
  `CREATE INDEX IF NOT EXISTS idx_nd_alert_id     ON notification_deliveries(alert_id)`,
  `CREATE INDEX IF NOT EXISTS idx_nd_channel_type ON notification_deliveries(channel_type)`,
  `CREATE INDEX IF NOT EXISTS idx_nd_status       ON notification_deliveries(status)`,
]

// Default event preferences seeded on first boot
const DEFAULT_PREFS: Array<{ eventType: string; inApp: number; telegram: number }> = [
  { eventType: 'task_completed',   inApp: 1, telegram: 1 },
  { eventType: 'task_failed',      inApp: 1, telegram: 1 },
  { eventType: 'approval_needed',  inApp: 1, telegram: 1 },
  { eventType: 'daemon_offline',   inApp: 1, telegram: 1 },
  { eventType: 'daemon_degraded',  inApp: 1, telegram: 0 },
  { eventType: 'task_started',     inApp: 1, telegram: 0 },
  { eventType: 'digest_ready',     inApp: 1, telegram: 0 },
]

export function initNotificationDb(db: Database.Database): void {
  for (const sql of TABLES)  db.prepare(sql).run()
  for (const sql of INDEXES) db.prepare(sql).run()

  const now = Date.now()

  // Seed default policy (INSERT OR IGNORE so it's idempotent)
  db.prepare(`
    INSERT OR IGNORE INTO notification_policies (id, in_app_enabled, telegram_enabled, created_at, updated_at)
    VALUES ('default', 1, 0, ?, ?)
  `).run(now, now)

  // Seed channel rows
  db.prepare(`
    INSERT OR IGNORE INTO notification_channels (id, channel_type, enabled, connection_state, created_at, updated_at)
    VALUES ('chan_inapp', 'in_app', 1, 'connected', ?, ?)
  `).run(now, now)

  db.prepare(`
    INSERT OR IGNORE INTO notification_channels (id, channel_type, enabled, connection_state, created_at, updated_at)
    VALUES ('chan_telegram', 'telegram', 0, 'unconfigured', ?, ?)
  `).run(now, now)

  // Seed event preferences
  const upsertPref = db.prepare(`
    INSERT OR IGNORE INTO notification_event_preferences
      (policy_id, event_type, in_app_enabled, telegram_enabled, severity_min)
    VALUES ('default', ?, ?, ?, 'info')
  `)
  for (const p of DEFAULT_PREFS) {
    upsertPref.run(p.eventType, p.inApp, p.telegram)
  }
}
```

- [ ] **Step 2: Commit**

```bash
git add daemon/src/notifications/db.ts
git commit -m "feat(notifications): SQLite schema and seed initializer"
```

---

## Task 3: Notification service — core (emit, policy, alerts, channels)

**Files:**
- Create: `daemon/src/notifications/notificationService.ts`

The service is synchronous (better-sqlite3 is sync). All public methods that don't return data return `void`.

- [ ] **Step 1: Write the service**

```typescript
// daemon/src/notifications/notificationService.ts
import Database from 'better-sqlite3'
import { https as httpsRequest } from 'node:https'
import { initNotificationDb } from './db.js'
import type {
  NotificationAlert, NotificationChannel, NotificationDelivery,
  NotificationEmitPayload, NotificationEventPreference, NotificationPolicy,
  EmitResult, AlertQuery, AlertPage, DeliveryQuery, DeliveryPage,
  TestResult, ChannelPatch, EventPreferencePatch, TelegramChannelConfig,
  DeliveryStatus,
} from './types.js'

function genId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
}

const SEVERITY_EMOJI: Record<string, string> = {
  info: 'ℹ️', success: '✅', warning: '⚠️', critical: '🔴',
}

// ── Row mappers ───────────────────────────────────────────────────────────────

function rowToAlert(row: any): NotificationAlert {
  return {
    id: row.id, eventType: row.event_type, severity: row.severity,
    title: row.title, body: row.body ?? null,
    sourceType: row.source_type ?? null, sourceId: row.source_id ?? null,
    metadata: row.metadata_json ? JSON.parse(row.metadata_json) : null,
    readAt: row.read_at ?? null, occurredAt: row.occurred_at,
    createdAt: row.created_at, updatedAt: row.updated_at,
  }
}

function rowToDelivery(row: any): NotificationDelivery {
  return {
    id: row.id, alertId: row.alert_id, channelType: row.channel_type,
    channelId: row.channel_id ?? null, status: row.status,
    providerMessageId: row.provider_message_id ?? null,
    errorMessage: row.error_message ?? null,
    attemptedAt: row.attempted_at ?? null, deliveredAt: row.delivered_at ?? null,
    createdAt: row.created_at, updatedAt: row.updated_at,
  }
}

function rowToChannel(row: any): NotificationChannel {
  let config = null
  if (row.config_json) {
    try { config = JSON.parse(row.config_json) } catch {}
  }
  return {
    id: row.id, channelType: row.channel_type,
    enabled: Boolean(row.enabled), connectionState: row.connection_state,
    config, lastTestAt: row.last_test_at ?? null,
    lastTestStatus: row.last_test_status ?? null,
    lastTestError: row.last_test_error ?? null,
    createdAt: row.created_at, updatedAt: row.updated_at,
  }
}

// ── Telegram HTTP helper (Promise-based wrapper over node:https) ──────────────

function sendTelegramMessage(token: string, chatId: string, text: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' })
    const req = (require('node:https') as typeof import('node:https')).request(
      {
        hostname: 'api.telegram.org',
        port: 443,
        path: `/bot${token}/sendMessage`,
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
      },
      (res) => {
        let data = ''
        res.on('data', (chunk) => { data += chunk })
        res.on('end', () => {
          try {
            const json = JSON.parse(data)
            if (json.ok) resolve(String(json.result?.message_id ?? ''))
            else reject(new Error(json.description ?? 'Telegram error'))
          } catch (e) {
            reject(e)
          }
        })
      },
    )
    req.on('error', reject)
    req.write(body)
    req.end()
  })
}

// ── NotificationService ───────────────────────────────────────────────────────

export class NotificationService {
  private db: Database.Database

  constructor(dbPath: string) {
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    initNotificationDb(this.db)
  }

  // ── Policy ──────────────────────────────────────────────────────────────────

  getPolicy(): NotificationPolicy {
    const row = this.db.prepare(`SELECT * FROM notification_policies WHERE id = 'default'`).get() as any
    return {
      id: row.id, inAppEnabled: Boolean(row.in_app_enabled),
      telegramEnabled: Boolean(row.telegram_enabled),
      createdAt: row.created_at, updatedAt: row.updated_at,
    }
  }

  updatePolicy(patch: { inAppEnabled?: boolean; telegramEnabled?: boolean }): void {
    const now = Date.now()
    if (patch.inAppEnabled !== undefined) {
      this.db.prepare(`UPDATE notification_policies SET in_app_enabled = ?, updated_at = ? WHERE id = 'default'`)
        .run(patch.inAppEnabled ? 1 : 0, now)
    }
    if (patch.telegramEnabled !== undefined) {
      this.db.prepare(`UPDATE notification_policies SET telegram_enabled = ?, updated_at = ? WHERE id = 'default'`)
        .run(patch.telegramEnabled ? 1 : 0, now)
    }
  }

  // ── Event preferences ────────────────────────────────────────────────────────

  getEventPreferences(): NotificationEventPreference[] {
    const rows = this.db.prepare(`SELECT * FROM notification_event_preferences WHERE policy_id = 'default'`).all() as any[]
    return rows.map((r) => ({
      id: r.id, policyId: r.policy_id, eventType: r.event_type,
      inAppEnabled: Boolean(r.in_app_enabled),
      telegramEnabled: Boolean(r.telegram_enabled),
      severityMin: r.severity_min,
    }))
  }

  upsertEventPreference(pref: EventPreferencePatch): void {
    const now = Date.now()
    const existing = this.db.prepare(
      `SELECT * FROM notification_event_preferences WHERE policy_id = 'default' AND event_type = ?`
    ).get(pref.eventType) as any
    if (existing) {
      const fields: string[] = []
      const vals: any[] = []
      if (pref.inAppEnabled !== undefined)   { fields.push('in_app_enabled = ?');   vals.push(pref.inAppEnabled ? 1 : 0) }
      if (pref.telegramEnabled !== undefined){ fields.push('telegram_enabled = ?'); vals.push(pref.telegramEnabled ? 1 : 0) }
      if (pref.severityMin !== undefined)    { fields.push('severity_min = ?');     vals.push(pref.severityMin) }
      if (!fields.length) return
      this.db.prepare(`UPDATE notification_event_preferences SET ${fields.join(', ')} WHERE policy_id = 'default' AND event_type = ?`)
        .run(...vals, pref.eventType)
    } else {
      this.db.prepare(`
        INSERT INTO notification_event_preferences (policy_id, event_type, in_app_enabled, telegram_enabled, severity_min)
        VALUES ('default', ?, ?, ?, ?)
      `).run(pref.eventType, pref.inAppEnabled ? 1 : 0, pref.telegramEnabled ? 1 : 0, pref.severityMin ?? 'info')
    }
  }

  // ── Channels ─────────────────────────────────────────────────────────────────

  getChannels(): NotificationChannel[] {
    const rows = this.db.prepare(`SELECT * FROM notification_channels ORDER BY created_at`).all() as any[]
    return rows.map(rowToChannel)
  }

  updateChannel(type: string, patch: ChannelPatch): void {
    const now = Date.now()
    const id = type === 'telegram' ? 'chan_telegram' : 'chan_inapp'
    if (patch.enabled !== undefined) {
      this.db.prepare(`UPDATE notification_channels SET enabled = ?, updated_at = ? WHERE id = ?`)
        .run(patch.enabled ? 1 : 0, now, id)
    }
    if (patch.config && type === 'telegram') {
      const { token, chatId } = patch.config as TelegramChannelConfig
      if (!token?.trim() || !chatId?.trim()) throw new Error('token and chatId are required')
      const configJson = JSON.stringify({ token: token.trim(), chatId: chatId.trim() })
      this.db.prepare(
        `UPDATE notification_channels SET config_json = ?, connection_state = 'connected', updated_at = ? WHERE id = ?`
      ).run(configJson, now, id)
    }
  }

  async testChannel(type: string): Promise<TestResult> {
    const id = type === 'telegram' ? 'chan_telegram' : 'chan_inapp'
    const now = Date.now()
    if (type === 'in_app') {
      this.db.prepare(`UPDATE notification_channels SET last_test_at = ?, last_test_status = 'ok', last_test_error = NULL, updated_at = ? WHERE id = ?`)
        .run(now, now, id)
      return { ok: true }
    }
    const row = this.db.prepare(`SELECT config_json FROM notification_channels WHERE id = 'chan_telegram'`).get() as any
    if (!row?.config_json) {
      this.db.prepare(`UPDATE notification_channels SET last_test_at = ?, last_test_status = 'failed', last_test_error = ?, updated_at = ? WHERE id = 'chan_telegram'`)
        .run(now, 'not configured', now)
      return { ok: false, error: 'not configured' }
    }
    const { token, chatId } = JSON.parse(row.config_json) as TelegramChannelConfig
    try {
      const msgId = await sendTelegramMessage(token, chatId, '✅ <b>FlowAgent test notification</b>\n\nAlerts & Messaging is connected.')
      this.db.prepare(`UPDATE notification_channels SET last_test_at = ?, last_test_status = 'ok', last_test_error = NULL, updated_at = ? WHERE id = 'chan_telegram'`)
        .run(now, now)
      return { ok: true, providerMessageId: msgId }
    } catch (err: any) {
      const msg = err?.message ?? 'unknown error'
      this.db.prepare(`UPDATE notification_channels SET last_test_at = ?, last_test_status = 'failed', last_test_error = ?, updated_at = ? WHERE id = 'chan_telegram'`)
        .run(now, msg, now)
      return { ok: false, error: msg }
    }
  }

  // ── Alerts ───────────────────────────────────────────────────────────────────

  listAlerts(opts: AlertQuery = {}): AlertPage {
    const limit = Math.min(opts.limit ?? 50, 200)
    const conditions: string[] = []
    const params: any[] = []

    if (opts.before) {
      const cur = this.db.prepare(`SELECT occurred_at FROM notification_alerts WHERE id = ?`).get(opts.before) as any
      if (cur) { conditions.push('occurred_at < ?'); params.push(cur.occurred_at) }
    }
    if (opts.eventType)  { conditions.push('event_type = ?');   params.push(opts.eventType) }
    if (opts.severity)   { conditions.push('severity = ?');     params.push(opts.severity) }
    if (opts.unreadOnly) { conditions.push('read_at IS NULL') }
    if (opts.sourceType) { conditions.push('source_type = ?');  params.push(opts.sourceType) }
    if (opts.sourceId)   { conditions.push('source_id = ?');    params.push(opts.sourceId) }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
    const rows = this.db.prepare(
      `SELECT * FROM notification_alerts ${where} ORDER BY occurred_at DESC LIMIT ?`
    ).all(...params, limit + 1) as any[]

    const hasMore = rows.length > limit
    const alerts = rows.slice(0, limit).map(rowToAlert)
    const totalUnread = (this.db.prepare(`SELECT COUNT(*) as c FROM notification_alerts WHERE read_at IS NULL`).get() as any).c

    return {
      alerts,
      totalUnread,
      hasMore,
      nextCursor: hasMore ? alerts[alerts.length - 1]?.id ?? null : null,
    }
  }

  getAlert(id: string): NotificationAlert | null {
    const row = this.db.prepare(`SELECT * FROM notification_alerts WHERE id = ?`).get(id)
    return row ? rowToAlert(row) : null
  }

  getUnreadCount(): number {
    return (this.db.prepare(`SELECT COUNT(*) as c FROM notification_alerts WHERE read_at IS NULL`).get() as any).c
  }

  markRead(alertId: string): void {
    const now = Date.now()
    this.db.prepare(`UPDATE notification_alerts SET read_at = ?, updated_at = ? WHERE id = ? AND read_at IS NULL`)
      .run(now, now, alertId)
  }

  markAllRead(): void {
    const now = Date.now()
    this.db.prepare(`UPDATE notification_alerts SET read_at = ?, updated_at = ? WHERE read_at IS NULL`)
      .run(now, now)
  }

  // ── Deliveries ───────────────────────────────────────────────────────────────

  listDeliveries(opts: DeliveryQuery = {}): DeliveryPage {
    const limit = Math.min(opts.limit ?? 50, 200)
    const conditions: string[] = []
    const params: any[] = []

    if (opts.before) {
      const cur = this.db.prepare(`SELECT created_at FROM notification_deliveries WHERE id = ?`).get(opts.before) as any
      if (cur) { conditions.push('created_at < ?'); params.push(cur.created_at) }
    }
    if (opts.alertId)     { conditions.push('alert_id = ?');     params.push(opts.alertId) }
    if (opts.channelType) { conditions.push('channel_type = ?'); params.push(opts.channelType) }
    if (opts.status)      { conditions.push('status = ?');       params.push(opts.status) }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
    const rows = this.db.prepare(
      `SELECT * FROM notification_deliveries ${where} ORDER BY created_at DESC LIMIT ?`
    ).all(...params, limit + 1) as any[]

    const hasMore = rows.length > limit
    return {
      deliveries: rows.slice(0, limit).map(rowToDelivery),
      hasMore,
      nextCursor: hasMore ? rows[limit - 1]?.id ?? null : null,
    }
  }

  // ── Core emit ────────────────────────────────────────────────────────────────

  async emit(payload: NotificationEmitPayload): Promise<EmitResult> {
    const now = Date.now()
    const alertId = genId('alert')
    const occurredAt = payload.occurredAt ?? now

    // Insert alert
    this.db.prepare(`
      INSERT INTO notification_alerts
        (id, event_type, severity, title, body, source_type, source_id, metadata_json, occurred_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      alertId, payload.eventType, payload.severity, payload.title,
      payload.body ?? null, payload.sourceType ?? null, payload.sourceId ?? null,
      payload.metadata ? JSON.stringify(payload.metadata) : null,
      occurredAt, now, now,
    )

    // Resolve channels
    const policy = this.getPolicy()
    const prefRow = this.db.prepare(
      `SELECT * FROM notification_event_preferences WHERE policy_id = 'default' AND event_type = ?`
    ).get(payload.eventType) as any

    const inAppEnabled   = prefRow ? Boolean(prefRow.in_app_enabled)   : policy.inAppEnabled
    const telegramEnabled = prefRow ? Boolean(prefRow.telegram_enabled) : policy.telegramEnabled

    const results: EmitResult['deliveries'] = []

    // ── in_app delivery ──────────────────────────────────────────────────────
    {
      const delivId = genId('deliv')
      let status: DeliveryStatus = 'delivered'
      if (!inAppEnabled) status = 'skipped_disabled'

      this.db.prepare(`
        INSERT INTO notification_deliveries
          (id, alert_id, channel_type, channel_id, status, delivered_at, attempted_at, created_at, updated_at)
        VALUES (?, ?, 'in_app', 'chan_inapp', ?, ?, ?, ?, ?)
      `).run(delivId, alertId, status, status === 'delivered' ? now : null, now, now, now)
      results.push({ channelType: 'in_app', status })
    }

    // ── telegram delivery ────────────────────────────────────────────────────
    if (telegramEnabled) {
      const delivId = genId('deliv')
      const chanRow = this.db.prepare(`SELECT * FROM notification_channels WHERE id = 'chan_telegram'`).get() as any

      if (!chanRow?.enabled) {
        this.db.prepare(`
          INSERT INTO notification_deliveries
            (id, alert_id, channel_type, channel_id, status, attempted_at, created_at, updated_at)
          VALUES (?, ?, 'telegram', 'chan_telegram', 'skipped_disabled', ?, ?, ?)
        `).run(delivId, alertId, now, now, now)
        results.push({ channelType: 'telegram', status: 'skipped_disabled' })
      } else if (!chanRow.config_json) {
        this.db.prepare(`
          INSERT INTO notification_deliveries
            (id, alert_id, channel_type, channel_id, status, attempted_at, created_at, updated_at)
          VALUES (?, ?, 'telegram', 'chan_telegram', 'skipped_unconfigured', ?, ?, ?)
        `).run(delivId, alertId, now, now, now)
        results.push({ channelType: 'telegram', status: 'skipped_unconfigured' })
      } else {
        // Insert pending row first
        this.db.prepare(`
          INSERT INTO notification_deliveries
            (id, alert_id, channel_type, channel_id, status, attempted_at, created_at, updated_at)
          VALUES (?, ?, 'telegram', 'chan_telegram', 'pending', ?, ?, ?)
        `).run(delivId, alertId, now, now, now)

        const { token, chatId } = JSON.parse(chanRow.config_json) as import('./types.js').TelegramChannelConfig
        const emoji = SEVERITY_EMOJI[payload.severity] ?? 'ℹ️'
        const text = [
          `${emoji} <b>${payload.title}</b>`,
          payload.body ? `\n${payload.body}` : '',
          payload.sourceType && payload.sourceId ? `\nSource: ${payload.sourceType} / ${payload.sourceId}` : '',
        ].filter(Boolean).join('')

        try {
          const msgId = await sendTelegramMessage(token, chatId, text)
          const done = Date.now()
          this.db.prepare(`
            UPDATE notification_deliveries
            SET status = 'delivered', provider_message_id = ?, delivered_at = ?, updated_at = ?
            WHERE id = ?
          `).run(msgId, done, done, delivId)
          results.push({ channelType: 'telegram', status: 'delivered' })
        } catch (err: any) {
          const done = Date.now()
          this.db.prepare(`
            UPDATE notification_deliveries
            SET status = 'failed', error_message = ?, updated_at = ?
            WHERE id = ?
          `).run(err?.message ?? 'unknown', done, delivId)
          results.push({ channelType: 'telegram', status: 'failed' })
        }
      }
    }

    return { alertId, deliveries: results }
  }
}
```

- [ ] **Step 2: Commit**

```bash
git add daemon/src/notifications/notificationService.ts
git commit -m "feat(notifications): NotificationService — emit, policy, channels, alerts, deliveries"
```

---

## Task 4: Fastify notification routes

**Files:**
- Create: `daemon/src/notifications/routes.ts`

- [ ] **Step 1: Write routes**

```typescript
// daemon/src/notifications/routes.ts
import type { FastifyInstance } from 'fastify'
import type { NotificationService } from './notificationService.js'

export function registerNotificationRoutes(
  app: FastifyInstance,
  svc: NotificationService,
  requireAuth: (req: any, reply: any) => boolean,
): void {

  // ── Emit ────────────────────────────────────────────────────────────────────
  app.post('/notifications/emit', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const p = req.body as any
    if (!p?.eventType || !p?.severity || !p?.title) {
      return reply.code(400).send({ error: 'eventType, severity, and title are required' })
    }
    const result = await svc.emit({
      eventType: p.eventType, severity: p.severity, title: p.title,
      body: p.body, sourceType: p.sourceType, sourceId: p.sourceId,
      occurredAt: p.occurredAt, metadata: p.metadata,
    })
    return result
  })

  // ── Alerts ──────────────────────────────────────────────────────────────────
  app.get('/notifications/alerts', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    return svc.listAlerts({
      limit:      q.limit     ? Number(q.limit)      : undefined,
      before:     q.before    ?? undefined,
      eventType:  q.eventType ?? undefined,
      severity:   q.severity  ?? undefined,
      unreadOnly: q.unreadOnly === 'true',
      sourceType: q.sourceType ?? undefined,
      sourceId:   q.sourceId  ?? undefined,
    })
  })

  app.get('/notifications/alerts/unread-count', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { count: svc.getUnreadCount() }
  })

  app.get('/notifications/alerts/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const alert = svc.getAlert((req.params as any).id)
    if (!alert) return reply.code(404).send({ error: 'not found' })
    return alert
  })

  app.post('/notifications/alerts/read-all', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    svc.markAllRead()
    return { ok: true }
  })

  app.patch('/notifications/alerts/:id/read', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    svc.markRead((req.params as any).id)
    return { ok: true }
  })

  // ── Preferences ─────────────────────────────────────────────────────────────
  app.get('/notifications/preferences', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { policy: svc.getPolicy(), eventPreferences: svc.getEventPreferences() }
  })

  app.put('/notifications/preferences/policy', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = req.body as any
    svc.updatePolicy({ inAppEnabled: b.inAppEnabled, telegramEnabled: b.telegramEnabled })
    return { ok: true }
  })

  app.put('/notifications/preferences/events/:eventType', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = req.body as any
    const { eventType } = req.params as any
    svc.upsertEventPreference({ eventType, inAppEnabled: b.inAppEnabled, telegramEnabled: b.telegramEnabled, severityMin: b.severityMin })
    return { ok: true }
  })

  // ── Channels ─────────────────────────────────────────────────────────────────
  app.get('/notifications/channels', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { channels: svc.getChannels() }
  })

  app.put('/notifications/channels/:type', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { type } = req.params as any
    try {
      svc.updateChannel(type, req.body as any)
      return { ok: true }
    } catch (err: any) {
      return reply.code(400).send({ error: err.message })
    }
  })

  app.post('/notifications/channels/:type/test', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return svc.testChannel((req.params as any).type)
  })

  // ── Delivery log ─────────────────────────────────────────────────────────────
  app.get('/notifications/deliveries', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    return svc.listDeliveries({
      limit:       q.limit       ? Number(q.limit) : undefined,
      before:      q.before      ?? undefined,
      alertId:     q.alertId     ?? undefined,
      channelType: q.channelType ?? undefined,
      status:      q.status      ?? undefined,
    })
  })
}
```

- [ ] **Step 2: Commit**

```bash
git add daemon/src/notifications/routes.ts
git commit -m "feat(notifications): Fastify route registration for all notification endpoints"
```

---

## Task 5: Wire NotificationService into server.ts and add job hooks

**Files:**
- Modify: `daemon/src/server.ts`

- [ ] **Step 1: Open server.ts and locate the imports block (lines 1–16)**

Add two import lines after the existing imports:

```typescript
import { NotificationService } from './notifications/notificationService.js'
import { registerNotificationRoutes } from './notifications/routes.js'
```

- [ ] **Step 2: Locate the FlowTradeModule initialization (around line 61)**

After `flowTrade.registerRoutes(app, requireAuth)` (line 74), add:

```typescript
  // ── Notifications ─────────────────────────────────────────────────────────
  const notifSvc = new NotificationService(opts.dbPath)
  registerNotificationRoutes(app, notifSvc, requireAuth)
```

- [ ] **Step 3: Add job completion hooks**

The EventLog (`eventLog`) publishes job events. Subscribe after the EventLog is constructed (around line 58). Find where `app.get('/jobs/:id'` is defined and add the following subscription after `const eventLog = new EventLog()`:

```typescript
  // Emit notifications for job terminal states
  // EventLog publishes events with shape { type, ... }
  // We subscribe with a wildcard pattern by monkey-patching emit
  const _origEmit = eventLog.emit.bind(eventLog)
  eventLog.emit = (event: any) => {
    _origEmit(event)
    if (event.type === 'completed') {
      notifSvc.emit({
        eventType: 'task_completed',
        severity: 'success',
        title: `Task completed`,
        sourceType: 'scheduler',
        sourceId: event.jobId ?? event.id,
      }).catch(() => {})
    } else if (event.type === 'error' || event.type === 'failed') {
      notifSvc.emit({
        eventType: 'task_failed',
        severity: 'warning',
        title: `Task failed`,
        body: event.error ?? undefined,
        sourceType: 'scheduler',
        sourceId: event.jobId ?? event.id,
      }).catch(() => {})
    }
  }
```

> **Note:** Check `daemon/src/logging/eventLog.ts` to confirm the exact method name for emitting. If it is `push()` or `publish()` rather than `emit()`, use that name in the monkey-patch above.

- [ ] **Step 4: Verify server starts without error**

```bash
cd daemon && npx tsx src/server.ts --help 2>&1 | head -5
# Expected: no TypeScript errors; help text or startup output shown
```

- [ ] **Step 5: Commit**

```bash
git add daemon/src/server.ts
git commit -m "feat(notifications): wire NotificationService into daemon server and add job hooks"
```

---

## Task 6: Browser API client

**Files:**
- Create: `src/notifications/notificationsApi.js`
- Create: `src/notifications/__tests__/notificationsApi.test.js`

- [ ] **Step 1: Write the API client**

```javascript
// src/notifications/notificationsApi.js
const BASE = '/api/daemon-proxy/notifications'

async function call(path, opts = {}) {
  const { method = 'GET', body, query } = opts
  const url = query
    ? `${BASE}${path}?${new URLSearchParams(Object.fromEntries(Object.entries(query).filter(([, v]) => v != null))).toString()}`
    : `${BASE}${path}`
  const res = await fetch(url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) throw new Error(`notifications ${path}: HTTP ${res.status}`)
  return res.json()
}

// Alerts
export const getUnreadCount  = () => call('/alerts/unread-count')
export const listAlerts      = (q = {}) => call('/alerts', { query: q })
export const getAlert        = (id)  => call(`/alerts/${id}`)
export const markRead        = (id)  => call(`/alerts/${id}/read`, { method: 'PATCH' })
export const markAllRead     = ()    => call('/alerts/read-all', { method: 'POST' })

// Emit (browser-originated events)
export const emit = (payload) => call('/emit', { method: 'POST', body: payload })

// Preferences
export const getPreferences = () => call('/preferences')
export const updatePolicy   = (patch) => call('/preferences/policy', { method: 'PUT', body: patch })
export const upsertEventPreference = (pref) =>
  call(`/preferences/events/${pref.eventType}`, { method: 'PUT', body: pref })

// Channels
export const getChannels    = ()           => call('/channels')
export const updateChannel  = (type, patch) => call(`/channels/${type}`, { method: 'PUT', body: patch })
export const testChannel    = (type)       => call(`/channels/${type}/test`, { method: 'POST' })

// Delivery log
export const listDeliveries = (q = {}) => call('/deliveries', { query: q })
```

- [ ] **Step 2: Write tests**

```javascript
// src/notifications/__tests__/notificationsApi.test.js
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

function ok(body) {
  return Promise.resolve({ ok: true, json: () => Promise.resolve(body) })
}

beforeEach(() => mockFetch.mockReset())

describe('notificationsApi', () => {
  it('getUnreadCount calls correct endpoint', async () => {
    mockFetch.mockReturnValue(ok({ count: 3 }))
    const { getUnreadCount } = await import('../notificationsApi.js')
    const result = await getUnreadCount()
    expect(result.count).toBe(3)
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/daemon-proxy/notifications/alerts/unread-count',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('markRead calls PATCH with alert id', async () => {
    mockFetch.mockReturnValue(ok({ ok: true }))
    const { markRead } = await import('../notificationsApi.js')
    await markRead('alert_123')
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/daemon-proxy/notifications/alerts/alert_123/read',
      expect.objectContaining({ method: 'PATCH' }),
    )
  })

  it('emit sends POST with payload', async () => {
    mockFetch.mockReturnValue(ok({ alertId: 'alert_abc', deliveries: [] }))
    const { emit } = await import('../notificationsApi.js')
    await emit({ eventType: 'daemon_offline', severity: 'warning', title: 'Daemon offline' })
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/daemon-proxy/notifications/emit',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ eventType: 'daemon_offline', severity: 'warning', title: 'Daemon offline' }),
      }),
    )
  })

  it('listAlerts passes query params', async () => {
    mockFetch.mockReturnValue(ok({ alerts: [], totalUnread: 0, hasMore: false, nextCursor: null }))
    const { listAlerts } = await import('../notificationsApi.js')
    await listAlerts({ unreadOnly: true, limit: 10 })
    const calledUrl = mockFetch.mock.calls[0][0]
    expect(calledUrl).toContain('unreadOnly=true')
    expect(calledUrl).toContain('limit=10')
  })
})
```

- [ ] **Step 3: Run tests**

```bash
cd "C:\Users\JenoU\Desktop\FlowAgent" && npx vitest run src/notifications/__tests__/notificationsApi.test.js
```

Expected: 4 tests pass.

- [ ] **Step 4: Commit**

```bash
git add src/notifications/notificationsApi.js src/notifications/__tests__/notificationsApi.test.js
git commit -m "feat(notifications): browser API client with tests"
```

---

## Task 7: resolveAlertDestination helper

**Files:**
- Create: `src/notifications/resolveAlertDestination.js`
- Create: `src/notifications/__tests__/resolveAlertDestination.test.js`

- [ ] **Step 1: Write the helper**

```javascript
// src/notifications/resolveAlertDestination.js

const SOURCE_ROUTES = {
  scheduler: (sourceId) => sourceId ? `/operator?taskId=${sourceId}` : null,
  operator:  (sourceId) => sourceId ? `/operator?jobId=${sourceId}`  : null,
  launcher:  ()         => '/system',
  user:      ()         => null,
}

/**
 * Returns a browser route string for navigating to the context of an alert.
 * Falls back to /alerts/:id for unknown source types or missing sourceId.
 */
export function resolveAlertDestination(alert) {
  const { id, sourceType, sourceId } = alert
  const resolver = SOURCE_ROUTES[sourceType]
  if (resolver) {
    const route = resolver(sourceId)
    if (route) return route
  }
  return `/alerts/${id}`
}
```

- [ ] **Step 2: Write tests**

```javascript
// src/notifications/__tests__/resolveAlertDestination.test.js
import { describe, it, expect } from 'vitest'
import { resolveAlertDestination } from '../resolveAlertDestination.js'

const base = { id: 'alert_001', sourceType: null, sourceId: null }

describe('resolveAlertDestination', () => {
  it('returns /alerts/:id for null sourceType', () => {
    expect(resolveAlertDestination({ ...base })).toBe('/alerts/alert_001')
  })

  it('routes scheduler events with sourceId to operator task view', () => {
    const result = resolveAlertDestination({ ...base, sourceType: 'scheduler', sourceId: 'task_abc' })
    expect(result).toBe('/operator?taskId=task_abc')
  })

  it('falls back to /alerts/:id for scheduler with no sourceId', () => {
    const result = resolveAlertDestination({ ...base, sourceType: 'scheduler', sourceId: null })
    expect(result).toBe('/alerts/alert_001')
  })

  it('routes launcher events to /system', () => {
    const result = resolveAlertDestination({ ...base, sourceType: 'launcher', sourceId: null })
    expect(result).toBe('/system')
  })

  it('falls back to /alerts/:id for user sourceType (no route)', () => {
    const result = resolveAlertDestination({ ...base, sourceType: 'user', sourceId: 'x' })
    expect(result).toBe('/alerts/alert_001')
  })

  it('falls back to /alerts/:id for unknown sourceType', () => {
    const result = resolveAlertDestination({ ...base, sourceType: 'unknown_future_type', sourceId: 'y' })
    expect(result).toBe('/alerts/alert_001')
  })
})
```

- [ ] **Step 3: Run tests**

```bash
npx vitest run src/notifications/__tests__/resolveAlertDestination.test.js
```

Expected: 6 tests pass.

- [ ] **Step 4: Commit**

```bash
git add src/notifications/resolveAlertDestination.js src/notifications/__tests__/resolveAlertDestination.test.js
git commit -m "feat(notifications): resolveAlertDestination helper with tests"
```

---

## Task 8: useNotifications hook

**Files:**
- Create: `src/notifications/useNotifications.js`
- Create: `src/notifications/__tests__/useNotifications.test.js`

- [ ] **Step 1: Write the hook**

```javascript
// src/notifications/useNotifications.js
import { useCallback, useEffect, useRef, useState } from 'react'
import * as api from './notificationsApi.js'

const UNREAD_POLL_MS  = 5_000
const TRAY_POLL_MS    = 5_000
const PAGE_REFRESH_MS = 30_000

export function useNotifications({ trayOpen = false, pageVisible = false } = {}) {
  const [unreadCount, setUnreadCount]   = useState(0)
  const [alerts, setAlerts]             = useState([])
  const [loading, setLoading]           = useState(false)
  const [error, setError]               = useState(null)

  // Detect daemon online state via existing /api/daemon/info endpoint
  const [daemonOnline, setDaemonOnline] = useState(true)
  const daemonCheckRef                  = useRef(null)

  const checkDaemon = useCallback(async () => {
    try {
      const res = await fetch('/api/daemon/info')
      setDaemonOnline(res.ok)
    } catch {
      setDaemonOnline(false)
    }
  }, [])

  // ── Unread count poll ──────────────────────────────────────────────────────
  const unreadTimerRef = useRef(null)

  const refreshUnread = useCallback(async () => {
    if (!daemonOnline) return
    try {
      const { count } = await api.getUnreadCount()
      setUnreadCount(count)
    } catch { /* silent */ }
  }, [daemonOnline])

  useEffect(() => {
    refreshUnread()
    unreadTimerRef.current = setInterval(refreshUnread, UNREAD_POLL_MS)
    return () => clearInterval(unreadTimerRef.current)
  }, [refreshUnread])

  // ── Tray / page alerts poll ────────────────────────────────────────────────
  const alertsTimerRef = useRef(null)

  const refreshAlerts = useCallback(async (query = {}) => {
    if (!daemonOnline) return
    setLoading(true)
    setError(null)
    try {
      const page = await api.listAlerts({ limit: 20, ...query })
      setAlerts(page.alerts)
      setUnreadCount(page.totalUnread)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [daemonOnline])

  useEffect(() => {
    clearInterval(alertsTimerRef.current)
    if (!trayOpen && !pageVisible) return
    refreshAlerts()
    const interval = pageVisible ? PAGE_REFRESH_MS : TRAY_POLL_MS
    alertsTimerRef.current = setInterval(() => refreshAlerts(), interval)
    return () => clearInterval(alertsTimerRef.current)
  }, [trayOpen, pageVisible, refreshAlerts])

  // ── Write actions (optimistic) ─────────────────────────────────────────────
  const markRead = useCallback(async (alertId) => {
    // Optimistic
    setAlerts((prev) => prev.map((a) => a.id === alertId ? { ...a, readAt: Date.now() } : a))
    setUnreadCount((c) => Math.max(0, c - 1))
    try {
      await api.markRead(alertId)
    } catch {
      // Reconcile on next poll — no manual rollback needed
      refreshAlerts()
    }
  }, [refreshAlerts])

  const markAllRead = useCallback(async () => {
    const now = Date.now()
    setAlerts((prev) => prev.map((a) => ({ ...a, readAt: a.readAt ?? now })))
    setUnreadCount(0)
    try {
      await api.markAllRead()
    } catch {
      refreshAlerts()
    }
  }, [refreshAlerts])

  const emitEvent = useCallback((payload) => api.emit(payload).catch(() => {}), [])

  return {
    unreadCount,
    alerts,
    loading,
    error,
    daemonOnline,
    markRead,
    markAllRead,
    refresh: refreshAlerts,
    emit: emitEvent,
  }
}
```

- [ ] **Step 2: Write tests**

```javascript
// src/notifications/__tests__/useNotifications.test.js
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useNotifications } from '../useNotifications.js'
import * as api from '../notificationsApi.js'

vi.mock('../notificationsApi.js', () => ({
  getUnreadCount:  vi.fn(),
  listAlerts:      vi.fn(),
  markRead:        vi.fn(),
  markAllRead:     vi.fn(),
  emit:            vi.fn(),
}))

vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true })))

beforeEach(() => {
  vi.clearAllMocks()
  api.getUnreadCount.mockResolvedValue({ count: 5 })
  api.listAlerts.mockResolvedValue({ alerts: [], totalUnread: 5, hasMore: false, nextCursor: null })
  api.markRead.mockResolvedValue({ ok: true })
  api.markAllRead.mockResolvedValue({ ok: true })
})

describe('useNotifications', () => {
  it('fetches unread count on mount', async () => {
    const { result } = renderHook(() => useNotifications())
    await waitFor(() => expect(result.current.unreadCount).toBe(5))
    expect(api.getUnreadCount).toHaveBeenCalledOnce()
  })

  it('does not fetch alerts when tray is closed', async () => {
    renderHook(() => useNotifications({ trayOpen: false }))
    await waitFor(() => {})
    expect(api.listAlerts).not.toHaveBeenCalled()
  })

  it('fetches alerts when tray is open', async () => {
    renderHook(() => useNotifications({ trayOpen: true }))
    await waitFor(() => expect(api.listAlerts).toHaveBeenCalledOnce())
  })

  it('markRead optimistically updates alerts', async () => {
    api.listAlerts.mockResolvedValue({
      alerts: [{ id: 'alert_1', readAt: null, eventType: 'task_completed', severity: 'success', title: 'Done' }],
      totalUnread: 1, hasMore: false, nextCursor: null,
    })
    const { result } = renderHook(() => useNotifications({ trayOpen: true }))
    await waitFor(() => expect(result.current.alerts).toHaveLength(1))
    await act(async () => { await result.current.markRead('alert_1') })
    expect(result.current.alerts[0].readAt).not.toBeNull()
    expect(result.current.unreadCount).toBe(0)
  })

  it('markAllRead optimistically clears all unread', async () => {
    api.listAlerts.mockResolvedValue({
      alerts: [
        { id: 'a1', readAt: null, severity: 'info', eventType: 'x', title: 'A' },
        { id: 'a2', readAt: null, severity: 'info', eventType: 'x', title: 'B' },
      ],
      totalUnread: 2, hasMore: false, nextCursor: null,
    })
    const { result } = renderHook(() => useNotifications({ trayOpen: true }))
    await waitFor(() => expect(result.current.alerts).toHaveLength(2))
    await act(async () => { await result.current.markAllRead() })
    expect(result.current.unreadCount).toBe(0)
    expect(result.current.alerts.every((a) => a.readAt !== null)).toBe(true)
  })
})
```

- [ ] **Step 3: Run tests**

```bash
npx vitest run src/notifications/__tests__/useNotifications.test.js
```

Expected: 5 tests pass.

- [ ] **Step 4: Commit**

```bash
git add src/notifications/useNotifications.js src/notifications/__tests__/useNotifications.test.js
git commit -m "feat(notifications): useNotifications hook with polling and optimistic actions"
```

---

## Task 9: NotificationBell component

**Files:**
- Create: `src/notifications/NotificationBell.jsx`
- Create: `src/notifications/__tests__/NotificationBell.test.jsx`

- [ ] **Step 1: Write the component**

```jsx
// src/notifications/NotificationBell.jsx
import { useRef, useState } from 'react'
import { Bell } from 'lucide-react'
import { useNotifications } from './useNotifications.js'
import NotificationTray from './NotificationTray.jsx'

export default function NotificationBell() {
  const [trayOpen, setTrayOpen] = useState(false)
  const btnRef = useRef(null)

  const { unreadCount, alerts, loading, markRead, markAllRead } =
    useNotifications({ trayOpen })

  return (
    <>
      <button
        ref={btnRef}
        onClick={() => setTrayOpen((v) => !v)}
        className={`btn p-2 relative ${trayOpen ? 'bg-white/[0.06]' : ''}`}
        aria-label="Notifications"
        aria-expanded={trayOpen}
      >
        <Bell size={15} />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-0.5 rounded-full bg-purple-500 text-white text-[9px] font-bold flex items-center justify-center leading-none">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {trayOpen && (
        <NotificationTray
          anchorRef={btnRef}
          alerts={alerts}
          loading={loading}
          onMarkRead={markRead}
          onMarkAllRead={markAllRead}
          onClose={() => setTrayOpen(false)}
        />
      )}
    </>
  )
}
```

- [ ] **Step 2: Write tests**

```jsx
// src/notifications/__tests__/NotificationBell.test.jsx
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import NotificationBell from '../NotificationBell.jsx'
import * as hook from '../useNotifications.js'

vi.mock('../useNotifications.js', () => ({
  useNotifications: vi.fn(() => ({
    unreadCount: 0, alerts: [], loading: false,
    markRead: vi.fn(), markAllRead: vi.fn(),
  })),
}))

vi.mock('../NotificationTray.jsx', () => ({
  default: ({ onClose }) => <div data-testid="tray"><button onClick={onClose}>close</button></div>,
}))

const render_ = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>)

describe('NotificationBell', () => {
  it('renders bell button', () => {
    render_(<NotificationBell />)
    expect(screen.getByRole('button', { name: /notifications/i })).toBeInTheDocument()
  })

  it('does not show badge when unreadCount is 0', () => {
    render_(<NotificationBell />)
    expect(screen.queryByText(/\d+/)).toBeNull()
  })

  it('shows badge with unreadCount when > 0', () => {
    hook.useNotifications.mockReturnValue({
      unreadCount: 7, alerts: [], loading: false,
      markRead: vi.fn(), markAllRead: vi.fn(),
    })
    render_(<NotificationBell />)
    expect(screen.getByText('7')).toBeInTheDocument()
  })

  it('shows 99+ when unreadCount > 99', () => {
    hook.useNotifications.mockReturnValue({
      unreadCount: 120, alerts: [], loading: false,
      markRead: vi.fn(), markAllRead: vi.fn(),
    })
    render_(<NotificationBell />)
    expect(screen.getByText('99+')).toBeInTheDocument()
  })

  it('opens tray on click and closes it', () => {
    render_(<NotificationBell />)
    const btn = screen.getByRole('button', { name: /notifications/i })
    fireEvent.click(btn)
    expect(screen.getByTestId('tray')).toBeInTheDocument()
    fireEvent.click(screen.getByText('close'))
    expect(screen.queryByTestId('tray')).toBeNull()
  })
})
```

- [ ] **Step 3: Run tests**

```bash
npx vitest run src/notifications/__tests__/NotificationBell.test.jsx
```

Expected: 5 tests pass.

- [ ] **Step 4: Commit**

```bash
git add src/notifications/NotificationBell.jsx src/notifications/__tests__/NotificationBell.test.jsx
git commit -m "feat(notifications): NotificationBell component with badge and tray toggle"
```

---

## Task 10: NotificationTray component

**Files:**
- Create: `src/notifications/NotificationTray.jsx`

The tray uses `createPortal` (same pattern as `BriefsDropdown`) and closes on outside click or Escape.

- [ ] **Step 1: Write the component**

```jsx
// src/notifications/NotificationTray.jsx
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { CheckCheck, Bell } from 'lucide-react'
import { resolveAlertDestination } from './resolveAlertDestination.js'

const SEVERITY_COLOR = {
  info:     'text-blue-400',
  success:  'text-green-400',
  warning:  'text-yellow-400',
  critical: 'text-red-400',
}
const SEVERITY_EMOJI = { info: 'ℹ️', success: '✅', warning: '⚠️', critical: '🔴' }

function timeAgo(ms) {
  const diff = Date.now() - ms
  if (diff < 60_000) return 'just now'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return `${Math.floor(diff / 86_400_000)}d ago`
}

export default function NotificationTray({ anchorRef, alerts = [], loading, onMarkRead, onMarkAllRead, onClose }) {
  const trayRef  = useRef(null)
  const navigate = useNavigate()

  // Position below the anchor button
  const anchorRect = anchorRef.current?.getBoundingClientRect()
  const style = anchorRect ? {
    position: 'fixed',
    top:   anchorRect.bottom + 6,
    right: window.innerWidth - anchorRect.right,
    zIndex: 9999,
  } : { display: 'none' }

  // Close on outside click or Escape
  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose() }
    function onClick(e) {
      if (trayRef.current && !trayRef.current.contains(e.target) &&
          anchorRef.current && !anchorRef.current.contains(e.target)) {
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onClick)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onClick)
    }
  }, [onClose, anchorRef])

  function handleAlertClick(alert) {
    onMarkRead(alert.id)
    navigate(resolveAlertDestination(alert))
    onClose()
  }

  return createPortal(
    <div
      ref={trayRef}
      style={style}
      className="w-80 rounded-xl border border-white/10 shadow-2xl overflow-hidden"
      style={{ ...style, background: 'var(--color-bg-surface, #1a1a2e)' }}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.06]">
        <span className="text-sm font-medium text-white/80">Alerts</span>
        <button
          onClick={onMarkAllRead}
          className="flex items-center gap-1 text-xs text-white/40 hover:text-white/70 transition-colors"
        >
          <CheckCheck size={12} />
          Mark all read
        </button>
      </div>

      {/* Alert list */}
      <div className="max-h-80 overflow-y-auto">
        {loading && alerts.length === 0 && (
          <div className="px-4 py-6 text-center text-xs text-white/30">Loading…</div>
        )}
        {!loading && alerts.length === 0 && (
          <div className="px-4 py-6 text-center text-xs text-white/30">
            <Bell size={20} className="mx-auto mb-2 opacity-30" />
            No alerts yet
          </div>
        )}
        {alerts.map((alert) => (
          <button
            key={alert.id}
            onClick={() => handleAlertClick(alert)}
            className="w-full text-left px-4 py-3 border-b border-white/[0.04] hover:bg-white/[0.03] transition-colors flex items-start gap-2"
          >
            <span className="text-sm mt-0.5 flex-shrink-0">{SEVERITY_EMOJI[alert.severity] ?? 'ℹ️'}</span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5">
                {!alert.readAt && <span className="w-1.5 h-1.5 rounded-full bg-purple-400 flex-shrink-0 mt-0.5" />}
                <p className="text-xs font-medium text-white/85 truncate">{alert.title}</p>
              </div>
              <p className="text-[11px] text-white/35 mt-0.5">{timeAgo(alert.occurredAt)}</p>
            </div>
          </button>
        ))}
      </div>

      {/* Footer */}
      <div className="px-4 py-2.5 border-t border-white/[0.06] text-center">
        <button
          onClick={() => { navigate('/alerts'); onClose() }}
          className="text-xs text-purple-400 hover:text-purple-300 transition-colors"
        >
          View all alerts →
        </button>
      </div>
    </div>,
    document.body,
  )
}
```

- [ ] **Step 2: Commit**

```bash
git add src/notifications/NotificationTray.jsx
git commit -m "feat(notifications): NotificationTray floating panel with portal and keyboard handling"
```

---

## Task 11: /alerts page

**Files:**
- Create: `src/views/Alerts.jsx`

Four tabs: Alerts, Delivery Log, Channels, Preferences. Uses `useNotifications` for the Alerts tab, and direct API calls for the others.

- [ ] **Step 1: Write the page**

```jsx
// src/views/Alerts.jsx
import { useEffect, useState, useCallback } from 'react'
import { Bell, CheckCheck, Send, Settings2, History, Wifi, WifiOff, TestTube2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useNotifications } from '../notifications/useNotifications.js'
import { resolveAlertDestination } from '../notifications/resolveAlertDestination.js'
import * as api from '../notifications/notificationsApi.js'

const TABS = ['alerts', 'delivery-log', 'channels', 'preferences']
const TAB_LABELS = { alerts: 'Alerts', 'delivery-log': 'Delivery Log', channels: 'Channels', preferences: 'Preferences' }
const SEVERITY_EMOJI = { info: 'ℹ️', success: '✅', warning: '⚠️', critical: '🔴' }
const STATUS_COLOR = {
  delivered: 'text-green-400', failed: 'text-red-400',
  pending: 'text-yellow-400', skipped_unconfigured: 'text-white/30', skipped_disabled: 'text-white/30',
}

function timeAgo(ms) {
  const diff = Date.now() - ms
  if (diff < 60_000) return 'just now'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return `${Math.floor(diff / 86_400_000)}d ago`
}

// ── Alerts tab ────────────────────────────────────────────────────────────────
function AlertsTab() {
  const navigate = useNavigate()
  const { alerts, loading, markRead, markAllRead, refresh } = useNotifications({ pageVisible: true })
  const [filter, setFilter] = useState({ unreadOnly: false, eventType: '', severity: '' })

  function handleClick(alert) {
    markRead(alert.id)
    navigate(resolveAlertDestination(alert))
  }

  const filtered = alerts.filter((a) => {
    if (filter.unreadOnly && a.readAt) return false
    if (filter.eventType && a.eventType !== filter.eventType) return false
    if (filter.severity && a.severity !== filter.severity) return false
    return true
  })

  return (
    <div>
      {/* Filter row */}
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <label className="flex items-center gap-1.5 text-xs text-white/60 cursor-pointer">
          <input type="checkbox" checked={filter.unreadOnly} onChange={(e) => setFilter((f) => ({ ...f, unreadOnly: e.target.checked }))} />
          Unread only
        </label>
        <select value={filter.severity} onChange={(e) => setFilter((f) => ({ ...f, severity: e.target.value }))}
          className="text-xs bg-white/[0.04] border border-white/10 rounded px-2 py-1 text-white/70">
          <option value="">All severities</option>
          {['info', 'success', 'warning', 'critical'].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <button onClick={() => markAllRead()} className="ml-auto flex items-center gap-1 text-xs text-white/40 hover:text-white/70">
          <CheckCheck size={12} /> Mark all read
        </button>
        <button onClick={() => refresh()} className="text-xs text-white/40 hover:text-white/70">Refresh</button>
      </div>

      {/* Alert rows */}
      {loading && <p className="text-xs text-white/30 py-8 text-center">Loading…</p>}
      {!loading && filtered.length === 0 && <p className="text-xs text-white/30 py-8 text-center">No alerts match your filters.</p>}
      <div className="space-y-1">
        {filtered.map((alert) => (
          <button key={alert.id} onClick={() => handleClick(alert)}
            className="w-full text-left px-4 py-3 rounded-lg border border-white/[0.06] hover:bg-white/[0.03] transition-colors flex items-start gap-3">
            <span className="text-base mt-0.5">{SEVERITY_EMOJI[alert.severity] ?? 'ℹ️'}</span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                {!alert.readAt && <span className="w-2 h-2 rounded-full bg-purple-400 flex-shrink-0" />}
                <p className="text-sm font-medium text-white/85">{alert.title}</p>
                <span className="ml-auto text-[11px] text-white/30 flex-shrink-0">{timeAgo(alert.occurredAt)}</span>
              </div>
              {alert.body && <p className="text-xs text-white/50 mt-0.5 truncate">{alert.body}</p>}
              {alert.sourceType && <p className="text-[11px] text-white/25 mt-0.5">{alert.sourceType}{alert.sourceId ? ` / ${alert.sourceId}` : ''}</p>}
            </div>
          </button>
        ))}
      </div>
    </div>
  )
}

// ── Delivery Log tab ──────────────────────────────────────────────────────────
function DeliveryLogTab() {
  const [page, setPage] = useState({ deliveries: [], hasMore: false, nextCursor: null })
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    setLoading(true)
    api.listDeliveries({ limit: 50 })
      .then(setPage)
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  return (
    <div>
      {loading && <p className="text-xs text-white/30 py-8 text-center">Loading…</p>}
      {!loading && page.deliveries.length === 0 && (
        <p className="text-xs text-white/30 py-8 text-center">No delivery records yet.</p>
      )}
      <div className="space-y-1">
        {page.deliveries.map((d) => (
          <div key={d.id} className="px-4 py-2.5 rounded-lg border border-white/[0.06] flex items-center gap-3 text-xs">
            <span className={`uppercase font-mono text-[10px] px-1.5 py-0.5 rounded ${STATUS_COLOR[d.status] ?? 'text-white/40'} bg-white/[0.04]`}>
              {d.status.replace('skipped_', 'skip:')}
            </span>
            <span className="text-white/50 capitalize">{d.channelType.replace('_', ' ')}</span>
            <span className="text-white/30 ml-auto">{d.attemptedAt ? timeAgo(d.attemptedAt) : '—'}</span>
            {d.errorMessage && <span className="text-red-400/70 truncate max-w-[200px]">{d.errorMessage}</span>}
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Channels tab ──────────────────────────────────────────────────────────────
function ChannelsTab() {
  const [channels, setChannels]   = useState([])
  const [testing, setTesting]     = useState({})
  const [testResult, setTestResult] = useState({})
  const [saving, setSaving]       = useState({})
  const [tgToken, setTgToken]     = useState('')
  const [tgChatId, setTgChatId]   = useState('')

  useEffect(() => {
    api.getChannels().then(({ channels }) => setChannels(channels)).catch(() => {})
  }, [])

  async function handleTest(type) {
    setTesting((t) => ({ ...t, [type]: true }))
    const res = await api.testChannel(type)
    setTestResult((r) => ({ ...r, [type]: res }))
    setTesting((t) => ({ ...t, [type]: false }))
  }

  async function saveTelegram() {
    setSaving((s) => ({ ...s, telegram: true }))
    try {
      await api.updateChannel('telegram', { enabled: true, config: { token: tgToken, chatId: tgChatId } })
      const { channels: fresh } = await api.getChannels()
      setChannels(fresh)
    } catch (err) {
      alert('Save failed: ' + err.message)
    } finally {
      setSaving((s) => ({ ...s, telegram: false }))
    }
  }

  return (
    <div className="space-y-4">
      {channels.map((ch) => (
        <div key={ch.id} className="rounded-xl border border-white/10 p-4">
          <div className="flex items-center gap-2 mb-3">
            {ch.connectionState === 'connected'
              ? <Wifi size={14} className="text-green-400" />
              : <WifiOff size={14} className="text-white/30" />}
            <span className="text-sm font-medium capitalize">{ch.channelType.replace('_', '-')}</span>
            <span className={`ml-auto text-xs px-2 py-0.5 rounded-full ${ch.connectionState === 'connected' ? 'bg-green-500/10 text-green-400' : 'bg-white/[0.04] text-white/30'}`}>
              {ch.connectionState}
            </span>
          </div>

          {ch.channelType === 'telegram' && ch.connectionState !== 'connected' && (
            <div className="space-y-2 mb-3">
              <input value={tgToken} onChange={(e) => setTgToken(e.target.value)} placeholder="Bot token"
                className="w-full text-xs bg-white/[0.04] border border-white/10 rounded px-3 py-2 text-white/80" />
              <input value={tgChatId} onChange={(e) => setTgChatId(e.target.value)} placeholder="Chat ID"
                className="w-full text-xs bg-white/[0.04] border border-white/10 rounded px-3 py-2 text-white/80" />
              <button onClick={saveTelegram} disabled={!tgToken || !tgChatId || saving.telegram}
                className="btn btn-primary text-xs px-4 py-1.5 disabled:opacity-40">
                {saving.telegram ? 'Saving…' : 'Connect Telegram'}
              </button>
            </div>
          )}

          <div className="flex items-center gap-2">
            <button onClick={() => handleTest(ch.channelType)} disabled={testing[ch.channelType]}
              className="flex items-center gap-1 text-xs text-white/50 hover:text-white/80 transition-colors disabled:opacity-40">
              <TestTube2 size={12} />
              {testing[ch.channelType] ? 'Sending…' : 'Test'}
            </button>
            {testResult[ch.channelType] && (
              <span className={`text-xs ${testResult[ch.channelType].ok ? 'text-green-400' : 'text-red-400'}`}>
                {testResult[ch.channelType].ok ? '✓ Sent' : `✗ ${testResult[ch.channelType].error}`}
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

// ── Preferences tab ───────────────────────────────────────────────────────────
function PreferencesTab() {
  const [prefs, setPrefs] = useState(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    api.getPreferences().then(setPrefs).catch(() => {})
  }, [])

  async function togglePolicy(field) {
    if (!prefs) return
    const patch = { [field]: !prefs.policy[field] }
    setPrefs((p) => ({ ...p, policy: { ...p.policy, ...patch } }))
    await api.updatePolicy(patch).catch(() => {})
  }

  async function toggleEventPref(eventType, channel) {
    if (!prefs) return
    const existing = prefs.eventPreferences.find((ep) => ep.eventType === eventType)
    const current = existing?.[channel] ?? (channel === 'inAppEnabled')
    const patch = { eventType, [channel]: !current }
    setPrefs((p) => ({
      ...p,
      eventPreferences: p.eventPreferences.map((ep) =>
        ep.eventType === eventType ? { ...ep, [channel]: !current } : ep
      ),
    }))
    await api.upsertEventPreference(patch).catch(() => {})
  }

  if (!prefs) return <p className="text-xs text-white/30 py-8 text-center">Loading…</p>

  const eventTypes = [...new Set([
    ...prefs.eventPreferences.map((ep) => ep.eventType),
    'task_completed', 'task_failed', 'approval_needed', 'daemon_offline', 'daemon_degraded',
  ])]

  return (
    <div className="space-y-6">
      {/* Global policy */}
      <div>
        <h3 className="text-xs font-semibold uppercase text-white/40 mb-3">Global Policy</h3>
        <div className="space-y-2">
          {[['inAppEnabled', 'In-app alerts'], ['telegramEnabled', 'Telegram delivery']].map(([field, label]) => (
            <label key={field} className="flex items-center justify-between py-2">
              <span className="text-sm text-white/70">{label}</span>
              <button
                onClick={() => togglePolicy(field)}
                className={`w-9 h-5 rounded-full transition-colors ${prefs.policy[field] ? 'bg-purple-500' : 'bg-white/10'}`}
              >
                <span className={`block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform mx-0.5 ${prefs.policy[field] ? 'translate-x-4' : 'translate-x-0'}`} />
              </button>
            </label>
          ))}
        </div>
      </div>

      {/* Event matrix */}
      <div>
        <h3 className="text-xs font-semibold uppercase text-white/40 mb-3">Event Preferences</h3>
        <div className="rounded-xl border border-white/10 overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-white/[0.06]">
                <th className="text-left px-4 py-2 text-white/40 font-normal">Event</th>
                <th className="px-3 py-2 text-white/40 font-normal">In-app</th>
                <th className="px-3 py-2 text-white/40 font-normal">Telegram</th>
              </tr>
            </thead>
            <tbody>
              {eventTypes.map((et) => {
                const ep = prefs.eventPreferences.find((p) => p.eventType === et)
                const inApp   = ep?.inAppEnabled   ?? true
                const telegram = ep?.telegramEnabled ?? false
                return (
                  <tr key={et} className="border-b border-white/[0.04] last:border-0">
                    <td className="px-4 py-2.5 text-white/65 font-mono">{et}</td>
                    <td className="px-3 py-2.5 text-center">
                      <input type="checkbox" checked={inApp} onChange={() => toggleEventPref(et, 'inAppEnabled')} className="accent-purple-500" />
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <input type="checkbox" checked={telegram} onChange={() => toggleEventPref(et, 'telegramEnabled')} className="accent-purple-500" />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

// ── Page shell ────────────────────────────────────────────────────────────────
export default function Alerts() {
  const [tab, setTab] = useState(() =>
    localStorage.getItem('fm_alerts_tab') ?? 'alerts'
  )

  function selectTab(t) {
    setTab(t)
    localStorage.setItem('fm_alerts_tab', t)
  }

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Bell size={18} className="text-purple-400" />
        <h1 className="text-lg font-semibold">Alerts &amp; Messaging</h1>
      </div>

      {/* Tab bar */}
      <div className="flex gap-1 mb-6 border-b border-white/[0.06]">
        {TABS.map((t) => (
          <button key={t} onClick={() => selectTab(t)}
            className={`px-4 py-2 text-sm transition-colors rounded-t-lg -mb-px border-b-2 ${
              tab === t
                ? 'text-white border-purple-400'
                : 'text-white/40 border-transparent hover:text-white/70'
            }`}>
            {TAB_LABELS[t]}
          </button>
        ))}
      </div>

      {tab === 'alerts'       && <AlertsTab />}
      {tab === 'delivery-log' && <DeliveryLogTab />}
      {tab === 'channels'     && <ChannelsTab />}
      {tab === 'preferences'  && <PreferencesTab />}
    </div>
  )
}
```

- [ ] **Step 2: Commit**

```bash
git add src/views/Alerts.jsx
git commit -m "feat(notifications): /alerts page with Alerts, Delivery Log, Channels, Preferences tabs"
```

---

## Task 12: Wire TopBar, LeftRail, App.jsx, and browser emitters

**Files:**
- Modify: `src/App.jsx`
- Modify: `src/components/layout/TopBar.jsx`
- Modify: `src/components/layout/LeftRail.jsx`

### App.jsx

- [ ] **Step 1: Add lazy route and LeftRail nav item**

In `src/App.jsx`, add after the other lazy imports (around line 51):

```jsx
const Alerts = lazy(() => import('./views/Alerts.jsx'))
```

In the `<Routes>` block (around line 105), add after the `/system` route:

```jsx
<Route path="/alerts" element={<Alerts />} />
```

### TopBar.jsx

- [ ] **Step 2: Add NotificationBell import**

Add to the imports block in `src/components/layout/TopBar.jsx`:

```jsx
import NotificationBell from '../../notifications/NotificationBell.jsx'
```

- [ ] **Step 3: Mount bell between Briefs and Settings buttons**

Find the Settings button block (~line 476):
```jsx
        <button
          ref={settingsBtnRef}
          onClick={() => setMenuOpen((v) => !v)}
```

Insert `<NotificationBell />` immediately before it:
```jsx
        <NotificationBell />
        <button
          ref={settingsBtnRef}
          onClick={() => setMenuOpen((v) => !v)}
```

### LeftRail.jsx

- [ ] **Step 4: Add /alerts nav item**

In `src/components/layout/LeftRail.jsx`, find the import line for icons and add `Bell`:

```jsx
import {
  BookOpen, LayoutDashboard, Brain, FileText, Bot, Compass,
  Plug, Activity, GraduationCap, Code2,
  TrendingUp, Globe, ChevronLeft, ChevronRight, Telescope, Wand2, Server, Bell,
} from 'lucide-react'
```

In `NAV_GROUPS`, find the second group (Discover / Signals / Venture Scope) and add `/alerts` after `/signals`:

```javascript
  [
    { to: '/discover',       label: 'Discover',       icon: Compass   },
    { to: '/signals',        label: 'Latest Signals', icon: Activity  },
    { to: '/alerts',         label: 'Alerts',         icon: Bell      },
    { to: '/venture-scope',  label: 'Venture Scope',  icon: Telescope },
  ],
```

### Browser-side emitters

- [ ] **Step 5: Add LauncherService offline/degraded emitters**

Find where `DaemonOfflineBanner` reads launcher state. Look for `src/components/layout/DaemonOfflineBanner.jsx` — it reads launcher state. The cleanest place to emit notifications is inside a small hook or effect that subscribes to daemon state changes.

Open `src/components/layout/DaemonOfflineBanner.jsx` and read its import pattern. Add a `useEffect` that fires on state transitions:

```jsx
// Add at the top of DaemonOfflineBanner.jsx
import { useRef } from 'react'
import { emit } from '../../notifications/notificationsApi.js'
```

Inside the component, after reading `daemonState`, add:

```jsx
  const prevStateRef = useRef(daemonState)
  useEffect(() => {
    const prev = prevStateRef.current
    prevStateRef.current = daemonState
    if (prev === daemonState) return  // no transition

    if (daemonState === 'offline' && prev !== 'offline') {
      emit({
        eventType: 'daemon_offline',
        severity: 'warning',
        title: 'FlowAI daemon went offline',
        sourceType: 'launcher',
      }).catch(() => {})
    } else if (daemonState === 'degraded' && prev !== 'degraded') {
      emit({
        eventType: 'daemon_degraded',
        severity: 'warning',
        title: 'FlowAI daemon is degraded',
        sourceType: 'launcher',
      }).catch(() => {})
    }
  }, [daemonState])
```

> **Note:** If `DaemonOfflineBanner` does not expose `daemonState` as a local variable, read the file first (`Read tool`) to find the exact state variable name before applying this step.

- [ ] **Step 6: Verify app builds without errors**

```bash
cd "C:\Users\JenoU\Desktop\FlowAgent" && npx vite build --mode development 2>&1 | tail -10
# Expected: build completes, no TypeScript/import errors shown
```

- [ ] **Step 7: Commit**

```bash
git add src/App.jsx src/components/layout/TopBar.jsx src/components/layout/LeftRail.jsx src/components/layout/DaemonOfflineBanner.jsx
git commit -m "feat(notifications): wire bell into TopBar, /alerts route, nav item, and browser state emitters"
```

---

## Task 13: Full test run and smoke test

- [ ] **Step 1: Run all notification tests**

```bash
npx vitest run src/notifications/
```

Expected output: all tests in `notificationsApi`, `resolveAlertDestination`, `useNotifications`, and `NotificationBell` pass. Zero failures.

- [ ] **Step 2: Restart the dev server and verify no import errors**

```bash
# In Claude Code preview:
# Stop and restart "Vite Dev Server" via preview_stop + preview_start
# Then check preview_console_logs for errors
```

Expected: No import errors. `[vite] connected.` message shown. No red error lines.

- [ ] **Step 3: Verify daemon routes respond**

```bash
# Requires daemon running. If daemon is up:
curl -s -H "Authorization: Bearer $(cat ~/.flowagent/daemon.json | python -c 'import sys,json;print(json.load(sys.stdin)[\"token\"])')" \
  http://localhost:$(cat ~/.flowagent/daemon.json | python -c 'import sys,json;print(json.load(sys.stdin)[\"port\"])')/notifications/alerts/unread-count
```

Expected: `{"count":0}` (or a number if alerts have been emitted).

- [ ] **Step 4: Emit a test alert and verify it appears**

```bash
TOKEN=$(cat ~/.flowagent/daemon.json | python -c 'import sys,json;print(json.load(sys.stdin)["token"])')
PORT=$(cat ~/.flowagent/daemon.json | python -c 'import sys,json;print(json.load(sys.stdin)["port"])')

curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"eventType":"task_completed","severity":"success","title":"Test task completed","sourceType":"user"}' \
  http://localhost:$PORT/notifications/emit
```

Expected: `{"alertId":"alert_...","deliveries":[{"channelType":"in_app","status":"delivered"},...]}`.

Bell badge in the browser should increment to 1 within 5 s.

- [ ] **Step 5: Final commit**

```bash
git add -A
git commit -m "feat(notifications): complete Alerts & Messaging v1 — daemon delivery, bell tray, /alerts page"
```

---

## Self-Review Checklist (completed inline)

**Spec coverage:**
- ✅ SQLite schema with all 5 tables + indexes + seed data (Tasks 2)
- ✅ `emit()` flow: alert record, in_app row, telegram row with skipped_unconfigured / skipped_disabled distinction (Task 3)
- ✅ All daemon routes (Task 4)
- ✅ Wired into server.ts + job hooks via EventLog (Task 5)
- ✅ Browser API client (Task 6)
- ✅ `resolveAlertDestination` helper (Task 7)
- ✅ `useNotifications` hook with surface-specific polling and optimistic actions (Task 8)
- ✅ NotificationBell with badge capped at 99+ (Task 9)
- ✅ NotificationTray with portal, outside-click close, Escape, time-ago (Task 10)
- ✅ /alerts page with 4 tabs: Alerts, Delivery Log, Channels, Preferences (Task 11)
- ✅ TopBar bell, LeftRail nav item, App.jsx route, DaemonOfflineBanner emitters (Task 12)
- ✅ Phase 2 items (quiet hours, email, SSE, retry, archival) are excluded
- ✅ `daemon_offline` emitter fires on state transition only, not on repeated renders
- ✅ Skipped delivery reasons distinguish `skipped_unconfigured` vs `skipped_disabled`

**Type consistency check:**
- `resolveAlertDestination(alert)` — uses `alert.id`, `alert.sourceType`, `alert.sourceId` ✅ consistent with `NotificationAlert` type
- `useNotifications` returns `alerts` (array of `NotificationAlert`) — used correctly in Bell, Tray, and Alerts page ✅
- `api.markRead(id)` / `api.markAllRead()` — match route `PATCH /alerts/:id/read` and `POST /alerts/read-all` ✅
- `svc.emit()` is async, `svc.getPolicy()` is sync — correctly awaited/called in routes ✅

**EventLog hook note:**
Task 5 Step 3 patches `eventLog.emit` — verify the actual method name in `daemon/src/logging/eventLog.ts` before applying. If it differs, use the correct name.
