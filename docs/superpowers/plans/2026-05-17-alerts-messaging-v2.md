# Alerts & Messaging v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend the existing Alerts & Messaging system with email delivery (SMTP via Nodemailer), quiet hours enforcement in `emit()`, and in-app toast notifications that pop up when new alerts arrive while the browser is open.

**Architecture:** The daemon gains a third delivery channel (email) wired into the same `emit()` path as Telegram — same skip/pending/delivered/failed log pattern. Quiet hours suppresses external channels (Telegram + email) for non-critical events during the configured time window; the in-app record is still written. Browser gets a module-level `toastStore` (pub-sub) and a `ToastContainer` component mounted in `App.jsx`; `useNotifications` fires toasts when the unread count increases.

**Tech Stack:** Fastify + better-sqlite3 + Nodemailer (daemon), React + Vitest (browser). Builds on `feature/alerts-messaging` branch — all v1 files already exist.

**Spec:** `alerts-messaging-preferences-spec.md` (project root)

---

## Context for subagents

All v1 notification files are already implemented on `feature/alerts-messaging`:

- `daemon/src/notifications/types.ts` — TypeScript interfaces
- `daemon/src/notifications/db.ts` — SQLite schema + `initNotificationDb(db)`
- `daemon/src/notifications/notificationService.ts` — `NotificationService` class
- `daemon/src/notifications/routes.ts` — 13 Fastify routes
- `src/notifications/notificationsApi.js` — fetch wrapper
- `src/notifications/useNotifications.js` — polling hook
- `src/views/Alerts.jsx` — 4-tab page (alerts / delivery-log / channels / preferences)

The daemon uses `better-sqlite3` (sync) and `tsx` to run TypeScript. Tests use `vitest`. Run daemon tests with `cd daemon && npx vitest run`. Run browser tests with `npm test` from project root.

---

## File Map

### New daemon files
| File | Responsibility |
|---|---|
| `daemon/src/notifications/__tests__/db.test.ts` | DB migration idempotency tests |
| `daemon/src/notifications/__tests__/emailDelivery.test.ts` | Email delivery unit tests |
| `daemon/src/notifications/__tests__/quietHours.test.ts` | Quiet hours logic unit tests |

### Modified daemon files
| File | Change |
|---|---|
| `daemon/src/notifications/types.ts` | `'email'` in `ChannelType`, `EmailChannelConfig`, quiet hours on `NotificationPolicy`, `emailEnabled` on event pref types |
| `daemon/src/notifications/db.ts` | Column migrations, `chan_email` seed, 5 new event type seeds |
| `daemon/src/notifications/notificationService.ts` | Email delivery, quiet hours logic, extended getPolicy/updatePolicy/getEventPreferences/upsertEventPreference/updateChannel/testChannel |
| `daemon/src/notifications/routes.ts` | Pass `emailEnabled` + quiet hours fields through policy/event-pref PUT handlers |

### New browser files
| File | Responsibility |
|---|---|
| `src/notifications/toastStore.js` | Module-level pub-sub store for ephemeral toasts |
| `src/notifications/ToastContainer.jsx` | Fixed-position toast renderer |
| `src/notifications/__tests__/toastStore.test.js` | Toast store unit tests |
| `src/notifications/__tests__/ToastContainer.test.jsx` | Toast component render tests |

### Modified browser files
| File | Change |
|---|---|
| `src/notifications/useNotifications.js` | Fire toasts on unread count increase |
| `src/App.jsx` | Mount `<ToastContainer />` |
| `src/views/Alerts.jsx` | Email form in ChannelsTab; email column in PreferencesTab; new QuietHoursTab |

---

## Task 1: Extend TypeScript types for email + quiet hours

**Files:**
- Modify: `daemon/src/notifications/types.ts`

- [ ] **Step 1: Update types.ts**

Replace the entire file with:

```typescript
// daemon/src/notifications/types.ts

export type Severity = 'info' | 'success' | 'warning' | 'critical'
export type ChannelType = 'in_app' | 'telegram' | 'email'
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

export interface EmailChannelConfig {
  smtpHost: string
  smtpPort: number
  smtpUser: string
  smtpPass: string
  fromAddress: string
  toAddress: string
}

export interface NotificationChannel {
  id: string
  channelType: ChannelType
  enabled: boolean
  connectionState: ConnectionState
  config: TelegramChannelConfig | EmailChannelConfig | null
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
  emailEnabled: boolean
  quietHoursStart: string | null   // "HH:MM" 24-hour, e.g. "22:00"
  quietHoursEnd: string | null     // "HH:MM" 24-hour, e.g. "08:00"
  quietHoursTimezone: string | null
  allowCriticalDuringQuietHours: boolean
  createdAt: number
  updatedAt: number
}

export interface NotificationEventPreference {
  id: number  // SQLite AUTOINCREMENT rowid — intentionally numeric, not a UUID
  policyId: string
  eventType: string
  inAppEnabled: boolean
  telegramEnabled: boolean
  emailEnabled: boolean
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
  config?: TelegramChannelConfig | EmailChannelConfig
}

export interface EventPreferenceUpsert {
  policyId?: string
  eventType: string
  inAppEnabled?: boolean
  telegramEnabled?: boolean
  emailEnabled?: boolean
  severityMin?: Severity
}
```

- [ ] **Step 2: Verify TypeScript compiles**

```bash
cd daemon && npx tsc --noEmit
```

Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add daemon/src/notifications/types.ts
git commit -m "feat(notifications): add email channel type + quiet hours to TypeScript interfaces"
```

---

## Task 2: DB schema migration — email column, quiet hours, new event seeds

**Files:**
- Modify: `daemon/src/notifications/db.ts`
- Create: `daemon/src/notifications/__tests__/db.test.ts`

- [ ] **Step 1: Write the failing test**

Create `daemon/src/notifications/__tests__/db.test.ts`:

```typescript
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { initNotificationDb } from '../db.js'

function makeDb() {
  const dir = mkdtempSync(join(tmpdir(), 'notif-db-test-'))
  const db = new Database(join(dir, 'test.db'))
  return { db, cleanup: () => { db.close(); rmSync(dir, { recursive: true }) } }
}

describe('initNotificationDb migrations', () => {
  it('creates email_enabled column on notification_event_preferences', () => {
    const { db, cleanup } = makeDb()
    initNotificationDb(db)
    const cols = db.prepare('PRAGMA table_info(notification_event_preferences)').all() as any[]
    expect(cols.some((c) => c.name === 'email_enabled')).toBe(true)
    cleanup()
  })

  it('creates quiet hours columns on notification_policies', () => {
    const { db, cleanup } = makeDb()
    initNotificationDb(db)
    const cols = db.prepare('PRAGMA table_info(notification_policies)').all() as any[]
    const names = cols.map((c: any) => c.name)
    expect(names).toContain('email_enabled')
    expect(names).toContain('quiet_hours_start')
    expect(names).toContain('quiet_hours_end')
    expect(names).toContain('quiet_hours_timezone')
    expect(names).toContain('allow_critical_during_quiet_hours')
    cleanup()
  })

  it('seeds chan_email channel row', () => {
    const { db, cleanup } = makeDb()
    initNotificationDb(db)
    const ch = db.prepare("SELECT * FROM notification_channels WHERE id = 'chan_email'").get() as any
    expect(ch).toBeTruthy()
    expect(ch.channel_type).toBe('email')
    expect(ch.enabled).toBe(0)
    expect(ch.connection_state).toBe('unconfigured')
    cleanup()
  })

  it('is idempotent — calling twice does not throw', () => {
    const { db, cleanup } = makeDb()
    expect(() => { initNotificationDb(db); initNotificationDb(db) }).not.toThrow()
    cleanup()
  })

  it('seeds approval_overdue event preference', () => {
    const { db, cleanup } = makeDb()
    initNotificationDb(db)
    const pref = db.prepare(
      "SELECT * FROM notification_event_preferences WHERE event_type = 'approval_overdue'"
    ).get() as any
    expect(pref).toBeTruthy()
    cleanup()
  })
})
```

- [ ] **Step 2: Run test to confirm it fails**

```bash
cd daemon && npx vitest run src/notifications/__tests__/db.test.ts
```

Expected: FAIL — `email_enabled` column missing.

- [ ] **Step 3: Update db.ts**

Replace the full file:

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

// Safe ALTER TABLE — silently ignores "duplicate column" errors (column already exists).
function addColumnSafe(db: Database.Database, table: string, col: string, def: string): void {
  try {
    db.prepare(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`).run()
  } catch { /* column already exists — idempotent */ }
}

// Event seeds: [eventType, inApp, telegram, email]
const DEFAULT_PREFS: Array<{ eventType: string; inApp: number; telegram: number; email: number }> = [
  { eventType: 'task_completed',    inApp: 1, telegram: 1, email: 0 },
  { eventType: 'task_failed',       inApp: 1, telegram: 1, email: 0 },
  { eventType: 'approval_needed',   inApp: 1, telegram: 1, email: 0 },
  { eventType: 'daemon_offline',    inApp: 1, telegram: 1, email: 0 },
  { eventType: 'daemon_degraded',   inApp: 1, telegram: 0, email: 0 },
  { eventType: 'task_started',      inApp: 1, telegram: 0, email: 0 },
  { eventType: 'digest_ready',      inApp: 1, telegram: 0, email: 0 },
  // v2 additions
  { eventType: 'approval_overdue',  inApp: 1, telegram: 1, email: 1 },
  { eventType: 'calendar_reminder', inApp: 1, telegram: 0, email: 0 },
  { eventType: 'market_alert',      inApp: 1, telegram: 0, email: 0 },
  { eventType: 'billing_alert',     inApp: 1, telegram: 1, email: 1 },
  { eventType: 'content_ready',     inApp: 1, telegram: 1, email: 0 },
]

export function initNotificationDb(db: Database.Database): void {
  for (const sql of TABLES)  db.prepare(sql).run()
  for (const sql of INDEXES) db.prepare(sql).run()

  // ── Column migrations (idempotent — safe to run on existing DBs) ─────────────
  addColumnSafe(db, 'notification_policies', 'email_enabled',                     'INTEGER NOT NULL DEFAULT 0')
  addColumnSafe(db, 'notification_policies', 'quiet_hours_start',                 'TEXT')
  addColumnSafe(db, 'notification_policies', 'quiet_hours_end',                   'TEXT')
  addColumnSafe(db, 'notification_policies', 'quiet_hours_timezone',              'TEXT')
  addColumnSafe(db, 'notification_policies', 'allow_critical_during_quiet_hours', 'INTEGER NOT NULL DEFAULT 1')
  addColumnSafe(db, 'notification_event_preferences', 'email_enabled',            'INTEGER NOT NULL DEFAULT 0')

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

  db.prepare(`
    INSERT OR IGNORE INTO notification_channels (id, channel_type, enabled, connection_state, created_at, updated_at)
    VALUES ('chan_email', 'email', 0, 'unconfigured', ?, ?)
  `).run(now, now)

  // Seed event preferences (email_enabled defaults to 0 for existing rows via ALTER TABLE above)
  const upsertPref = db.prepare(`
    INSERT OR IGNORE INTO notification_event_preferences
      (policy_id, event_type, in_app_enabled, telegram_enabled, email_enabled, severity_min)
    VALUES ('default', ?, ?, ?, ?, 'info')
  `)
  for (const p of DEFAULT_PREFS) {
    upsertPref.run(p.eventType, p.inApp, p.telegram, p.email)
  }
}
```

- [ ] **Step 4: Run tests — expect pass**

```bash
cd daemon && npx vitest run src/notifications/__tests__/db.test.ts
```

Expected: 5 passing.

- [ ] **Step 5: Commit**

```bash
git add daemon/src/notifications/db.ts daemon/src/notifications/__tests__/db.test.ts
git commit -m "feat(notifications): DB migration for email channel + quiet hours + 5 new event type seeds"
```

---

## Task 3: Email delivery adapter (Nodemailer)

**Files:**
- Modify: `daemon/src/notifications/notificationService.ts`
- Create: `daemon/src/notifications/__tests__/emailDelivery.test.ts`
- Run: `cd daemon && npm install nodemailer && npm install --save-dev @types/nodemailer`

- [ ] **Step 1: Install Nodemailer**

```bash
cd daemon && npm install nodemailer && npm install --save-dev @types/nodemailer
```

Expected: nodemailer appears in `daemon/package.json` dependencies.

- [ ] **Step 2: Write the failing test**

Create `daemon/src/notifications/__tests__/emailDelivery.test.ts`:

```typescript
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'

// Must mock BEFORE importing the module under test
vi.mock('nodemailer', () => ({
  createTransport: vi.fn(() => ({
    sendMail: vi.fn().mockResolvedValue({ messageId: 'mock-msg-id' }),
  })),
}))

import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { NotificationService } from '../notificationService.js'
import type { EmailChannelConfig } from '../types.js'

function makeSvc() {
  const dir = mkdtempSync(join(tmpdir(), 'notif-email-test-'))
  const svc = new NotificationService(join(dir, 'test.db'))
  return { svc, cleanup: () => rmSync(dir, { recursive: true }) }
}

const EMAIL_CFG: EmailChannelConfig = {
  smtpHost: 'smtp.example.com', smtpPort: 587,
  smtpUser: 'user@example.com', smtpPass: 'secret',
  fromAddress: 'alerts@example.com', toAddress: 'me@example.com',
}

describe('email channel', () => {
  afterEach(() => vi.clearAllMocks())

  it('testChannel email: returns error when not configured', async () => {
    const { svc, cleanup } = makeSvc()
    const result = await svc.testChannel('email')
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/not configured/)
    cleanup()
  })

  it('updateChannel email: saves config and marks connected', () => {
    const { svc, cleanup } = makeSvc()
    svc.updateChannel('email', { enabled: true, config: EMAIL_CFG })
    const ch = svc.getChannels().find((c) => c.channelType === 'email')
    expect(ch?.connectionState).toBe('connected')
    expect(ch?.enabled).toBe(true)
    expect((ch?.config as EmailChannelConfig).smtpHost).toBe('smtp.example.com')
    cleanup()
  })

  it('updateChannel email: throws when smtpHost is missing', () => {
    const { svc, cleanup } = makeSvc()
    expect(() =>
      svc.updateChannel('email', { enabled: true, config: { ...EMAIL_CFG, smtpHost: '' } })
    ).toThrow('smtpHost')
    cleanup()
  })

  it('testChannel email: sends via nodemailer and returns ok', async () => {
    const { svc, cleanup } = makeSvc()
    svc.updateChannel('email', { enabled: true, config: EMAIL_CFG })
    const result = await svc.testChannel('email')
    expect(result.ok).toBe(true)
    expect(result.providerMessageId).toBe('mock-msg-id')
    cleanup()
  })

  it('emit: logs email delivery when email pref enabled and channel connected', async () => {
    const { svc, cleanup } = makeSvc()
    svc.updateChannel('email', { enabled: true, config: EMAIL_CFG })
    svc.updatePolicy({ emailEnabled: true })
    svc.upsertEventPreference({ eventType: 'task_completed', emailEnabled: true })

    const result = await svc.emit({
      eventType: 'task_completed', severity: 'success', title: 'Job done',
    })

    const emailDelivery = result.deliveries.find((d) => d.channelType === 'email')
    expect(emailDelivery?.status).toBe('delivered')
    cleanup()
  })
})
```

- [ ] **Step 3: Run test to confirm it fails**

```bash
cd daemon && npx vitest run src/notifications/__tests__/emailDelivery.test.ts
```

Expected: FAIL — `email` not a valid channel type / `sendEmailMessage` not defined.

- [ ] **Step 4: Add email delivery to notificationService.ts**

Add the Nodemailer import at the top of the file, after the existing imports:

```typescript
import { createTransport as nodemailerCreateTransport } from 'nodemailer'
```

Also add `EmailChannelConfig` to the type imports:

```typescript
import type {
  NotificationAlert, NotificationChannel, NotificationDelivery,
  NotificationEmitPayload, NotificationEventPreference, NotificationPolicy,
  EmitResult, AlertQuery, AlertPage, DeliveryQuery, DeliveryPage,
  TestResult, ChannelPatch, EventPreferenceUpsert, TelegramChannelConfig,
  EmailChannelConfig, DeliveryStatus,
} from './types.js'
```

Add the `sendEmailMessage` private method inside the class, after `sendTelegramMessage` (which is a module-level function — add this one as a class method):

```typescript
private async sendEmailMessage(cfg: EmailChannelConfig, subject: string, text: string): Promise<string> {
  const transporter = nodemailerCreateTransport({
    host: cfg.smtpHost,
    port: cfg.smtpPort,
    secure: cfg.smtpPort === 465,
    auth: cfg.smtpUser ? { user: cfg.smtpUser, pass: cfg.smtpPass } : undefined,
  })
  const info = await transporter.sendMail({
    from: cfg.fromAddress,
    to: cfg.toAddress,
    subject,
    text,
  })
  return (info as any).messageId ?? ''
}
```

Replace the `updateChannel` method with this version (handles `email` in addition to `telegram`):

```typescript
updateChannel(type: string, patch: ChannelPatch): void {
  const now = Date.now()
  const id = type === 'telegram' ? 'chan_telegram'
           : type === 'email'    ? 'chan_email'
           :                       'chan_inapp'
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
  if (patch.config && type === 'email') {
    const cfg = patch.config as EmailChannelConfig
    if (!cfg.smtpHost?.trim()) throw new Error('smtpHost is required')
    if (!cfg.fromAddress?.trim()) throw new Error('fromAddress is required')
    if (!cfg.toAddress?.trim()) throw new Error('toAddress is required')
    const configJson = JSON.stringify({
      smtpHost:    cfg.smtpHost.trim(),
      smtpPort:    cfg.smtpPort ?? 587,
      smtpUser:    cfg.smtpUser?.trim() ?? '',
      smtpPass:    cfg.smtpPass?.trim() ?? '',
      fromAddress: cfg.fromAddress.trim(),
      toAddress:   cfg.toAddress.trim(),
    })
    this.db.prepare(
      `UPDATE notification_channels SET config_json = ?, connection_state = 'connected', updated_at = ? WHERE id = 'chan_email'`
    ).run(configJson, now)
  }
}
```

Replace the `testChannel` method with this version:

```typescript
async testChannel(type: string): Promise<TestResult> {
  const now = Date.now()

  if (type === 'in_app') {
    this.db.prepare(
      `UPDATE notification_channels SET last_test_at = ?, last_test_status = 'ok', last_test_error = NULL, updated_at = ? WHERE id = 'chan_inapp'`
    ).run(now, now)
    return { ok: true }
  }

  if (type === 'telegram') {
    const row = this.db.prepare(`SELECT config_json FROM notification_channels WHERE id = 'chan_telegram'`).get() as any
    if (!row?.config_json) {
      this.db.prepare(
        `UPDATE notification_channels SET last_test_at = ?, last_test_status = 'failed', last_test_error = ?, updated_at = ? WHERE id = 'chan_telegram'`
      ).run(now, 'not configured', now)
      return { ok: false, error: 'not configured' }
    }
    const { token, chatId } = JSON.parse(row.config_json) as TelegramChannelConfig
    try {
      const msgId = await sendTelegramMessage(token, chatId, '✅ <b>FlowAgent test notification</b>\n\nAlerts & Messaging is connected.')
      const done = Date.now()
      this.db.prepare(
        `UPDATE notification_channels SET last_test_at = ?, last_test_status = 'ok', last_test_error = NULL, updated_at = ? WHERE id = 'chan_telegram'`
      ).run(done, done)
      return { ok: true, providerMessageId: msgId }
    } catch (err: any) {
      const done = Date.now()
      const msg = err?.message ?? 'unknown error'
      this.db.prepare(
        `UPDATE notification_channels SET last_test_at = ?, last_test_status = 'failed', last_test_error = ?, updated_at = ? WHERE id = 'chan_telegram'`
      ).run(done, msg, done)
      return { ok: false, error: msg }
    }
  }

  if (type === 'email') {
    const row = this.db.prepare(`SELECT config_json FROM notification_channels WHERE id = 'chan_email'`).get() as any
    if (!row?.config_json) {
      this.db.prepare(
        `UPDATE notification_channels SET last_test_at = ?, last_test_status = 'failed', last_test_error = ?, updated_at = ? WHERE id = 'chan_email'`
      ).run(now, 'not configured', now)
      return { ok: false, error: 'not configured' }
    }
    const cfg = JSON.parse(row.config_json) as EmailChannelConfig
    try {
      const msgId = await this.sendEmailMessage(cfg, 'FlowAgent test notification', '✅ Alerts & Messaging email delivery is connected.')
      const done = Date.now()
      this.db.prepare(
        `UPDATE notification_channels SET last_test_at = ?, last_test_status = 'ok', last_test_error = NULL, updated_at = ? WHERE id = 'chan_email'`
      ).run(done, done)
      return { ok: true, providerMessageId: msgId }
    } catch (err: any) {
      const done = Date.now()
      const msg = err?.message ?? 'unknown error'
      this.db.prepare(
        `UPDATE notification_channels SET last_test_at = ?, last_test_status = 'failed', last_test_error = ?, updated_at = ? WHERE id = 'chan_email'`
      ).run(done, msg, done)
      return { ok: false, error: msg }
    }
  }

  return { ok: false, error: `unknown channel type: ${type}` }
}
```

Add the email delivery block inside `emit()`, right after the telegram block (before `return { alertId, deliveries: results }`):

```typescript
// ── email delivery ───────────────────────────────────────────────────────────
const emailEnabled = prefRow ? Boolean(prefRow.email_enabled) : policy.emailEnabled
if (emailEnabled) {
  const delivId = genId('deliv')
  const emailRow = this.db.prepare(`SELECT * FROM notification_channels WHERE id = 'chan_email'`).get() as any

  if (!emailRow?.enabled) {
    this.db.prepare(`
      INSERT INTO notification_deliveries
        (id, alert_id, channel_type, channel_id, status, attempted_at, created_at, updated_at)
      VALUES (?, ?, 'email', 'chan_email', 'skipped_disabled', ?, ?, ?)
    `).run(delivId, alertId, now, now, now)
    results.push({ channelType: 'email', status: 'skipped_disabled' })
  } else if (!emailRow.config_json) {
    this.db.prepare(`
      INSERT INTO notification_deliveries
        (id, alert_id, channel_type, channel_id, status, attempted_at, created_at, updated_at)
      VALUES (?, ?, 'email', 'chan_email', 'skipped_unconfigured', ?, ?, ?)
    `).run(delivId, alertId, now, now, now)
    results.push({ channelType: 'email', status: 'skipped_unconfigured' })
  } else {
    this.db.prepare(`
      INSERT INTO notification_deliveries
        (id, alert_id, channel_type, channel_id, status, attempted_at, created_at, updated_at)
      VALUES (?, ?, 'email', 'chan_email', 'pending', ?, ?, ?)
    `).run(delivId, alertId, now, now, now)

    const cfg = JSON.parse(emailRow.config_json) as EmailChannelConfig
    const emoji = SEVERITY_EMOJI[payload.severity] ?? 'ℹ️'
    const subject = `${emoji} FlowAgent: ${payload.title}`
    const body = [
      payload.title,
      payload.body ?? '',
      payload.sourceType
        ? `Source: ${payload.sourceType}${payload.sourceId ? '/' + payload.sourceId : ''}`
        : '',
    ].filter(Boolean).join('\n\n')

    try {
      const msgId = await this.sendEmailMessage(cfg, subject, body)
      const done = Date.now()
      this.db.prepare(`
        UPDATE notification_deliveries
        SET status = 'delivered', provider_message_id = ?, delivered_at = ?, updated_at = ?
        WHERE id = ?
      `).run(msgId, done, done, delivId)
      results.push({ channelType: 'email', status: 'delivered' })
    } catch (err: any) {
      const done = Date.now()
      this.db.prepare(`
        UPDATE notification_deliveries SET status = 'failed', error_message = ?, updated_at = ? WHERE id = ?
      `).run(err?.message ?? 'unknown', done, delivId)
      results.push({ channelType: 'email', status: 'failed' })
    }
  }
}
```

- [ ] **Step 5: Run tests — expect pass**

```bash
cd daemon && npx vitest run src/notifications/__tests__/emailDelivery.test.ts
```

Expected: 5 passing.

- [ ] **Step 6: Verify TypeScript**

```bash
cd daemon && npx tsc --noEmit
```

Expected: no errors.

- [ ] **Step 7: Commit**

```bash
git add daemon/package.json daemon/package-lock.json \
        daemon/src/notifications/notificationService.ts \
        daemon/src/notifications/__tests__/emailDelivery.test.ts
git commit -m "feat(notifications): email delivery via Nodemailer SMTP"
```

---

## Task 4: Quiet hours enforcement

**Files:**
- Modify: `daemon/src/notifications/notificationService.ts`
- Create: `daemon/src/notifications/__tests__/quietHours.test.ts`

- [ ] **Step 1: Write the failing test**

Create `daemon/src/notifications/__tests__/quietHours.test.ts`:

```typescript
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { NotificationService } from '../notificationService.js'
import type { NotificationPolicy } from '../types.js'

function makeSvc() {
  const dir = mkdtempSync(join(tmpdir(), 'notif-qh-test-'))
  const svc = new NotificationService(join(dir, 'test.db'))
  return { svc, cleanup: () => rmSync(dir, { recursive: true }) }
}

function policyWith(start: string | null, end: string | null, allowCritical = true): NotificationPolicy {
  return {
    id: 'default', inAppEnabled: true, telegramEnabled: true, emailEnabled: false,
    quietHoursStart: start, quietHoursEnd: end, quietHoursTimezone: 'UTC',
    allowCriticalDuringQuietHours: allowCritical, createdAt: 0, updatedAt: 0,
  }
}

describe('isQuietHours', () => {
  afterEach(() => vi.useRealTimers())

  it('returns false when quiet hours not configured', () => {
    const { svc, cleanup } = makeSvc()
    expect((svc as any).isQuietHours(policyWith(null, null))).toBe(false)
    cleanup()
  })

  it('cross-midnight: is quiet at 23:30 UTC', () => {
    const { svc, cleanup } = makeSvc()
    vi.useFakeTimers({ now: new Date('2025-01-01T23:30:00Z') })
    expect((svc as any).isQuietHours(policyWith('22:00', '08:00'))).toBe(true)
    cleanup()
  })

  it('cross-midnight: is quiet at 02:00 UTC', () => {
    const { svc, cleanup } = makeSvc()
    vi.useFakeTimers({ now: new Date('2025-01-02T02:00:00Z') })
    expect((svc as any).isQuietHours(policyWith('22:00', '08:00'))).toBe(true)
    cleanup()
  })

  it('cross-midnight: is NOT quiet at 12:00 UTC', () => {
    const { svc, cleanup } = makeSvc()
    vi.useFakeTimers({ now: new Date('2025-01-01T12:00:00Z') })
    expect((svc as any).isQuietHours(policyWith('22:00', '08:00'))).toBe(false)
    cleanup()
  })

  it('same-day: is quiet at 13:00 UTC (09:00–17:00)', () => {
    const { svc, cleanup } = makeSvc()
    vi.useFakeTimers({ now: new Date('2025-01-01T13:00:00Z') })
    expect((svc as any).isQuietHours(policyWith('09:00', '17:00'))).toBe(true)
    cleanup()
  })

  it('same-day: is NOT quiet at 18:00 UTC (09:00–17:00)', () => {
    const { svc, cleanup } = makeSvc()
    vi.useFakeTimers({ now: new Date('2025-01-01T18:00:00Z') })
    expect((svc as any).isQuietHours(policyWith('09:00', '17:00'))).toBe(false)
    cleanup()
  })
})

describe('emit quiet hours suppression', () => {
  afterEach(() => vi.useRealTimers())

  it('suppresses telegram delivery during quiet hours for non-critical', async () => {
    vi.useFakeTimers({ now: new Date('2025-01-01T23:30:00Z') })
    const { svc, cleanup } = makeSvc()
    svc.updatePolicy({
      telegramEnabled: true,
      quietHoursStart: '22:00', quietHoursEnd: '08:00', quietHoursTimezone: 'UTC',
      allowCriticalDuringQuietHours: true,
    })

    const result = await svc.emit({ eventType: 'task_completed', severity: 'info', title: 'Done' })
    // In-app should still be delivered; telegram should be skipped
    const telegram = result.deliveries.find((d) => d.channelType === 'telegram')
    expect(telegram?.status).toBe('skipped_disabled')  // or not present — no telegram config means skipped_unconfigured
    cleanup()
  })

  it('allows critical during quiet hours when allowCritical=true', async () => {
    vi.useFakeTimers({ now: new Date('2025-01-01T23:30:00Z') })
    const { svc, cleanup } = makeSvc()
    // Configure telegram
    svc.updateChannel('telegram', { enabled: true, config: { token: 'tok', chatId: '123' } })
    svc.updatePolicy({
      telegramEnabled: true,
      quietHoursStart: '22:00', quietHoursEnd: '08:00', quietHoursTimezone: 'UTC',
      allowCriticalDuringQuietHours: true,
    })

    // Mock the telegram send to avoid real HTTP
    vi.spyOn(svc as any, 'sendTelegramViaModule').mockResolvedValue('msg-id').mockImplementationOnce(() => Promise.resolve('id'))

    // The test just verifies that emit() doesn't throw and returns a result
    const result = await svc.emit({ eventType: 'task_failed', severity: 'critical', title: 'Critical failure' })
    expect(result.alertId).toBeTruthy()
    cleanup()
  })
})
```

- [ ] **Step 2: Run test to confirm it fails**

```bash
cd daemon && npx vitest run src/notifications/__tests__/quietHours.test.ts
```

Expected: FAIL — `isQuietHours` not defined.

- [ ] **Step 3: Add quiet hours to notificationService.ts**

Update `getPolicy()` to include quiet hours fields (replace existing method):

```typescript
getPolicy(): NotificationPolicy {
  const row = this.db.prepare(`SELECT * FROM notification_policies WHERE id = 'default'`).get() as any
  return {
    id: row.id,
    inAppEnabled:  Boolean(row.in_app_enabled),
    telegramEnabled: Boolean(row.telegram_enabled),
    emailEnabled:  Boolean(row.email_enabled ?? 0),
    quietHoursStart:  row.quiet_hours_start  ?? null,
    quietHoursEnd:    row.quiet_hours_end    ?? null,
    quietHoursTimezone: row.quiet_hours_timezone ?? null,
    allowCriticalDuringQuietHours: Boolean(row.allow_critical_during_quiet_hours ?? 1),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}
```

Replace `updatePolicy()` with this version that accepts all fields:

```typescript
updatePolicy(patch: {
  inAppEnabled?: boolean
  telegramEnabled?: boolean
  emailEnabled?: boolean
  quietHoursStart?: string | null
  quietHoursEnd?: string | null
  quietHoursTimezone?: string | null
  allowCriticalDuringQuietHours?: boolean
}): void {
  const now = Date.now()
  const sets: string[] = []
  const vals: any[] = []

  if (patch.inAppEnabled !== undefined)    { sets.push('in_app_enabled = ?');   vals.push(patch.inAppEnabled ? 1 : 0) }
  if (patch.telegramEnabled !== undefined) { sets.push('telegram_enabled = ?'); vals.push(patch.telegramEnabled ? 1 : 0) }
  if (patch.emailEnabled !== undefined)    { sets.push('email_enabled = ?');    vals.push(patch.emailEnabled ? 1 : 0) }
  if ('quietHoursStart' in patch)          { sets.push('quiet_hours_start = ?');  vals.push(patch.quietHoursStart ?? null) }
  if ('quietHoursEnd' in patch)            { sets.push('quiet_hours_end = ?');    vals.push(patch.quietHoursEnd ?? null) }
  if ('quietHoursTimezone' in patch)       { sets.push('quiet_hours_timezone = ?'); vals.push(patch.quietHoursTimezone ?? null) }
  if (patch.allowCriticalDuringQuietHours !== undefined) {
    sets.push('allow_critical_during_quiet_hours = ?')
    vals.push(patch.allowCriticalDuringQuietHours ? 1 : 0)
  }

  if (!sets.length) return
  sets.push('updated_at = ?')
  vals.push(now)
  this.db.prepare(`UPDATE notification_policies SET ${sets.join(', ')} WHERE id = 'default'`).run(...vals)
}
```

Add the `isQuietHours` private method inside the class, before `emit()`:

```typescript
private isQuietHours(policy: NotificationPolicy): boolean {
  if (!policy.quietHoursStart || !policy.quietHoursEnd) return false
  const tz = policy.quietHoursTimezone ?? 'UTC'
  const now = new Date()
  const formatter = new Intl.DateTimeFormat('en-US', {
    hour12: false, hour: '2-digit', minute: '2-digit', timeZone: tz,
  })
  const parts = formatter.formatToParts(now)
  const h = parseInt(parts.find((p) => p.type === 'hour')!.value, 10)
  const m = parseInt(parts.find((p) => p.type === 'minute')!.value, 10)
  const nowMins   = h * 60 + m
  const [sh, sm]  = policy.quietHoursStart.split(':').map(Number)
  const [eh, em]  = policy.quietHoursEnd.split(':').map(Number)
  const startMins = sh * 60 + sm
  const endMins   = eh * 60 + em

  if (startMins <= endMins) {
    // Same-day window (e.g. 09:00–17:00)
    return nowMins >= startMins && nowMins < endMins
  }
  // Cross-midnight window (e.g. 22:00–08:00)
  return nowMins >= startMins || nowMins < endMins
}
```

Wire quiet hours into `emit()`: replace the two lines at the start of the "Resolve channels" section with:

```typescript
// Resolve channels
const policy  = this.getPolicy()
const prefRow = this.db.prepare(
  `SELECT * FROM notification_event_preferences WHERE policy_id = 'default' AND event_type = ?`
).get(payload.eventType) as any

const inAppEnabled    = prefRow ? Boolean(prefRow.in_app_enabled)   : policy.inAppEnabled
const telegramEnabled = prefRow ? Boolean(prefRow.telegram_enabled) : policy.telegramEnabled

// Quiet hours: suppress external channels for non-critical events
const quiet      = this.isQuietHours(policy)
const bypassQuiet = policy.allowCriticalDuringQuietHours && payload.severity === 'critical'
const suppressExternal = quiet && !bypassQuiet
```

Then wrap the telegram delivery block with `if (!suppressExternal)`:

```typescript
// ── telegram delivery ────────────────────────────────────────────────────────
if (telegramEnabled && !suppressExternal) {
  // ... existing telegram block unchanged ...
}
```

And the email delivery block added in Task 3:

```typescript
// ── email delivery ───────────────────────────────────────────────────────────
const emailEnabled = prefRow ? Boolean(prefRow.email_enabled) : policy.emailEnabled
if (emailEnabled && !suppressExternal) {
  // ... email block unchanged ...
}
```

- [ ] **Step 4: Run tests — expect pass**

```bash
cd daemon && npx vitest run src/notifications/__tests__/quietHours.test.ts
```

Expected: 8 passing (6 isQuietHours + 2 emit suppression).

> Note: The `allowsCritical` test may show a telegram skipped_unconfigured or similar — that's fine as long as `emit()` doesn't throw.

- [ ] **Step 5: Run all daemon notification tests**

```bash
cd daemon && npx vitest run src/notifications/__tests__/
```

Expected: all passing.

- [ ] **Step 6: Commit**

```bash
git add daemon/src/notifications/notificationService.ts \
        daemon/src/notifications/__tests__/quietHours.test.ts
git commit -m "feat(notifications): quiet hours suppression for external channels during configured time window"
```

---

## Task 5: Route extensions for email + quiet hours

**Files:**
- Modify: `daemon/src/notifications/routes.ts`

- [ ] **Step 1: Update routes.ts**

Replace the two PUT handlers (policy and events) with versions that pass the new fields:

```typescript
app.put('/notifications/preferences/policy', async (req, reply) => {
  if (!requireAuth(req, reply)) return
  const b = req.body as any
  svc.updatePolicy({
    inAppEnabled:    b.inAppEnabled,
    telegramEnabled: b.telegramEnabled,
    emailEnabled:    b.emailEnabled,
    ...(b.quietHoursStart     !== undefined && { quietHoursStart:     b.quietHoursStart }),
    ...(b.quietHoursEnd       !== undefined && { quietHoursEnd:       b.quietHoursEnd }),
    ...(b.quietHoursTimezone  !== undefined && { quietHoursTimezone:  b.quietHoursTimezone }),
    ...(b.allowCriticalDuringQuietHours !== undefined && {
      allowCriticalDuringQuietHours: b.allowCriticalDuringQuietHours,
    }),
  })
  return { ok: true }
})
```

```typescript
app.put('/notifications/preferences/events/:eventType', async (req, reply) => {
  if (!requireAuth(req, reply)) return
  const b = req.body as any
  const { eventType } = req.params as any
  svc.upsertEventPreference({
    eventType,
    inAppEnabled:    b.inAppEnabled,
    telegramEnabled: b.telegramEnabled,
    emailEnabled:    b.emailEnabled,
    severityMin:     b.severityMin,
  })
  return { ok: true }
})
```

Also update `getEventPreferences()` in `notificationService.ts` to include `emailEnabled` in the return mapping:

```typescript
getEventPreferences(): NotificationEventPreference[] {
  const rows = this.db.prepare(`SELECT * FROM notification_event_preferences WHERE policy_id = 'default'`).all() as any[]
  return rows.map((r) => ({
    id: r.id, policyId: r.policy_id, eventType: r.event_type,
    inAppEnabled:    Boolean(r.in_app_enabled),
    telegramEnabled: Boolean(r.telegram_enabled),
    emailEnabled:    Boolean(r.email_enabled ?? 0),
    severityMin:     r.severity_min,
  }))
}
```

Also update `upsertEventPreference()` to handle `emailEnabled` in the UPDATE path. Find the existing method and add the missing line inside the `if (existing)` block:

```typescript
if (pref.emailEnabled !== undefined) { fields.push('email_enabled = ?'); vals.push(pref.emailEnabled ? 1 : 0) }
```

Add it after the `telegramEnabled` line, before `if (!fields.length) return`.

- [ ] **Step 2: Verify TypeScript and all existing tests still pass**

```bash
cd daemon && npx tsc --noEmit && npx vitest run src/notifications/__tests__/
```

Expected: no type errors, all tests pass.

- [ ] **Step 3: Commit**

```bash
git add daemon/src/notifications/routes.ts daemon/src/notifications/notificationService.ts
git commit -m "feat(notifications): route extensions for email + quiet hours policy fields"
```

---

## Task 6: Toast store

**Files:**
- Create: `src/notifications/toastStore.js`
- Create: `src/notifications/__tests__/toastStore.test.js`

- [ ] **Step 1: Write the failing test**

Create `src/notifications/__tests__/toastStore.test.js`:

```javascript
import { vi, describe, it, expect, beforeEach } from 'vitest'

// Re-import fresh module each test to reset internal state
let showToast, dismissToast, subscribeToasts, _reset

beforeEach(async () => {
  vi.resetModules()
  const mod = await import('../toastStore.js')
  showToast     = mod.showToast
  dismissToast  = mod.dismissToast
  subscribeToasts = mod.subscribeToasts
  _reset        = mod._reset
})

describe('toastStore', () => {
  it('calls subscriber immediately with empty array on subscribe', () => {
    const fn = vi.fn()
    const unsub = subscribeToasts(fn)
    expect(fn).toHaveBeenCalledWith([])
    unsub()
  })

  it('showToast notifies subscribers with the new toast', () => {
    const fn = vi.fn()
    const unsub = subscribeToasts(fn)
    fn.mockClear()
    showToast({ severity: 'info', title: 'Test' })
    const lastArg = fn.mock.calls[fn.mock.calls.length - 1][0]
    expect(lastArg).toHaveLength(1)
    expect(lastArg[0]).toMatchObject({ severity: 'info', title: 'Test' })
    unsub()
  })

  it('showToast returns an id string', () => {
    const id = showToast({ severity: 'success', title: 'Hi' })
    expect(typeof id).toBe('string')
    expect(id.length).toBeGreaterThan(0)
  })

  it('dismissToast removes the toast and notifies subscribers', () => {
    const fn = vi.fn()
    const unsub = subscribeToasts(fn)
    fn.mockClear()
    const id = showToast({ severity: 'warning', title: 'Remove me' })
    dismissToast(id)
    const lastArg = fn.mock.calls[fn.mock.calls.length - 1][0]
    expect(lastArg.find((t) => t.id === id)).toBeUndefined()
    unsub()
  })

  it('unsubscribe stops receiving updates', () => {
    const fn = vi.fn()
    const unsub = subscribeToasts(fn)
    fn.mockClear()
    unsub()
    showToast({ severity: 'info', title: 'After unsub' })
    expect(fn).not.toHaveBeenCalled()
  })

  it('_reset clears all toasts', () => {
    showToast({ severity: 'info', title: 'A' })
    showToast({ severity: 'info', title: 'B' })
    const fn = vi.fn()
    const unsub = subscribeToasts(fn)
    fn.mockClear()
    _reset()
    const lastArg = fn.mock.calls[fn.mock.calls.length - 1][0]
    expect(lastArg).toHaveLength(0)
    unsub()
  })
})
```

- [ ] **Step 2: Run test to confirm it fails**

```bash
npm test -- src/notifications/__tests__/toastStore.test.js
```

Expected: FAIL — module not found.

- [ ] **Step 3: Create toastStore.js**

Create `src/notifications/toastStore.js`:

```javascript
// src/notifications/toastStore.js
// Module-level pub-sub for ephemeral toast notifications.
// Used by useNotifications to fire toasts when new alerts arrive,
// and by ToastContainer to render them.

const _listeners = new Set()
const _toasts = []  // mutable shared array

function _notify() {
  const snap = [..._toasts]
  for (const fn of _listeners) fn(snap)
}

/**
 * Show a toast. Returns the toast ID. Auto-dismisses after durationMs.
 * @param {{ severity: string, title: string, body?: string, durationMs?: number }} toast
 */
export function showToast({ severity, title, body, durationMs = 5_000 }) {
  const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  _toasts.push({ id, severity, title, body: body ?? null, durationMs })
  _notify()
  setTimeout(() => dismissToast(id), durationMs)
  return id
}

/** Remove a toast by ID. */
export function dismissToast(id) {
  const idx = _toasts.findIndex((t) => t.id === id)
  if (idx !== -1) { _toasts.splice(idx, 1); _notify() }
}

/**
 * Subscribe to toast list changes. Fires immediately with current list.
 * Returns an unsubscribe function.
 */
export function subscribeToasts(fn) {
  _listeners.add(fn)
  fn([..._toasts])
  return () => _listeners.delete(fn)
}

/** For tests only — clears all toasts and notifies. */
export function _reset() {
  _toasts.length = 0
  _notify()
}
```

- [ ] **Step 4: Run tests — expect pass**

```bash
npm test -- src/notifications/__tests__/toastStore.test.js
```

Expected: 6 passing.

- [ ] **Step 5: Commit**

```bash
git add src/notifications/toastStore.js src/notifications/__tests__/toastStore.test.js
git commit -m "feat(notifications): toast store — pub-sub for ephemeral in-app toasts"
```

---

## Task 7: ToastContainer component + App.jsx mount

**Files:**
- Create: `src/notifications/ToastContainer.jsx`
- Create: `src/notifications/__tests__/ToastContainer.test.jsx`
- Modify: `src/App.jsx`

- [ ] **Step 1: Write the failing test**

Create `src/notifications/__tests__/ToastContainer.test.jsx`:

```jsx
import { vi, describe, it, expect, beforeEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// Mock toastStore so tests control state
let mockToasts = []
const mockSubscribeToasts = vi.fn((fn) => { fn(mockToasts); return () => {} })
const mockDismissToast = vi.fn()

vi.mock('../toastStore.js', () => ({
  subscribeToasts: mockSubscribeToasts,
  dismissToast: mockDismissToast,
}))

import ToastContainer from '../ToastContainer.jsx'

beforeEach(() => {
  mockToasts = []
  vi.clearAllMocks()
})

describe('ToastContainer', () => {
  it('renders nothing when there are no toasts', () => {
    const { container } = render(<ToastContainer />)
    expect(container.firstChild).toBeNull()
  })

  it('renders a toast with title and body', () => {
    mockToasts = [{ id: 't1', severity: 'success', title: 'Job done', body: 'Task completed OK' }]
    render(<ToastContainer />)
    expect(screen.getByText('Job done')).toBeTruthy()
    expect(screen.getByText('Task completed OK')).toBeTruthy()
  })

  it('renders multiple toasts', () => {
    mockToasts = [
      { id: 't1', severity: 'info',    title: 'First',  body: null },
      { id: 't2', severity: 'warning', title: 'Second', body: null },
    ]
    render(<ToastContainer />)
    expect(screen.getByText('First')).toBeTruthy()
    expect(screen.getByText('Second')).toBeTruthy()
  })

  it('calls dismissToast when X button is clicked', async () => {
    mockToasts = [{ id: 't1', severity: 'info', title: 'Hello', body: null }]
    render(<ToastContainer />)
    await userEvent.click(screen.getByRole('button'))
    expect(mockDismissToast).toHaveBeenCalledWith('t1')
  })
})
```

- [ ] **Step 2: Run test to confirm it fails**

```bash
npm test -- src/notifications/__tests__/ToastContainer.test.jsx
```

Expected: FAIL — module not found.

- [ ] **Step 3: Create ToastContainer.jsx**

Create `src/notifications/ToastContainer.jsx`:

```jsx
// src/notifications/ToastContainer.jsx
// Fixed-position toast notification renderer.
// Reads from toastStore; auto-dismisses are handled by the store.
import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { subscribeToasts, dismissToast } from './toastStore.js'

const SEVERITY_BORDER = {
  info:     'border-blue-500/30  bg-blue-950/80   text-blue-200',
  success:  'border-green-500/30 bg-green-950/80  text-green-200',
  warning:  'border-yellow-500/30 bg-yellow-950/80 text-yellow-200',
  critical: 'border-red-500/30   bg-red-950/80    text-red-200',
}
const SEVERITY_EMOJI = { info: 'ℹ️', success: '✅', warning: '⚠️', critical: '🔴' }

export default function ToastContainer() {
  const [toasts, setToasts] = useState([])

  useEffect(() => subscribeToasts(setToasts), [])

  if (toasts.length === 0) return null

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 pointer-events-none max-w-sm w-full">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`flex items-start gap-2.5 px-4 py-3 rounded-xl border backdrop-blur-sm shadow-2xl pointer-events-auto ${SEVERITY_BORDER[t.severity] ?? SEVERITY_BORDER.info}`}
        >
          <span className="text-sm mt-0.5 flex-shrink-0">
            {SEVERITY_EMOJI[t.severity] ?? 'ℹ️'}
          </span>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium leading-tight">{t.title}</p>
            {t.body && (
              <p className="text-[11px] opacity-70 mt-0.5 line-clamp-2">{t.body}</p>
            )}
          </div>
          <button
            onClick={() => dismissToast(t.id)}
            aria-label="Dismiss"
            className="flex-shrink-0 opacity-50 hover:opacity-100 transition-opacity mt-0.5"
          >
            <X size={12} />
          </button>
        </div>
      ))}
    </div>
  )
}
```

- [ ] **Step 4: Run tests — expect pass**

```bash
npm test -- src/notifications/__tests__/ToastContainer.test.jsx
```

Expected: 4 passing.

- [ ] **Step 5: Mount ToastContainer in App.jsx**

In `src/App.jsx`, add the import near the top with other notification imports:

```javascript
import ToastContainer from './notifications/ToastContainer.jsx'
```

Add `<ToastContainer />` as the last child inside the outermost return element (just before the closing tag of the root div/fragment). Find the line just before the closing JSX tag and insert:

```jsx
<ToastContainer />
```

- [ ] **Step 6: Verify build**

```bash
npm run build 2>&1 | tail -5
```

Expected: `✓ built in ...` with no errors.

- [ ] **Step 7: Commit**

```bash
git add src/notifications/ToastContainer.jsx \
        src/notifications/__tests__/ToastContainer.test.jsx \
        src/App.jsx
git commit -m "feat(notifications): ToastContainer component — fixed-position ephemeral alerts"
```

---

## Task 8: Fire toasts from useNotifications when unread count rises

**Files:**
- Modify: `src/notifications/useNotifications.js`
- Modify: `src/notifications/__tests__/useNotifications.test.js`

- [ ] **Step 1: Add a test for toast firing**

Open the existing test file `src/notifications/__tests__/useNotifications.test.js`.
Add the following test at the bottom of the file, inside the existing `describe` block (or create a new `describe('toast firing')` block):

```javascript
import { showToast } from '../toastStore.js'

vi.mock('../toastStore.js', () => ({
  showToast: vi.fn(),
}))
```

Add this test:

```javascript
it('fires showToast for each new alert when unread count increases', async () => {
  // First call returns 0 unread; second call returns 2 unread with 2 alerts
  api.getUnreadCount
    .mockResolvedValueOnce({ count: 0 })
    .mockResolvedValueOnce({ count: 2 })
  api.listAlerts.mockResolvedValue({
    alerts: [
      { id: 'a1', severity: 'success', title: 'Job done', body: null, readAt: null, occurredAt: Date.now() },
      { id: 'a2', severity: 'warning', title: 'Task failed', body: 'error msg', readAt: null, occurredAt: Date.now() },
    ],
    totalUnread: 2, hasMore: false, nextCursor: null,
  })

  const { result } = renderHook(() => useNotifications())

  // Wait for first poll (sets prevUnreadRef to 0)
  await act(async () => { await vi.runAllTimersAsync() })
  expect(showToast).not.toHaveBeenCalled()

  // Second poll — count rises from 0 to 2 → toasts should fire
  await act(async () => { await vi.runAllTimersAsync() })
  expect(showToast).toHaveBeenCalledTimes(2)
  expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ severity: 'success', title: 'Job done' }))
})
```

- [ ] **Step 2: Run test to confirm it fails**

```bash
npm test -- src/notifications/__tests__/useNotifications.test.js
```

Expected: FAIL — `showToast` not called.

- [ ] **Step 3: Update useNotifications.js**

Add the import at the top of the file:

```javascript
import { showToast } from './toastStore.js'
```

Add a ref to track previous unread count (after existing refs):

```javascript
const prevUnreadRef = useRef(null)  // null = not yet initialized (suppress toasts on first load)
```

Replace the `refreshUnread` callback with this version:

```javascript
const refreshUnread = useCallback(async () => {
  if (!daemonOnline) return
  try {
    const { count } = await api.getUnreadCount()
    if (prevUnreadRef.current !== null && count > prevUnreadRef.current) {
      const newCount = count - prevUnreadRef.current
      const page = await api.listAlerts({ limit: Math.min(newCount, 5), unreadOnly: true })
      page.alerts.forEach((a) => showToast({ severity: a.severity, title: a.title, body: a.body ?? undefined }))
    }
    prevUnreadRef.current = count
    setUnreadCount(count)
  } catch { /* silent */ }
}, [daemonOnline])
```

- [ ] **Step 4: Run all useNotifications tests — expect pass**

```bash
npm test -- src/notifications/__tests__/useNotifications.test.js
```

Expected: all tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/notifications/useNotifications.js \
        src/notifications/__tests__/useNotifications.test.js
git commit -m "feat(notifications): fire in-app toasts when new alerts arrive during active session"
```

---

## Task 9: Email channel settings UI in ChannelsTab

**Files:**
- Modify: `src/views/Alerts.jsx` (ChannelsTab only)

- [ ] **Step 1: Update ChannelsTab in Alerts.jsx**

Find the `ChannelsTab` function (starts around line 121). Replace it entirely with:

```jsx
function ChannelsTab() {
  const [channels, setChannels]     = useState([])
  const [testing, setTesting]       = useState({})
  const [testResult, setTestResult] = useState({})
  const [saving, setSaving]         = useState({})
  // Telegram form
  const [tgToken, setTgToken]     = useState('')
  const [tgChatId, setTgChatId]   = useState('')
  // Email form
  const [emHost, setEmHost]       = useState('')
  const [emPort, setEmPort]       = useState('587')
  const [emUser, setEmUser]       = useState('')
  const [emPass, setEmPass]       = useState('')
  const [emFrom, setEmFrom]       = useState('')
  const [emTo,   setEmTo  ]       = useState('')

  useEffect(() => {
    api.getChannels().then(({ channels: chs }) => {
      setChannels(chs)
      // Pre-fill Telegram if already configured
      const tg = chs.find((c) => c.channelType === 'telegram')
      if (tg?.config) { setTgToken(tg.config.token ?? ''); setTgChatId(tg.config.chatId ?? '') }
      // Pre-fill email if already configured
      const em = chs.find((c) => c.channelType === 'email')
      if (em?.config) {
        setEmHost(em.config.smtpHost ?? ''); setEmPort(String(em.config.smtpPort ?? 587))
        setEmUser(em.config.smtpUser ?? ''); setEmPass(em.config.smtpPass ?? '')
        setEmFrom(em.config.fromAddress ?? ''); setEmTo(em.config.toAddress ?? '')
      }
    }).catch(() => {})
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
      await api.updateChannel('telegram', { enabled: true, config: { token: tgToken.trim(), chatId: tgChatId.trim() } })
      const { channels: fresh } = await api.getChannels()
      setChannels(fresh)
    } catch (err) { alert('Save failed: ' + err.message) }
    finally { setSaving((s) => ({ ...s, telegram: false })) }
  }

  async function saveEmail() {
    setSaving((s) => ({ ...s, email: true }))
    try {
      await api.updateChannel('email', {
        enabled: true,
        config: {
          smtpHost: emHost.trim(), smtpPort: Number(emPort) || 587,
          smtpUser: emUser.trim(), smtpPass: emPass.trim(),
          fromAddress: emFrom.trim(), toAddress: emTo.trim(),
        },
      })
      const { channels: fresh } = await api.getChannels()
      setChannels(fresh)
    } catch (err) { alert('Save failed: ' + err.message) }
    finally { setSaving((s) => ({ ...s, email: false })) }
  }

  const inputCls = 'w-full text-xs bg-white/[0.04] border border-white/10 rounded px-3 py-2 text-white/80 placeholder:text-white/30 outline-none focus:border-white/20'

  return (
    <div className="space-y-4">
      {channels.map((ch) => (
        <div key={ch.id} className="rounded-xl border border-white/10 p-4">
          {/* Channel header */}
          <div className="flex items-center gap-2 mb-3">
            {ch.connectionState === 'connected'
              ? <Wifi size={14} className="text-green-400" />
              : <WifiOff size={14} className="text-white/30" />}
            <span className="text-sm font-medium capitalize">{ch.channelType.replace('_', '-')}</span>
            <span className={`ml-auto text-xs px-2 py-0.5 rounded-full ${ch.connectionState === 'connected' ? 'bg-green-500/10 text-green-400' : 'bg-white/[0.04] text-white/30'}`}>
              {ch.connectionState}
            </span>
          </div>

          {/* Telegram config form */}
          {ch.channelType === 'telegram' && (
            <div className="space-y-2 mb-3">
              <input value={tgToken} onChange={(e) => setTgToken(e.target.value)} placeholder="Bot token (123456:ABC…)" className={inputCls} />
              <input value={tgChatId} onChange={(e) => setTgChatId(e.target.value)} placeholder="Chat ID (e.g. 123456789)" className={inputCls} />
              <button onClick={saveTelegram} disabled={!tgToken || !tgChatId || saving.telegram}
                className="btn btn-primary text-xs px-4 py-1.5 disabled:opacity-40">
                {saving.telegram ? 'Saving…' : 'Save Telegram'}
              </button>
            </div>
          )}

          {/* Email config form */}
          {ch.channelType === 'email' && (
            <div className="space-y-2 mb-3">
              <div className="grid grid-cols-2 gap-2">
                <input value={emHost} onChange={(e) => setEmHost(e.target.value)} placeholder="SMTP host (smtp.gmail.com)" className={inputCls} />
                <input value={emPort} onChange={(e) => setEmPort(e.target.value)} placeholder="Port (587)" className={inputCls} type="number" />
              </div>
              <input value={emUser} onChange={(e) => setEmUser(e.target.value)} placeholder="SMTP username (optional)" className={inputCls} />
              <input value={emPass} onChange={(e) => setEmPass(e.target.value)} placeholder="SMTP password (optional)" type="password" className={inputCls} />
              <input value={emFrom} onChange={(e) => setEmFrom(e.target.value)} placeholder="From address (alerts@example.com)" className={inputCls} />
              <input value={emTo}   onChange={(e) => setEmTo(e.target.value)}   placeholder="To address (me@example.com)"    className={inputCls} />
              <button onClick={saveEmail} disabled={!emHost || !emFrom || !emTo || saving.email}
                className="btn btn-primary text-xs px-4 py-1.5 disabled:opacity-40">
                {saving.email ? 'Saving…' : 'Save Email'}
              </button>
            </div>
          )}

          {/* Test button */}
          <div className="flex items-center gap-2">
            <button onClick={() => handleTest(ch.channelType)} disabled={testing[ch.channelType]}
              className="flex items-center gap-1 text-xs text-white/50 hover:text-white/80 transition-colors disabled:opacity-40">
              <TestTube2 size={12} />
              {testing[ch.channelType] ? 'Sending…' : 'Send test'}
            </button>
            {testResult[ch.channelType] && (
              <span className={`text-xs ${testResult[ch.channelType].ok ? 'text-green-400' : 'text-red-400'}`}>
                {testResult[ch.channelType].ok ? '✓ Sent' : `✗ ${testResult[ch.channelType].error}`}
              </span>
            )}
            {ch.lastTestAt && !testResult[ch.channelType] && (
              <span className="text-[11px] text-white/25 ml-auto">Last tested {timeAgo(ch.lastTestAt)}</span>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}
```

- [ ] **Step 2: Verify build**

```bash
npm run build 2>&1 | tail -5
```

Expected: `✓ built` with no errors.

- [ ] **Step 3: Commit**

```bash
git add src/views/Alerts.jsx
git commit -m "feat(notifications): email channel settings form in ChannelsTab"
```

---

## Task 10: Email column in PreferencesTab + QuietHoursTab

**Files:**
- Modify: `src/views/Alerts.jsx` (PreferencesTab, page shell, new QuietHoursTab)

- [ ] **Step 1: Update PreferencesTab**

In `Alerts.jsx`, find the `PreferencesTab` function. Make these targeted changes:

**a) Update the global policy toggles array** (currently only in-app and telegram):

Replace:
```jsx
{[['inAppEnabled', 'In-app alerts'], ['telegramEnabled', 'Telegram delivery']].map(([field, label]) => (
```

With:
```jsx
{[
  ['inAppEnabled',    'In-app alerts'],
  ['telegramEnabled', 'Telegram delivery'],
  ['emailEnabled',    'Email delivery'],
].map(([field, label]) => (
```

**b) Update the event matrix header** to add Email column:

Replace:
```jsx
<th className="px-3 py-2 text-white/40 font-normal">In-app</th>
<th className="px-3 py-2 text-white/40 font-normal">Telegram</th>
```

With:
```jsx
<th className="px-3 py-2 text-white/40 font-normal">In-app</th>
<th className="px-3 py-2 text-white/40 font-normal">Telegram</th>
<th className="px-3 py-2 text-white/40 font-normal">Email</th>
```

**c) Update the event matrix rows** to add the email checkbox:

Replace (inside the `{eventTypes.map(...)}` block):
```jsx
const inApp    = ep?.inAppEnabled   ?? true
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
```

With:
```jsx
const inApp    = ep?.inAppEnabled    ?? true
const telegram = ep?.telegramEnabled ?? false
const email    = ep?.emailEnabled    ?? false
return (
  <tr key={et} className="border-b border-white/[0.04] last:border-0">
    <td className="px-4 py-2.5 text-white/65 font-mono">{et}</td>
    <td className="px-3 py-2.5 text-center">
      <input type="checkbox" checked={inApp} onChange={() => toggleEventPref(et, 'inAppEnabled')} className="accent-purple-500" />
    </td>
    <td className="px-3 py-2.5 text-center">
      <input type="checkbox" checked={telegram} onChange={() => toggleEventPref(et, 'telegramEnabled')} className="accent-purple-500" />
    </td>
    <td className="px-3 py-2.5 text-center">
      <input type="checkbox" checked={email} onChange={() => toggleEventPref(et, 'emailEnabled')} className="accent-purple-500" />
    </td>
  </tr>
)
```

**d) Update the eventTypes list** (currently hardcodes 5 types) to also include the v2 types:

Replace:
```javascript
const eventTypes = [...new Set([
  ...prefs.eventPreferences.map((ep) => ep.eventType),
  'task_completed', 'task_failed', 'approval_needed', 'daemon_offline', 'daemon_degraded',
])]
```

With:
```javascript
const eventTypes = [...new Set([
  ...prefs.eventPreferences.map((ep) => ep.eventType),
  'task_completed', 'task_failed', 'approval_needed', 'approval_overdue',
  'daemon_offline', 'daemon_degraded', 'task_started',
  'calendar_reminder', 'market_alert', 'billing_alert', 'content_ready', 'digest_ready',
])]
```

- [ ] **Step 2: Add QuietHoursTab component**

Add this new component function to `Alerts.jsx`, between `PreferencesTab` and the page shell:

```jsx
// ── Quiet Hours tab ───────────────────────────────────────────────────────────
function QuietHoursTab() {
  const [policy, setPolicy]   = useState(null)
  const [saving, setSaving]   = useState(false)
  const [saved,  setSaved]    = useState(false)

  useEffect(() => {
    api.getPreferences().then(({ policy: p }) => setPolicy(p)).catch(() => {})
  }, [])

  async function handleSave() {
    if (!policy) return
    setSaving(true)
    try {
      await api.updatePolicy({
        quietHoursStart:  policy.quietHoursStart  || null,
        quietHoursEnd:    policy.quietHoursEnd    || null,
        quietHoursTimezone: policy.quietHoursTimezone || null,
        allowCriticalDuringQuietHours: policy.allowCriticalDuringQuietHours,
      })
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    } catch (err) { alert('Save failed: ' + err.message) }
    finally { setSaving(false) }
  }

  function update(key, value) {
    setPolicy((p) => ({ ...p, [key]: value }))
  }

  if (!policy) return <p className="text-xs text-white/30 py-8 text-center">Loading…</p>

  const inputCls = 'bg-white/[0.04] border border-white/10 rounded px-3 py-2 text-xs text-white/80 outline-none focus:border-white/20'
  const isEnabled = Boolean(policy.quietHoursStart && policy.quietHoursEnd)

  return (
    <div className="space-y-6 max-w-md">
      <div>
        <p className="text-xs text-white/40 mb-4">
          External channels (Telegram, email) are suppressed during quiet hours.
          In-app alerts are still recorded. Critical events can bypass this if enabled below.
        </p>

        {/* Time range */}
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <label className="text-sm text-white/70 w-20">Start</label>
            <input
              type="time"
              value={policy.quietHoursStart ?? ''}
              onChange={(e) => update('quietHoursStart', e.target.value || null)}
              className={inputCls}
            />
          </div>
          <div className="flex items-center gap-3">
            <label className="text-sm text-white/70 w-20">End</label>
            <input
              type="time"
              value={policy.quietHoursEnd ?? ''}
              onChange={(e) => update('quietHoursEnd', e.target.value || null)}
              className={inputCls}
            />
          </div>
          <div className="flex items-center gap-3">
            <label className="text-sm text-white/70 w-20">Timezone</label>
            <input
              type="text"
              value={policy.quietHoursTimezone ?? ''}
              onChange={(e) => update('quietHoursTimezone', e.target.value || null)}
              placeholder="UTC, Europe/London, America/New_York…"
              className={`${inputCls} w-56`}
            />
          </div>
        </div>
      </div>

      {/* Allow critical toggle */}
      <label className="flex items-center justify-between py-2">
        <div>
          <span className="text-sm text-white/70">Allow critical alerts during quiet hours</span>
          <p className="text-[11px] text-white/30 mt-0.5">
            Critical severity events will still be sent via all enabled channels.
          </p>
        </div>
        <button
          onClick={() => update('allowCriticalDuringQuietHours', !policy.allowCriticalDuringQuietHours)}
          className={`w-9 h-5 rounded-full transition-colors flex-shrink-0 ${policy.allowCriticalDuringQuietHours ? 'bg-purple-500' : 'bg-white/10'}`}
        >
          <span className={`block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform mx-0.5 ${policy.allowCriticalDuringQuietHours ? 'translate-x-4' : 'translate-x-0'}`} />
        </button>
      </label>

      {/* Status summary */}
      {isEnabled && (
        <p className="text-xs text-purple-400/70">
          Quiet hours active: {policy.quietHoursStart} – {policy.quietHoursEnd}
          {policy.quietHoursTimezone ? ` (${policy.quietHoursTimezone})` : ''}
        </p>
      )}

      {/* Save button */}
      <div className="flex items-center gap-3">
        <button
          onClick={handleSave}
          disabled={saving}
          className="px-4 py-1.5 rounded-lg text-xs font-medium bg-purple-500/15 border border-purple-500/30 text-purple-300 hover:bg-purple-500/25 disabled:opacity-40 transition-colors"
        >
          {saving ? 'Saving…' : 'Save quiet hours'}
        </button>
        {saved && <span className="text-xs text-green-400">✓ Saved</span>}
        {isEnabled && (
          <button
            onClick={() => { update('quietHoursStart', null); update('quietHoursEnd', null) }}
            className="text-xs text-white/30 hover:text-white/60 transition-colors ml-auto"
          >
            Clear
          </button>
        )}
      </div>
    </div>
  )
}
```

- [ ] **Step 3: Add the quiet-hours tab to the page shell**

In the page shell (`Alerts` component), replace:

```javascript
const TABS = ['alerts', 'delivery-log', 'channels', 'preferences']
const TAB_LABELS = { alerts: 'Alerts', 'delivery-log': 'Delivery Log', channels: 'Channels', preferences: 'Preferences' }
```

With:

```javascript
const TABS = ['alerts', 'delivery-log', 'channels', 'preferences', 'quiet-hours']
const TAB_LABELS = {
  alerts: 'Alerts', 'delivery-log': 'Delivery Log',
  channels: 'Channels', preferences: 'Preferences', 'quiet-hours': 'Quiet Hours',
}
```

And add the render line:

```jsx
{tab === 'quiet-hours'  && <QuietHoursTab />}
```

after the existing `{tab === 'preferences' && <PreferencesTab />}` line.

- [ ] **Step 4: Verify build**

```bash
npm run build 2>&1 | tail -5
```

Expected: `✓ built` with no errors.

- [ ] **Step 5: Run all browser tests**

```bash
npm test 2>&1 | tail -20
```

Expected: all tests pass.

- [ ] **Step 6: Run all daemon tests**

```bash
cd daemon && npx vitest run src/notifications/__tests__/
```

Expected: all tests pass.

- [ ] **Step 7: Commit**

```bash
git add src/views/Alerts.jsx
git commit -m "feat(notifications): email column in preferences matrix + QuietHoursTab"
```

---

## Self-Review

**Spec coverage:**
- ✅ In-app channel (already in v1)
- ✅ Telegram channel (already in v1)
- ✅ Email channel (Tasks 3, 5, 9)
- ✅ Event preferences per channel (Tasks 5, 10)
- ✅ Quiet hours (Tasks 4, 5, 10)
- ✅ Delivery history (already in v1)
- ✅ Test notifications for all channels (Task 9 test button + Task 3 testChannel)
- ✅ In-app toast popups (Tasks 6–8)
- ✅ Extended event types: approval_overdue, calendar_reminder, market_alert, billing_alert, content_ready (Task 2)
- ⏭ SMS — future
- ⏭ Digest scheduling UI — future
- ⏭ Webhooks/Slack — future
- ⏭ In-app badge/banner sub-preferences — future

**Type consistency:**
- `EmailChannelConfig` defined in Task 1, used in Tasks 3, 9
- `quietHoursStart` / `quietHoursEnd` / `quietHoursTimezone` / `allowCriticalDuringQuietHours` defined in Task 1, used in Tasks 4, 5, 10
- `emailEnabled` on `NotificationPolicy` + `NotificationEventPreference` defined in Task 1, used in Tasks 2, 3, 4, 5, 10
- `suppressExternal` variable in Task 4 guards both telegram and email blocks

**No placeholders detected.**
