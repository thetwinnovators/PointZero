// daemon/src/data-flow/db.ts
//
// Schema for Data Flow, in its own SQLite file.
//
// One database per domain is the convention here — `flow-reports.db`,
// `flow-trade.db`, `knowledge.db` — so projects get `data-flow.db` rather than
// being put into a database that already has a job.
//
// ── A project keeps the original rows, not the derived ones ──────────────────
//
// `dataset_json` stores what arrived plus the field definitions. The normalized
// copy is rebuilt on load from those originals, which means two things: the file
// is smaller, and a later improvement to how a column is read reaches projects
// that were saved before it. The alternative — storing the derived rows — would
// freeze every reading mistake at the moment of saving.
//
// ── The list never carries the rows ──────────────────────────────────────────
//
// `listProjects` reads the summary columns and never `dataset_json`. A gallery
// of twenty projects must not be twenty datasets over the wire, and the counts
// are columns rather than something to compute by parsing every payload.

import type Database from 'better-sqlite3'

const TABLES = [
  `CREATE TABLE IF NOT EXISTS flow_data_flow_projects (
    id               TEXT PRIMARY KEY,
    name             TEXT NOT NULL,
    source_type      TEXT NOT NULL,
    source_file_name TEXT,
    -- Summary columns so the gallery never has to parse a payload to
    -- describe one.
    row_count        INTEGER NOT NULL DEFAULT 0,
    field_count      INTEGER NOT NULL DEFAULT 0,
    chart_count      INTEGER NOT NULL DEFAULT 0,
    -- What arrived, plus the field definitions. Never the normalized rows.
    dataset_json     TEXT NOT NULL,
    charts_json      TEXT NOT NULL DEFAULT '[]',
    -- How the file was read, so the project can say "read as TSV" when reopened.
    read_json        TEXT,
    created_at       INTEGER NOT NULL,
    updated_at       INTEGER NOT NULL
  )`,
]

const INDEXES = [
  `CREATE INDEX IF NOT EXISTS idx_data_flow_projects_updated
     ON flow_data_flow_projects (updated_at DESC)`,
]

/** Append-only. Each runs inside try/catch because SQLite raises on an ALTER
 *  that has already been applied, and a re-run must be harmless. */
const MIGRATIONS: string[] = []

export function initDataFlowDb(db: Database.Database): void {
  // These were called boards for one afternoon. The rename happens before the
  // CREATE TABLE below, because running it after would create an empty
  // `projects` table and then fail to rename onto it — stranding the rows in a
  // table nothing reads any more.
  renameBoardsToProjects(db)

  for (const sql of TABLES) db.prepare(sql).run()
  for (const sql of INDEXES) db.prepare(sql).run()
  for (const sql of MIGRATIONS) {
    try { db.prepare(sql).run() } catch { /* column already exists — safe to ignore */ }
  }
}

/** The one-time rename from the original table name. A no-op once applied, and
 *  a no-op on a fresh database that never had the old table. */
function renameBoardsToProjects(db: Database.Database): void {
  const has = (name: string): boolean => Boolean(db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name))
  if (has('flow_data_flow_boards') && !has('flow_data_flow_projects')) {
    db.prepare('ALTER TABLE flow_data_flow_boards RENAME TO flow_data_flow_projects').run()
  }
}
