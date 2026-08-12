// daemon/src/flow-memory/db.ts
import type Database from 'better-sqlite3'

// Suggestions live in their own table, not as memories with a pending status.
// Keeping them apart is the structural guarantee behind the whole feature: a
// query for usable memory reads `flow_memories`, so an unapproved suggestion
// cannot reach FlowAI's reasoning through a forgotten status filter.
const TABLES = [
  `CREATE TABLE IF NOT EXISTS flow_memories (
    id                TEXT PRIMARY KEY,
    title             TEXT NOT NULL,
    content           TEXT NOT NULL,
    category          TEXT NOT NULL,
    domain            TEXT NOT NULL,
    status            TEXT NOT NULL DEFAULT 'active',
    source_json       TEXT NOT NULL DEFAULT '{}',
    confidence_json   TEXT NOT NULL DEFAULT '{}',
    permission_json   TEXT NOT NULL DEFAULT '{}',
    validation_json   TEXT,
    tags_json         TEXT NOT NULL DEFAULT '[]',
    created_at        TEXT NOT NULL,
    updated_at        TEXT NOT NULL,
    expires_at        TEXT,
    last_used_at      TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS flow_memory_suggestions (
    id                TEXT PRIMARY KEY,
    title             TEXT NOT NULL,
    content           TEXT NOT NULL,
    category          TEXT NOT NULL,
    domain            TEXT NOT NULL,
    rationale         TEXT NOT NULL DEFAULT '',
    evidence_summary  TEXT NOT NULL DEFAULT '',
    confidence_json   TEXT NOT NULL DEFAULT '{}',
    validation_json   TEXT,
    source_json       TEXT NOT NULL DEFAULT '{}',
    tags_json         TEXT NOT NULL DEFAULT '[]',
    status            TEXT NOT NULL DEFAULT 'pending',
    snoozed_until     TEXT,
    conflicts_json    TEXT NOT NULL DEFAULT '[]',
    created_at        TEXT NOT NULL,
    updated_at        TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS flow_memory_audit (
    id         TEXT PRIMARY KEY,
    memory_id  TEXT,
    action     TEXT NOT NULL,
    actor      TEXT NOT NULL,
    reason     TEXT,
    timestamp  TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS flow_memory_settings (
    id           INTEGER PRIMARY KEY CHECK (id = 1),
    payload_json TEXT NOT NULL,
    updated_at   TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS flow_research_topics (
    id                 TEXT PRIMARY KEY,
    name               TEXT NOT NULL,
    description        TEXT,
    category           TEXT NOT NULL,
    source             TEXT NOT NULL,
    status             TEXT NOT NULL DEFAULT 'active',
    monitoring_enabled INTEGER NOT NULL DEFAULT 1,
    permission_status  TEXT NOT NULL,
    confidence_score   REAL,
    created_at         TEXT NOT NULL,
    updated_at         TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS flow_memory_trend_signals (
    id           TEXT PRIMARY KEY,
    subject      TEXT NOT NULL,
    kind         TEXT NOT NULL,
    weight       REAL NOT NULL DEFAULT 1,
    occurred_at  TEXT NOT NULL,
    metadata_json TEXT
  )`,
  // Categories the user declined for a specific subject, so the same topic is
  // not re-suggested forever.
  `CREATE TABLE IF NOT EXISTS flow_memory_declined (
    subject     TEXT PRIMARY KEY,
    declined_at TEXT NOT NULL
  )`,
]

const INDEXES = [
  `CREATE INDEX IF NOT EXISTS flow_memories_status_idx   ON flow_memories (status)`,
  `CREATE INDEX IF NOT EXISTS flow_memories_category_idx ON flow_memories (category)`,
  `CREATE INDEX IF NOT EXISTS flow_memories_domain_idx   ON flow_memories (domain)`,
  `CREATE INDEX IF NOT EXISTS flow_sugg_status_idx       ON flow_memory_suggestions (status)`,
  `CREATE INDEX IF NOT EXISTS flow_audit_memory_idx      ON flow_memory_audit (memory_id)`,
  `CREATE INDEX IF NOT EXISTS flow_audit_ts_idx          ON flow_memory_audit (timestamp)`,
  `CREATE INDEX IF NOT EXISTS flow_trend_subject_idx     ON flow_memory_trend_signals (subject)`,
]

export function migrateFlowMemory(db: Database.Database): void {
  for (const sql of TABLES) db.exec(sql)
  for (const sql of INDEXES) db.exec(sql)
}
