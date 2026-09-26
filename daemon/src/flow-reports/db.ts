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

import { randomUUID } from 'node:crypto'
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

  // What a person decided about a finding, and why.
  //
  // An overlay rather than a column on the analysis: the findings blob is what
  // the run measured, and a decision made afterwards is a different kind of
  // fact. Keeping them separate means re-reading a run cannot lose a decision,
  // and a decision cannot be mistaken for something an analyser found.
  //
  // Keyed by PROJECT, not by run. A resolution is a claim about work done on a
  // repository, and it has to be there the next time that repository is read —
  // otherwise every rescan asks the same twenty questions again. Matched on the
  // analyser's own finding id within its section, which survives the finding's
  // wording changing; `title_when_resolved` keeps the old wording so a reader
  // can be told when it has moved.
  //
  // `reason` is NOT NULL because a resolution without one is a mis-click that
  // outlives everyone's memory of it. The rows carried over from the run-scoped
  // table that came before this are the one exception, and they are stored with
  // an empty reason on purpose: an empty reason closes nothing, so those
  // findings come back for review rather than staying silently suppressed.
  `CREATE TABLE IF NOT EXISTS flow_report_resolutions (
    project_id            TEXT NOT NULL,
    category              TEXT NOT NULL,
    finding_id            TEXT NOT NULL,
    status                TEXT NOT NULL,
    reason                TEXT NOT NULL,
    title_when_resolved   TEXT NOT NULL,
    resolved_at           INTEGER NOT NULL,
    resolved_by           TEXT,
    last_edited_at        INTEGER,
    last_edited_by        TEXT,
    PRIMARY KEY (project_id, category, finding_id)
  )`,

  // One row per response, rather than text appended into the resolution.
  //
  // Every response has to be readable, editable and deletable on its own, and
  // text run together in one column is none of those — removing the third entry
  // would mean editing a field and hoping the separators still lined up.
  //
  // Keyed like a resolution, on the finding as the report identifies it, so a
  // response written against one run is still attached after the next scan.
  //
  // `source` is recorded because a reader is entitled to know whether an
  // account was typed by the person in front of them or arrived in a file, and
  // an edit never converts one into the other.
  `CREATE TABLE IF NOT EXISTS flow_report_responses (
    id           TEXT PRIMARY KEY,
    project_id   TEXT NOT NULL,
    category     TEXT NOT NULL,
    finding_id   TEXT NOT NULL,
    body         TEXT NOT NULL,
    source       TEXT NOT NULL,
    source_name  TEXT,
    created_at   INTEGER NOT NULL,
    created_by   TEXT,
    edited_at    INTEGER,
    edited_by    TEXT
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
  `CREATE INDEX IF NOT EXISTS idx_frsp_finding           ON flow_report_responses(project_id, category, finding_id)`,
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

  // 1. Resolutions moved from the run to the project, and grew a reason.
  //
  // The table before this one was keyed by run and held a status and nothing
  // else. Those decisions are carried across rather than dropped — somebody
  // sat and made them — but they arrive with an empty reason, because there
  // was never a reason to carry and inventing one would be the worst thing
  // this code could do.
  //
  // An empty reason closes nothing. So those findings come back as active, with
  // the record still attached, and the page asks for the reason that was never
  // given. That is the honest outcome: the alternative is a finding suppressed
  // for a purpose nobody can now state.
  //
  // The finding id is looked up from the run the decision was made in, by
  // matching the title it was keyed on. A decision whose finding can no longer
  // be found is dropped: there is nothing left for it to describe.
  (db) => {
    const exists = db.prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'flow_report_finding_status'`,
    ).get()
    if (!exists) return

    const old = db.prepare(`SELECT run_id, category, finding_key, status, updated_at
      FROM flow_report_finding_status`).all() as Array<{
      run_id: string; category: string; finding_key: string; status: string; updated_at: number
    }>

    const runProject = db.prepare('SELECT project_id FROM flow_report_runs WHERE id = ?')
    const sectionFindings = db.prepare(
      'SELECT findings_json FROM flow_report_sections WHERE run_id = ? AND category = ?')
    const insert = db.prepare(`
      INSERT OR IGNORE INTO flow_report_resolutions
        (project_id, category, finding_id, status, reason, title_when_resolved,
         resolved_at, resolved_by, last_edited_at, last_edited_by)
      VALUES (?, ?, ?, ?, '', ?, ?, NULL, NULL, NULL)
    `)

    for (const row of old) {
      const project = runProject.get(row.run_id) as { project_id: string } | undefined
      if (!project) continue
      const section = sectionFindings.get(row.run_id, row.category) as
        { findings_json: string } | undefined
      if (!section) continue
      let found: { id?: string; title?: string } | undefined
      try {
        found = (JSON.parse(section.findings_json) as Array<{ id?: string; title?: string }>)
          .find((f) => String(f.title ?? '').trim().toLowerCase() === row.finding_key)
      } catch { continue }
      if (!found?.id || !found.title) continue
      insert.run(project.project_id, row.category, found.id, row.status, found.title,
        row.updated_at)
    }

    db.prepare('DROP TABLE flow_report_finding_status').run()
  },

  // 2. Reasons became responses.
  //
  // A finding can now hold many accounts of what was done about it, each one
  // readable, editable and deletable on its own, which a single column of text
  // could never be. The reasons already written are real work — seventeen of
  // them on one project on the machine this was built on, several thousand
  // characters each — so they are carried across as the first response on their
  // finding, keeping when they were written and by whom.
  //
  // This migration is not optional and not cosmetic. `isClosedBy` now counts
  // responses, so until these rows exist every finding closed by a reason reads
  // as open and every score that a decision moved springs back. Running it is
  // what makes that change invisible rather than destructive.
  //
  // Rows with an empty reason are skipped deliberately. They came from the
  // run-scoped table that predates reasons entirely, and they are stored blank
  // so that they close nothing and come back for review. Giving them a response
  // would close findings nobody has ever written a word about.
  //
  // `reason` is left in the table rather than dropped. If this is wrong, the
  // original text is still there to read.
  (db) => {
    const rows = db.prepare(`SELECT project_id, category, finding_id, reason,
        resolved_at, resolved_by
      FROM flow_report_resolutions WHERE TRIM(reason) <> ''`).all() as Array<{
        project_id: string; category: string; finding_id: string; reason: string
        resolved_at: number; resolved_by: string | null
      }>

    const insert = db.prepare(`INSERT INTO flow_report_responses
        (id, project_id, category, finding_id, body, source, source_name,
         created_at, created_by, edited_at, edited_by)
      VALUES (?, ?, ?, ?, ?, 'typed', NULL, ?, ?, NULL, NULL)`)

    for (const r of rows) {
      insert.run(randomUUID(), r.project_id, r.category, r.finding_id,
        r.reason, r.resolved_at, r.resolved_by)
    }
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
