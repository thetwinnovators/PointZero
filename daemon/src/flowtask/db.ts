// daemon/src/flowtask/db.ts
import type Database from 'better-sqlite3'

const TABLES = [
  `CREATE TABLE IF NOT EXISTS flow_tasks (
    id                    TEXT PRIMARY KEY,
    title                 TEXT NOT NULL,
    description           TEXT,
    goal                  TEXT,
    schedule_type         TEXT NOT NULL,
    cron_expr             TEXT,
    scheduled_at          INTEGER,
    timezone              TEXT NOT NULL DEFAULT 'UTC',
    enabled               INTEGER NOT NULL DEFAULT 1,
    requires_approval     INTEGER NOT NULL DEFAULT 0,
    expected_duration_sec INTEGER,
    tool_plan_json        TEXT,
    next_run_at           INTEGER,
    created_at            INTEGER NOT NULL,
    updated_at            INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS flow_task_runs (
    id             TEXT PRIMARY KEY,
    task_id        TEXT NOT NULL,
    status         TEXT NOT NULL,
    started_at     INTEGER,
    completed_at   INTEGER,
    duration_ms    INTEGER,
    result_summary TEXT,
    error_message  TEXT,
    trigger_type   TEXT NOT NULL DEFAULT 'scheduler',
    created_at     INTEGER NOT NULL,
    updated_at     INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS flow_task_checklist_items (
    id           TEXT PRIMARY KEY,
    task_id      TEXT NOT NULL,
    run_id       TEXT,
    label        TEXT NOT NULL,
    order_index  INTEGER NOT NULL,
    status       TEXT NOT NULL DEFAULT 'pending',
    tool_ref     TEXT,
    completed_at INTEGER,
    created_at   INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS flow_task_events (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id        TEXT NOT NULL,
    event_type    TEXT NOT NULL,
    message       TEXT NOT NULL,
    metadata_json TEXT,
    created_at    INTEGER NOT NULL
  )`,
]

const INDEXES = [
  `CREATE INDEX IF NOT EXISTS idx_ft_enabled_next  ON flow_tasks(enabled, next_run_at)`,
  `CREATE INDEX IF NOT EXISTS idx_ft_schedule_type ON flow_tasks(schedule_type)`,
  `CREATE INDEX IF NOT EXISTS idx_ftr_task_id      ON flow_task_runs(task_id)`,
  `CREATE INDEX IF NOT EXISTS idx_ftr_status       ON flow_task_runs(status)`,
  `CREATE INDEX IF NOT EXISTS idx_ftr_created_at   ON flow_task_runs(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ftci_task_id     ON flow_task_checklist_items(task_id)`,
  `CREATE INDEX IF NOT EXISTS idx_ftci_run_id      ON flow_task_checklist_items(run_id)`,
  `CREATE INDEX IF NOT EXISTS idx_fte_run_id       ON flow_task_events(run_id)`,
  // New composite indexes for list query performance
  `CREATE INDEX IF NOT EXISTS idx_ft_created_at           ON flow_tasks(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ftr_task_id_created_at  ON flow_task_runs(task_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ftr_status_created_at   ON flow_task_runs(status, created_at DESC)`,
]

// Denormalized cache columns on flow_tasks — avoids correlated subqueries on
// every list call. Updated atomically inside executeRun so the data is always
// consistent with the run table. ALTER TABLE ADD COLUMN is idempotent via the
// try/catch: SQLite raises "duplicate column name" if the column already exists.
const MIGRATIONS = [
  `ALTER TABLE flow_tasks ADD COLUMN last_run_status TEXT`,
  `ALTER TABLE flow_tasks ADD COLUMN last_run_started_at INTEGER`,
  `ALTER TABLE flow_tasks ADD COLUMN last_run_duration_ms INTEGER`,
  `ALTER TABLE flow_tasks ADD COLUMN run_count INTEGER NOT NULL DEFAULT 0`,
]

export function initFlowTaskDb(db: Database.Database): void {
  for (const sql of TABLES)  db.prepare(sql).run()
  for (const sql of INDEXES) db.prepare(sql).run()
  for (const sql of MIGRATIONS) {
    try { db.prepare(sql).run() } catch { /* column already exists — safe to ignore */ }
  }
}
