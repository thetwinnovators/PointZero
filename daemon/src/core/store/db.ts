// daemon/src/core/store/db.ts
//
// Schema for the FlowAgent OS records.
//
// One SQLite file per domain is the convention here (`flow-trade.db`,
// `knowledge.db`, `learning-graph.db`), so the OS-level records get
// `flow-os.db` rather than being scattered into the domain databases that
// already exist. Nothing in this file touches those; §6.2 rules out disturbing
// working storage, and the Context Graph in particular is reused as it stands.
//
// Migration style follows `daemon/src/flowtask/db.ts` exactly: declarative
// TABLES and INDEXES arrays plus an append-only MIGRATIONS array of
// `ALTER TABLE … ADD COLUMN` executed inside try/catch, since SQLite raises
// "duplicate column name" when one has already been applied. No version
// stepping, nothing destructive, and safe to run on every boot.
//
// Columns ending `_json` hold JSON-encoded arrays or objects. The repository
// layer is the only place that encodes and decodes them, so a malformed value
// cannot reach a caller as a string that was supposed to be a list.

import type Database from 'better-sqlite3'

const TABLES = [
  `CREATE TABLE IF NOT EXISTS flow_goals (
     id                 TEXT PRIMARY KEY,
     title              TEXT NOT NULL,
     description        TEXT,
     area               TEXT NOT NULL,
     status             TEXT NOT NULL,
     target_metric      TEXT,
     target_value       REAL,
     current_value      REAL,
     unit               TEXT,
     priority           TEXT NOT NULL,
     linked_entity_ids_json TEXT NOT NULL DEFAULT '[]',
     created_at         TEXT NOT NULL,
     updated_at         TEXT NOT NULL,
     due_at             TEXT
   )`,

  `CREATE TABLE IF NOT EXISTS flow_plans (
     id                 TEXT PRIMARY KEY,
     objective          TEXT NOT NULL,
     goal_ids_json      TEXT NOT NULL DEFAULT '[]',
     task_id            TEXT,
     expected_outcome   TEXT,
     constraints_json   TEXT NOT NULL DEFAULT '[]',
     required_approvals_json TEXT NOT NULL DEFAULT '[]',
     status             TEXT NOT NULL,
     revisions_json     TEXT NOT NULL DEFAULT '[]',
     created_at         TEXT NOT NULL,
     updated_at         TEXT NOT NULL
   )`,

  `CREATE TABLE IF NOT EXISTS flow_plan_steps (
     id                 TEXT PRIMARY KEY,
     plan_id            TEXT NOT NULL,
     order_index        INTEGER NOT NULL,
     objective          TEXT NOT NULL,
     assigned_agent_id  TEXT,
     required_tool_ids_json TEXT NOT NULL DEFAULT '[]',
     depends_on_json    TEXT NOT NULL DEFAULT '[]',
     completion_criteria_json TEXT NOT NULL DEFAULT '[]',
     status             TEXT NOT NULL,
     task_id            TEXT,
     result_summary     TEXT,
     created_at         TEXT NOT NULL,
     updated_at         TEXT NOT NULL
   )`,

  // The OS task table. Deliberately separate from `flow_tasks` in jobs.db:
  // that one is the user's scheduled-job system with its own lifecycle and
  // scheduler reading it. Merging them would mean migrating live rows onto a
  // different status vocabulary, which §6.2 rules out. They are bridged by an
  // adapter instead.
  `CREATE TABLE IF NOT EXISTS os_tasks (
     id                 TEXT PRIMARY KEY,
     title              TEXT NOT NULL,
     type               TEXT NOT NULL,
     objective          TEXT NOT NULL,
     requested_by       TEXT NOT NULL,
     status             TEXT NOT NULL,
     priority           TEXT NOT NULL,
     assigned_agent_id  TEXT,
     parent_task_id     TEXT,
     goal_ids_json      TEXT NOT NULL DEFAULT '[]',
     related_entity_ids_json TEXT NOT NULL DEFAULT '[]',
     inputs_json        TEXT NOT NULL DEFAULT '{}',
     outputs_json       TEXT,
     required_permissions_json TEXT NOT NULL DEFAULT '[]',
     approval_request_id TEXT,
     plan_id            TEXT,
     current_step_id    TEXT,
     progress           REAL,
     status_message     TEXT,
     dependencies_json  TEXT NOT NULL DEFAULT '[]',
     attempts           INTEGER NOT NULL DEFAULT 0,
     started_at         TEXT,
     completed_at       TEXT,
     created_at         TEXT NOT NULL,
     updated_at         TEXT NOT NULL,
     error_json         TEXT
   )`,

  `CREATE TABLE IF NOT EXISTS agent_runs (
     id                 TEXT PRIMARY KEY,
     agent_id           TEXT NOT NULL,
     task_id            TEXT NOT NULL,
     parent_run_id      TEXT,
     status             TEXT NOT NULL,
     started_at         TEXT NOT NULL,
     completed_at       TEXT,
     tools_used_json    TEXT NOT NULL DEFAULT '[]',
     permission_checks_json TEXT NOT NULL DEFAULT '[]',
     input_summary      TEXT,
     output_summary     TEXT,
     error              TEXT
   )`,

  // Append-only. There is no UPDATE statement for this table anywhere in the
  // repository layer, which is what makes it a record rather than a cache.
  `CREATE TABLE IF NOT EXISTS flow_events (
     id                 TEXT PRIMARY KEY,
     type               TEXT NOT NULL,
     actor_type         TEXT NOT NULL,
     actor_id           TEXT NOT NULL,
     task_id            TEXT,
     goal_id            TEXT,
     entity_ids_json    TEXT NOT NULL DEFAULT '[]',
     title              TEXT NOT NULL,
     summary            TEXT,
     metadata_json      TEXT,
     created_at         TEXT NOT NULL
   )`,

  `CREATE TABLE IF NOT EXISTS approval_requests (
     id                 TEXT PRIMARY KEY,
     title              TEXT NOT NULL,
     description        TEXT NOT NULL,
     requested_by_agent_id TEXT NOT NULL,
     related_task_id    TEXT,
     related_goal_ids_json TEXT NOT NULL DEFAULT '[]',
     action_type        TEXT NOT NULL,
     risk_level         TEXT NOT NULL,
     proposed_action_json TEXT NOT NULL,
     action_fingerprint TEXT NOT NULL,
     evidence_refs_json TEXT NOT NULL DEFAULT '[]',
     expected_outcome   TEXT,
     risks_json         TEXT NOT NULL DEFAULT '[]',
     reason_required    TEXT NOT NULL,
     status             TEXT NOT NULL,
     requested_at       TEXT NOT NULL,
     resolved_at        TEXT,
     expires_at         TEXT,
     user_note          TEXT
   )`,

  // Also append-only.
  `CREATE TABLE IF NOT EXISTS audit_records (
     id                 TEXT PRIMARY KEY,
     at                 TEXT NOT NULL,
     actor_type         TEXT NOT NULL,
     actor_id           TEXT NOT NULL,
     agent_id           TEXT,
     task_id            TEXT,
     agent_run_id       TEXT,
     action             TEXT NOT NULL,
     target             TEXT,
     context_refs_json  TEXT NOT NULL DEFAULT '[]',
     tools_used_json    TEXT NOT NULL DEFAULT '[]',
     permission_checked TEXT,
     approval_decision  TEXT,
     result             TEXT NOT NULL,
     error              TEXT,
     retries            INTEGER NOT NULL DEFAULT 0,
     memory_candidate_ids_json TEXT NOT NULL DEFAULT '[]',
     graph_update_ids_json TEXT NOT NULL DEFAULT '[]'
   )`,

  `CREATE TABLE IF NOT EXISTS flow_evidence (
     id                 TEXT PRIMARY KEY,
     claim              TEXT NOT NULL,
     stance             TEXT NOT NULL,
     kind               TEXT NOT NULL,
     source_ref         TEXT NOT NULL,
     excerpt            TEXT,
     reliability        REAL NOT NULL,
     related_entity_ids_json TEXT NOT NULL DEFAULT '[]',
     goal_ids_json      TEXT NOT NULL DEFAULT '[]',
     created_by_agent_id TEXT,
     task_id            TEXT,
     created_at         TEXT NOT NULL
   )`,

  `CREATE TABLE IF NOT EXISTS flow_decisions (
     id                 TEXT PRIMARY KEY,
     question           TEXT NOT NULL,
     context            TEXT NOT NULL,
     goal_ids_json      TEXT NOT NULL DEFAULT '[]',
     related_task_ids_json TEXT NOT NULL DEFAULT '[]',
     related_entity_ids_json TEXT NOT NULL DEFAULT '[]',
     options_json       TEXT NOT NULL DEFAULT '[]',
     evidence_refs_json TEXT NOT NULL DEFAULT '[]',
     assumptions_json   TEXT NOT NULL DEFAULT '[]',
     risks_json         TEXT NOT NULL DEFAULT '[]',
     critic_review_id   TEXT,
     recommendation     TEXT,
     confidence         REAL,
     user_decision      TEXT,
     outcome_id         TEXT,
     lesson_id          TEXT,
     status             TEXT NOT NULL,
     created_at         TEXT NOT NULL,
     updated_at         TEXT NOT NULL
   )`,

  `CREATE TABLE IF NOT EXISTS flow_outcomes (
     id                 TEXT PRIMARY KEY,
     decision_id        TEXT,
     experiment_id      TEXT,
     task_id            TEXT,
     summary            TEXT NOT NULL,
     expected           TEXT,
     actual             TEXT NOT NULL,
     verdict            TEXT NOT NULL,
     measurements_json  TEXT NOT NULL DEFAULT '[]',
     goal_ids_json      TEXT NOT NULL DEFAULT '[]',
     recorded_at        TEXT NOT NULL
   )`,

  `CREATE TABLE IF NOT EXISTS flow_lessons (
     id                 TEXT PRIMARY KEY,
     statement          TEXT NOT NULL,
     outcome_ids_json   TEXT NOT NULL DEFAULT '[]',
     evidence_refs_json TEXT NOT NULL DEFAULT '[]',
     confidence         REAL NOT NULL,
     supporting_outcome_count INTEGER NOT NULL DEFAULT 0,
     goal_ids_json      TEXT NOT NULL DEFAULT '[]',
     related_entity_ids_json TEXT NOT NULL DEFAULT '[]',
     status             TEXT NOT NULL,
     created_at         TEXT NOT NULL,
     updated_at         TEXT NOT NULL
   )`,

  `CREATE TABLE IF NOT EXISTS flow_experiments (
     id                 TEXT PRIMARY KEY,
     title              TEXT NOT NULL,
     domain             TEXT NOT NULL,
     hypothesis         TEXT NOT NULL,
     expected_outcome   TEXT NOT NULL,
     variables_json     TEXT NOT NULL DEFAULT '[]',
     constraints_json   TEXT NOT NULL DEFAULT '[]',
     success_criteria_json TEXT NOT NULL DEFAULT '[]',
     failure_criteria_json TEXT NOT NULL DEFAULT '[]',
     execution_plan_json TEXT NOT NULL DEFAULT '[]',
     measurements_json  TEXT NOT NULL DEFAULT '[]',
     status             TEXT NOT NULL,
     result             TEXT,
     interpretation     TEXT,
     confidence         REAL,
     outcome_id         TEXT,
     linked_goal_ids_json TEXT NOT NULL DEFAULT '[]',
     linked_task_ids_json TEXT NOT NULL DEFAULT '[]',
     created_at         TEXT NOT NULL,
     updated_at         TEXT NOT NULL
   )`,

  `CREATE TABLE IF NOT EXISTS critic_reviews (
     id                 TEXT PRIMARY KEY,
     claim              TEXT NOT NULL,
     supporting_evidence_json TEXT NOT NULL DEFAULT '[]',
     contradicting_evidence_json TEXT NOT NULL DEFAULT '[]',
     assumptions_json   TEXT NOT NULL DEFAULT '[]',
     risks_json         TEXT NOT NULL DEFAULT '[]',
     alternative_explanations_json TEXT NOT NULL DEFAULT '[]',
     confidence         REAL NOT NULL,
     recommendation     TEXT NOT NULL,
     recommended_next_test TEXT,
     subject_type       TEXT NOT NULL,
     subject_id         TEXT NOT NULL,
     created_at         TEXT NOT NULL
   )`,

  `CREATE TABLE IF NOT EXISTS memory_candidates (
     id                 TEXT PRIMARY KEY,
     type               TEXT NOT NULL,
     statement          TEXT NOT NULL,
     reason             TEXT NOT NULL,
     evidence_refs_json TEXT NOT NULL DEFAULT '[]',
     created_by_agent_id TEXT,
     created_by_actor   TEXT NOT NULL,
     task_id            TEXT,
     confidence         REAL NOT NULL,
     goal_ids_json      TEXT NOT NULL DEFAULT '[]',
     related_entity_ids_json TEXT NOT NULL DEFAULT '[]',
     decision_ids_json  TEXT NOT NULL DEFAULT '[]',
     lifecycle          TEXT NOT NULL,
     approval_request_id TEXT,
     approved_at        TEXT,
     approved_by        TEXT,
     revalidate_after   TEXT,
     created_at         TEXT NOT NULL,
     updated_at         TEXT NOT NULL
   )`,
]

const INDEXES = [
  `CREATE INDEX IF NOT EXISTS idx_goals_status      ON flow_goals(status)`,
  `CREATE INDEX IF NOT EXISTS idx_plan_steps_plan   ON flow_plan_steps(plan_id, order_index)`,
  `CREATE INDEX IF NOT EXISTS idx_os_tasks_status   ON os_tasks(status, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_os_tasks_parent   ON os_tasks(parent_task_id)`,
  `CREATE INDEX IF NOT EXISTS idx_os_tasks_agent    ON os_tasks(assigned_agent_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_runs_task         ON agent_runs(task_id, started_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_runs_agent        ON agent_runs(agent_id, started_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_events_created    ON flow_events(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_events_type       ON flow_events(type, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_events_task       ON flow_events(task_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_approvals_status  ON approval_requests(status, requested_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_at          ON audit_records(at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_task        ON audit_records(task_id, at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_evidence_task     ON flow_evidence(task_id)`,
  `CREATE INDEX IF NOT EXISTS idx_decisions_status  ON flow_decisions(status, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_outcomes_decision ON flow_outcomes(decision_id)`,
  `CREATE INDEX IF NOT EXISTS idx_memory_lifecycle  ON memory_candidates(lifecycle, updated_at DESC)`,
]

/** Append only. Never edit or remove an entry — an applied migration that
 *  disappears from this list leaves databases in states nothing accounts for. */
const MIGRATIONS: string[] = [
  // Supersession: why a task was set aside, and whether its records may still
  // be learned from. A column rather than a flag inside status_message, because
  // the learning chain branches on it.
  `ALTER TABLE os_tasks ADD COLUMN supersession_json TEXT`,
  // What a run was short of, recorded on completed runs as well as blocked
  // ones. Its own column rather than a note inside output_summary, because the
  // blockage report reads it as data — parsing it back out of a human sentence
  // would break the first time somebody reworded one.
  `ALTER TABLE agent_runs ADD COLUMN shortfall_json TEXT`,
]

export function initFlowOsDb(db: Database.Database): void {
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  for (const sql of TABLES)  db.prepare(sql).run()
  for (const sql of INDEXES) db.prepare(sql).run()
  for (const sql of MIGRATIONS) {
    try { db.prepare(sql).run() } catch { /* column already exists — safe to ignore */ }
  }
}

// ── JSON column helpers ──────────────────────────────────────────────────────

/**
 * Decode a `_json` column.
 *
 * A corrupt or missing value returns the fallback rather than throwing. The
 * alternative is that one bad row takes down every list query that touches the
 * table — and these columns hold things like `goalIds`, where an empty list is
 * a survivable answer and a crash is not.
 */
export function readJson<T>(raw: unknown, fallback: T): T {
  if (raw == null) return fallback
  try {
    const parsed = JSON.parse(String(raw))
    return parsed == null ? fallback : parsed as T
  } catch {
    return fallback
  }
}

export function writeJson(value: unknown): string {
  return JSON.stringify(value ?? null)
}

/** SQLite has no boolean type. */
export const toDbBool = (v: boolean | undefined): number => (v ? 1 : 0)
export const fromDbBool = (v: unknown): boolean => v === 1 || v === true
