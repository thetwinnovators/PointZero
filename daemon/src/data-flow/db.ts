// daemon/src/data-flow/db.ts
//
// Schema for Data Flow, in its own SQLite file.
//
// One database per domain is the convention here — `flow-reports.db`,
// `flow-trade.db`, `knowledge.db` — so boards get `data-flow.db` rather than
// being put into a database that already has a job.
//
// ── A board keeps the original rows, not the derived ones ────────────────────
//
// `dataset_json` stores what arrived plus the field definitions. The normalized
// copy is rebuilt on load from those originals, which means two things: the file
// is smaller, and a later improvement to how a column is read reaches boards
// that were saved before it. The alternative — storing the derived rows — would
// freeze every reading mistake at the moment of saving.
//
// ── The list never carries the rows ──────────────────────────────────────────
//
// `listBoards` reads the summary columns and never `dataset_json`. A gallery of
// twenty boards must not be twenty datasets over the wire, and the counts are
// columns rather than something to compute by parsing every payload.

import type Database from 'better-sqlite3'

const TABLES = [
  `CREATE TABLE IF NOT EXISTS flow_data_flow_boards (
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
    -- How the file was read, so the board can say "read as TSV" when reopened.
    read_json        TEXT,
    created_at       INTEGER NOT NULL,
    updated_at       INTEGER NOT NULL
  )`,
]

const INDEXES = [
  `CREATE INDEX IF NOT EXISTS idx_data_flow_boards_updated
     ON flow_data_flow_boards (updated_at DESC)`,
]

/** Append-only. Each runs inside try/catch because SQLite raises on an ALTER
 *  that has already been applied, and a re-run must be harmless. */
const MIGRATIONS: string[] = []

export function initDataFlowDb(db: Database.Database): void {
  for (const sql of TABLES) db.prepare(sql).run()
  for (const sql of INDEXES) db.prepare(sql).run()
  for (const sql of MIGRATIONS) {
    try { db.prepare(sql).run() } catch { /* column already exists — safe to ignore */ }
  }
}
