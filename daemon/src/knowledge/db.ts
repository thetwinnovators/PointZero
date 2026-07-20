// daemon/src/knowledge/db.ts
// Schema for the knowledge store (documents + folders) — Phase 1 of the
// localStorage → SQLite persistence migration (docs/flowmap-sqlite-migration-plan.md).
//
// Portability rules (per the migration plan):
// - Postgres-portable types only: TEXT / INTEGER / REAL.
// - ISO-8601 strings for all timestamps.
// - No WITHOUT ROWID / STRICT / FTS5 in canonical tables.
// - raw_json holds the FULL frontend object verbatim so no field is ever lost;
//   promoted columns exist purely for querying.
import type Database from 'better-sqlite3'

export function initKnowledgeDb(db: Database.Database): void {
  // Folders mirror the frontend folder objects ({ id, name, createdAt,
  // shared?, …patch fields }). parent_id / sort_order deliberately omitted —
  // the frontend has no folder nesting or manual ordering today; raw_json
  // future-proofs any field added later.
  db.prepare(`CREATE TABLE IF NOT EXISTS folders (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT,
    shared     INTEGER NOT NULL DEFAULT 0,
    raw_json   TEXT NOT NULL
  )`).run()

  // Documents: raw_json is the merged frontend object — DocumentMeta plus a
  // `content` key holding the documentContents entry ({ plainText, raw,
  // normalizedMarkdown }). `content` column promotes plainText for querying;
  // `source` promotes meta.sourceType.
  db.prepare(`CREATE TABLE IF NOT EXISTS documents (
    id         TEXT PRIMARY KEY,
    title      TEXT NOT NULL,
    folder_id  TEXT,
    content    TEXT,
    excerpt    TEXT,
    tags_json  TEXT NOT NULL DEFAULT '[]',
    source     TEXT,
    url        TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT,
    raw_json   TEXT NOT NULL
  )`).run()

  db.prepare(`CREATE INDEX IF NOT EXISTS idx_knowledge_documents_folder  ON documents(folder_id)`).run()
  db.prepare(`CREATE INDEX IF NOT EXISTS idx_knowledge_documents_created ON documents(created_at DESC)`).run()

  db.prepare(`CREATE TABLE IF NOT EXISTS schema_meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`).run()
  db.prepare(`INSERT OR IGNORE INTO schema_meta(key, value) VALUES ('schema_version', '1')`).run()
}
