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

  // What a person decided about a finding, kept apart from the finding itself.
  //
  // An overlay rather than a column on the analysis: the findings blob is what
  // the run measured, and a decision made afterwards is a different kind of
  // fact. Keeping them separate means re-reading a run cannot lose a decision,
  // and a decision cannot be mistaken for something an analyser found.
  //
  // Keyed by run, so it applies to this report and to no other. That is the
  // whole contract: a later scan measures the repository again and knows
  // nothing about what was ticked here, which is correct — resolving a finding
  // is a claim about work done, and only a fresh scan can confirm it.
  `CREATE TABLE IF NOT EXISTS flow_report_finding_status (
    run_id      TEXT NOT NULL,
    category    TEXT NOT NULL,
    finding_key TEXT NOT NULL,
    status      TEXT NOT NULL,
    updated_at  INTEGER NOT NULL,
    PRIMARY KEY (run_id, category, finding_key)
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

/**
 * Migrations that change stored data rather than the schema, and must run
 * exactly once.
 *
 * ── Why these cannot go in the list above ────────────────────────────────────
 *
 * The schema migrations are re-run on every startup and rely on SQLite
 * rejecting the duplicate — `ADD COLUMN` on a column that exists throws, and
 * the throw is the idempotence. A data migration has no such protection: an
 * UPDATE that turns a setting off is perfectly happy to run again next startup,
 * and would then undo a choice the user had made in between. Silently, and once
 * per restart.
 *
 * So each one is recorded when it runs and never runs again. The record lives
 * in a table of its own rather than in `PRAGMA user_version`, because the
 * pragma is one number for the whole database file and this is not the only
 * feature that stores things in it — claiming it here would put a trap under
 * the next module that reaches for it.
 *
 * Append only. The index in this array is the identity, so an entry may never
 * be removed or reordered.
 */
const DATA_MIGRATIONS: Array<(db: Database.Database) => void> = [
  // 0. Documentation stopped being read by default.
  //
  // The analysers match patterns over whatever they are handed, and prose about
  // code contains the words being searched for. Reading documentation produced
  // "49 money path(s) carry a placeholder marker" out of a report's own
  // sentences — and the reports being read were FlowAgent's, kept in docs/, so
  // each run quoted the last one back.
  //
  // Changing the default only helps projects created afterwards: a project
  // carries its own settings, and every existing one has the old value written
  // into it. This brings those across, once. A project turned back on after
  // this point stays on, which is the whole reason for the marker table.
  (db) => {
    db.prepare(`
      UPDATE flow_report_projects
         SET settings_json = json_set(settings_json, '$.includeDocs', json('false')),
             updated_at = ?
       WHERE json_extract(settings_json, '$.includeDocs') = 1
    `).run(Date.now())
  },
]

export function initFlowReportDb(db: Database.Database): void {
  for (const sql of TABLES) db.prepare(sql).run()
  for (const sql of INDEXES) db.prepare(sql).run()
  for (const sql of MIGRATIONS) {
    try { db.prepare(sql).run() } catch { /* column already exists — safe to ignore */ }
  }

  db.prepare(`CREATE TABLE IF NOT EXISTS flow_report_data_migrations (
    id         INTEGER PRIMARY KEY,
    applied_at INTEGER NOT NULL
  )`).run()

  const done = db.prepare('SELECT id FROM flow_report_data_migrations').all() as Array<{ id: number }>
  const applied = new Set(done.map((r) => r.id))
  const mark = db.prepare('INSERT INTO flow_report_data_migrations (id, applied_at) VALUES (?, ?)')

  DATA_MIGRATIONS.forEach((migrate, id) => {
    if (applied.has(id)) return
    // One transaction per migration: a failure leaves that one unrecorded and
    // unapplied rather than half-applied and marked done.
    db.transaction(() => {
      migrate(db)
      mark.run(id, Date.now())
    })()
  })
}
