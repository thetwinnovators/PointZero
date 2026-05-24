// daemon/src/venture-flow/db.ts
import type Database from 'better-sqlite3'

export function initVentureFlowDb(db: Database.Database): void {
  db.prepare(`CREATE TABLE IF NOT EXISTS venture_flow_items (
    id                    TEXT PRIMARY KEY,
    title                 TEXT NOT NULL,
    problem_statement     TEXT NOT NULL,
    status                TEXT NOT NULL DEFAULT 'draft',
    wedge                 TEXT,
    idea_score            INTEGER,
    short_summary         TEXT,
    concept_title         TEXT,
    markdown_output       TEXT,
    assumptions_json      TEXT NOT NULL DEFAULT '[]',
    evidence_summary_json TEXT NOT NULL DEFAULT '[]',
    tools_used_json       TEXT NOT NULL DEFAULT '[]',
    run_logs_json         TEXT NOT NULL DEFAULT '[]',
    error_message         TEXT,
    created_at            TEXT NOT NULL,
    updated_at            TEXT NOT NULL
  )`).run()

  db.prepare(`CREATE INDEX IF NOT EXISTS idx_vfi_status     ON venture_flow_items(status)`).run()
  db.prepare(`CREATE INDEX IF NOT EXISTS idx_vfi_created_at ON venture_flow_items(created_at DESC)`).run()
}
