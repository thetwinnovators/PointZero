// daemon/src/venture-intel/db.ts
import type Database from 'better-sqlite3'

// Problems live in their own table and are only written after approval.
// Candidates that have not been approved are clusters — never problems with a
// pending flag — so a query for "what Venture Flow is working on" cannot
// accidentally return something the user never agreed to.
const TABLES = [
  `CREATE TABLE IF NOT EXISTS venture_signals (
    id            TEXT PRIMARY KEY,
    raw           TEXT NOT NULL,
    subject       TEXT NOT NULL,
    types_json    TEXT NOT NULL DEFAULT '[]',
    source        TEXT NOT NULL,
    source_ref    TEXT,
    severity      TEXT NOT NULL DEFAULT 'info',
    occurred_at   TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    cluster_id    TEXT,
    metadata_json TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS venture_clusters (
    id                     TEXT PRIMARY KEY,
    label                  TEXT NOT NULL,
    subject_key            TEXT NOT NULL,
    types_json             TEXT NOT NULL DEFAULT '[]',
    maturity               TEXT NOT NULL DEFAULT 'single_observation',
    signal_count           INTEGER NOT NULL DEFAULT 0,
    distinct_days          INTEGER NOT NULL DEFAULT 0,
    source_families_json   TEXT NOT NULL DEFAULT '[]',
    contradiction_searched INTEGER NOT NULL DEFAULT 0,
    contradictions_json    TEXT NOT NULL DEFAULT '[]',
    status                 TEXT NOT NULL DEFAULT 'open',
    first_seen             TEXT NOT NULL,
    last_seen              TEXT NOT NULL,
    updated_at             TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS venture_problems (
    id             TEXT PRIMARY KEY,
    cluster_id     TEXT,
    title          TEXT NOT NULL,
    payload_json   TEXT NOT NULL,
    status         TEXT NOT NULL DEFAULT 'proposed',
    maturity       TEXT NOT NULL,
    confidence     REAL NOT NULL DEFAULT 0,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS venture_solutions (
    id                TEXT PRIMARY KEY,
    title             TEXT NOT NULL,
    payload_json      TEXT NOT NULL,
    patterns_approved INTEGER NOT NULL DEFAULT 0,
    outcome_status    TEXT NOT NULL DEFAULT 'ongoing',
    recorded_at       TEXT NOT NULL,
    created_at        TEXT NOT NULL,
    updated_at        TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS venture_recommendations (
    id           TEXT PRIMARY KEY,
    problem_id   TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'pending',
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS venture_outcomes (
    id           TEXT PRIMARY KEY,
    problem_id   TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    recorded_at  TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS venture_intel_audit (
    id           TEXT PRIMARY KEY,
    subject_id   TEXT,
    subject_kind TEXT,
    action       TEXT NOT NULL,
    actor        TEXT NOT NULL,
    reason       TEXT,
    timestamp    TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS venture_intel_settings (
    id           INTEGER PRIMARY KEY CHECK (id = 1),
    payload_json TEXT NOT NULL,
    updated_at   TEXT NOT NULL
  )`,
  // Subjects the user has told us not to raise again.
  `CREATE TABLE IF NOT EXISTS venture_intel_dismissed (
    subject_key  TEXT PRIMARY KEY,
    reason       TEXT,
    dismissed_at TEXT NOT NULL
  )`,
]

const INDEXES = [
  `CREATE INDEX IF NOT EXISTS vi_signals_subject_idx ON venture_signals (subject)`,
  `CREATE INDEX IF NOT EXISTS vi_signals_cluster_idx ON venture_signals (cluster_id)`,
  `CREATE INDEX IF NOT EXISTS vi_signals_time_idx    ON venture_signals (occurred_at)`,
  `CREATE INDEX IF NOT EXISTS vi_clusters_key_idx    ON venture_clusters (subject_key)`,
  `CREATE INDEX IF NOT EXISTS vi_clusters_status_idx ON venture_clusters (status)`,
  `CREATE INDEX IF NOT EXISTS vi_problems_status_idx ON venture_problems (status)`,
  `CREATE INDEX IF NOT EXISTS vi_recs_status_idx     ON venture_recommendations (status)`,
  `CREATE INDEX IF NOT EXISTS vi_audit_ts_idx        ON venture_intel_audit (timestamp)`,
  `CREATE INDEX IF NOT EXISTS vi_audit_subject_idx   ON venture_intel_audit (subject_id)`,
]

export function migrateVentureIntel(db: Database.Database): void {
  for (const sql of TABLES) db.exec(sql)
  for (const sql of INDEXES) db.exec(sql)
}
