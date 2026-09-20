// daemon/src/flow-reports/db.ts
//
// Schema for Flow Reports, in its own SQLite file.
//
// One database per domain is the convention here — `flow-trade.db`,
// `knowledge.db`, `flowtask.db` — so reports get `flow-reports.db` rather than
// being scattered into a database that already has a job.
//
// Migration style follows `daemon/src/flowtask/db.ts`: declarative TABLES and
// INDEXES plus an append-only MIGRATIONS array run inside try/catch, because
// SQLite raises "duplicate column name" when an ALTER has already been applied.
// No version stepping and nothing destructive, so it is safe on every boot.
//
// ── Two columns carry the design ─────────────────────────────────────────────
//
// `flow_report_sections.score` is nullable and NULL means "not enough evidence
// to score". It is not zero. A section that could not be assessed and one that
// was assessed and scored badly are different facts about a project, and the
// column keeps them apart so no layer above has to remember to.
//
// `flow_report_projects.repository_path` is the only place a local filesystem
// path is stored. It exists because a run needs to find the folder again. It is
// deliberately absent from the list projection in `store.ts`, and nothing that
// renders a report may read it.

import type Database from 'better-sqlite3'

const TABLES = [
  `CREATE TABLE IF NOT EXISTS flow_report_projects (
    id                      TEXT PRIMARY KEY,
    name                    TEXT NOT NULL,
    repository_display_name TEXT NOT NULL,
    repository_path         TEXT NOT NULL,
    settings_json           TEXT NOT NULL,
    latest_run_id           TEXT,
    created_at              INTEGER NOT NULL,
    updated_at              INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS flow_report_runs (
    id               TEXT PRIMARY KEY,
    project_id       TEXT NOT NULL,
    status           TEXT NOT NULL,
    progress         REAL NOT NULL DEFAULT 0,
    current_stage    TEXT,
    started_at       INTEGER,
    completed_at     INTEGER,
    duration_ms      INTEGER,
    analysis_version TEXT NOT NULL,
    summary_json     TEXT,
    warnings_json    TEXT,
    errors_json      TEXT,
    created_at       INTEGER NOT NULL,
    updated_at       INTEGER NOT NULL
  )`,
  // One row per category per run. Replaced in place as a section progresses
  // from pending to completed, so a run never carries two versions of the same
  // section and the UI can read the table directly for live status.
  `CREATE TABLE IF NOT EXISTS flow_report_sections (
    run_id           TEXT NOT NULL,
    category         TEXT NOT NULL,
    status           TEXT NOT NULL,
    score            INTEGER,
    summary          TEXT NOT NULL DEFAULT '',
    findings_json    TEXT NOT NULL DEFAULT '[]',
    limitations_json TEXT NOT NULL DEFAULT '[]',
    reason           TEXT,
    started_at       INTEGER,
    completed_at     INTEGER,
    PRIMARY KEY (run_id, category)
  )`,
  `CREATE TABLE IF NOT EXISTS flow_report_artifacts (
    id                TEXT PRIMARY KEY,
    run_id            TEXT NOT NULL,
    format            TEXT NOT NULL,
    filename          TEXT NOT NULL,
    storage_reference TEXT NOT NULL,
    bytes             INTEGER NOT NULL,
    sha256            TEXT NOT NULL,
    created_at        INTEGER NOT NULL
  )`,
  // The developer-facing log behind the run drawer's diagnostic panel.
  `CREATE TABLE IF NOT EXISTS flow_report_events (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id     TEXT NOT NULL,
    level      TEXT NOT NULL,
    stage      TEXT,
    message    TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
]

const INDEXES = [
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_frp_name        ON flow_report_projects(name)`,
  `CREATE INDEX IF NOT EXISTS idx_frp_created_at         ON flow_report_projects(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_frr_project_created    ON flow_report_runs(project_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_frr_status             ON flow_report_runs(status)`,
  `CREATE INDEX IF NOT EXISTS idx_frs_run_id             ON flow_report_sections(run_id)`,
  `CREATE INDEX IF NOT EXISTS idx_fra_run_id             ON flow_report_artifacts(run_id)`,
  `CREATE INDEX IF NOT EXISTS idx_fre_run_id_id          ON flow_report_events(run_id, id)`,
]

const MIGRATIONS: string[] = [
  // Append only.
  //
  // What the product IS, read from the repository before anything is measured.
  // Nullable because a run whose local model was unreachable still has every
  // measurement — the description is the part that is missing, and the report
  // says so rather than pretending the step did not exist.
  `ALTER TABLE flow_report_runs ADD COLUMN comprehension_json TEXT`,
]

export function initFlowReportDb(db: Database.Database): void {
  for (const sql of TABLES) db.prepare(sql).run()
  for (const sql of INDEXES) db.prepare(sql).run()
  for (const sql of MIGRATIONS) {
    try { db.prepare(sql).run() } catch { /* column already exists — safe to ignore */ }
  }
}
