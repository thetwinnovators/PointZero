// daemon/src/workflows/db.ts
import type Database from 'better-sqlite3'

const TABLES = [
  `CREATE TABLE IF NOT EXISTS workflows (
    id                    TEXT PRIMARY KEY,
    name                  TEXT NOT NULL,
    slug                  TEXT NOT NULL UNIQUE,
    description           TEXT,
    category              TEXT,
    trigger_type          TEXT NOT NULL DEFAULT 'manual',
    schedule_type         TEXT NOT NULL DEFAULT 'manual',
    cron_expr             TEXT,
    scheduled_at          INTEGER,
    timezone              TEXT NOT NULL DEFAULT 'UTC',
    enabled               INTEGER NOT NULL DEFAULT 1,
    requires_approval     INTEGER NOT NULL DEFAULT 0,
    is_template           INTEGER NOT NULL DEFAULT 0,
    is_pinned             INTEGER NOT NULL DEFAULT 0,
    is_system             INTEGER NOT NULL DEFAULT 0,
    steps_json            TEXT NOT NULL DEFAULT '[]',
    required_tools_json   TEXT NOT NULL DEFAULT '[]',
    required_integrations_json TEXT NOT NULL DEFAULT '[]',
    next_run_at           INTEGER,
    last_run_at           INTEGER,
    last_outcome          TEXT,
    created_by            TEXT NOT NULL DEFAULT 'user',
    created_at            INTEGER NOT NULL,
    updated_at            INTEGER NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS workflow_runs (
    id             TEXT PRIMARY KEY,
    workflow_id    TEXT NOT NULL,
    status         TEXT NOT NULL DEFAULT 'pending',
    trigger_type   TEXT NOT NULL DEFAULT 'scheduler',
    started_at     INTEGER,
    completed_at   INTEGER,
    duration_ms    INTEGER,
    result_summary TEXT,
    error_message  TEXT,
    created_at     INTEGER NOT NULL,
    updated_at     INTEGER NOT NULL,
    FOREIGN KEY (workflow_id) REFERENCES workflows(id) ON DELETE CASCADE
  )`,

  // Per-step execution records — one row per step per run so every run is
  // reconstructable from workflow_runs + workflow_step_runs alone (spec §4).
  `CREATE TABLE IF NOT EXISTS workflow_step_runs (
    id            TEXT PRIMARY KEY,
    run_id        TEXT NOT NULL,
    step_id       TEXT NOT NULL,
    step_type     TEXT NOT NULL,
    status        TEXT NOT NULL DEFAULT 'running',
    started_at    INTEGER,
    ended_at      INTEGER,
    error         TEXT,
    output_digest TEXT,
    FOREIGN KEY (run_id) REFERENCES workflow_runs(id) ON DELETE CASCADE
  )`,
]

const INDEXES = [
  `CREATE INDEX IF NOT EXISTS idx_wf_enabled_next   ON workflows(enabled, next_run_at)`,
  `CREATE INDEX IF NOT EXISTS idx_wf_slug           ON workflows(slug)`,
  `CREATE INDEX IF NOT EXISTS idx_wf_category       ON workflows(category)`,
  `CREATE INDEX IF NOT EXISTS idx_wf_is_system      ON workflows(is_system)`,
  `CREATE INDEX IF NOT EXISTS idx_wf_created_at     ON workflows(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_wfr_workflow_id   ON workflow_runs(workflow_id)`,
  `CREATE INDEX IF NOT EXISTS idx_wfr_status        ON workflow_runs(status)`,
  `CREATE INDEX IF NOT EXISTS idx_wfr_created_at    ON workflow_runs(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_wfr_wf_created    ON workflow_runs(workflow_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_wfsr_run_id       ON workflow_step_runs(run_id)`,
  `CREATE INDEX IF NOT EXISTS idx_wfr_wf_status     ON workflow_runs(workflow_id, status)`,
]

export function initWorkflowDb(db: Database.Database): void {
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  for (const sql of TABLES)  db.prepare(sql).run()
  for (const sql of INDEXES) db.prepare(sql).run()
}
