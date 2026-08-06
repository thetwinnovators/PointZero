// daemon/src/venture-flow/db.ts
import type Database from 'better-sqlite3'

export function initVentureFlowDb(db: Database.Database): void {
  // Base table (existing rows preserved by IF NOT EXISTS)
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

  // ── Additive migrations: stage payloads ────────────────────────────────
  // SQLite ALTER TABLE ADD COLUMN is safe and idempotent-via-try/catch.
  // We wrap each in its own try because PRAGMA table_info() lookups
  // would be more code for the same effect.
  const addColumn = (sql: string) => {
    try { db.prepare(sql).run() } catch (e: any) {
      // SQLite throws "duplicate column name" if it already exists — ignore.
      if (!String(e?.message || '').includes('duplicate column name')) throw e
    }
  }

  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN stage1_json        TEXT`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN stage2_json        TEXT`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN stage3_json        TEXT`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN stage4_json        TEXT`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN stage5_json        TEXT`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN stage6_json        TEXT`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN stage_errors_json  TEXT NOT NULL DEFAULT '{}'`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN stage_raw_json     TEXT NOT NULL DEFAULT '{}'`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN composite_score    REAL`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN schema_version     INTEGER NOT NULL DEFAULT 2`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN deep_research_enabled INTEGER NOT NULL DEFAULT 0`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN source             TEXT`)

  // ── Additive migrations: AI-generated free-text fields ────────────────
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN ai_concept           TEXT`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN user_testing_notes   TEXT`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN prd_notes            TEXT`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN tech_spec_notes      TEXT`)

  // ── Additive migrations: problem-discovery persistence ────────────────
  // The sprint's "PRIMARY EVIDENCE" (follow-up questions + target-user
  // interview answers) used to live only in React state and was dropped by
  // the PUT allowlist. Both are plain text.
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN followup_questions_json TEXT`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN problem_discovery       TEXT`)

  // ── Additive migrations: deterministic verdict (spec §3.2) ────────────
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN verdict           TEXT`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN verdict_rationale TEXT`)

  // ── Additive migrations: competitive research ─────────────────────────
  // Markdown synthesized from live SearXNG results with [n] citations
  // (model-memory claims labeled unverified). User-editable free text.
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN competitive_research TEXT`)

  // ── Additive migrations: intent-driven discovery ──────────────────────
  // The pressure-test that runs BEFORE the venture stages: intent ladder,
  // anti-goals + guardrails, futures wheel, verdict. Markdown for the human;
  // the parsed structured slice is what the Venture flow consumes.
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN intent_discovery TEXT`)

  // ── Additive migrations: Build Kit state ──────────────────────────────
  // { generatedAt, documents: [ids], tasksCreated } — the launch-kit record
  // for BUILD/VALIDATE ideas. JSON blob; frontend currently falls back to
  // localStorage when this column is absent (pre-upgrade daemons).
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN build_kit_json TEXT`)
}
