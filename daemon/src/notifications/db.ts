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
  addColumnSafe(db, 'notification_event_preferences', 'updated_at',               'INTEGER')

  // Display fields for notification_alerts
  addColumnSafe(db, 'notification_alerts', 'entity_title',    'TEXT')
  addColumnSafe(db, 'notification_alerts', 'source_label',    'TEXT')
  addColumnSafe(db, 'notification_alerts', 'result_summary',  'TEXT')
  addColumnSafe(db, 'notification_alerts', 'deep_link',       'TEXT')
  addColumnSafe(db, 'notification_alerts', 'duration_ms',     'INTEGER')

  // Deduplication key for notification_deliveries
  addColumnSafe(db, 'notification_deliveries', 'dedupe_key', 'TEXT')

  // Partial index for deduplication (idempotent via IF NOT EXISTS)
  db.prepare(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_nd_dedupe
      ON notification_deliveries(channel_type, dedupe_key)
      WHERE dedupe_key IS NOT NULL
  `).run()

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
