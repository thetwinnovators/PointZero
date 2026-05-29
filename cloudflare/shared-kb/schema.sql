-- Run: wrangler d1 execute flowagent-shared-kb --file=schema.sql

CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY,
  instance TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_topics_updated ON topics(updated_at);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  instance TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_documents_updated ON documents(updated_at);

CREATE TABLE IF NOT EXISTS manual_content (
  id TEXT PRIMARY KEY,
  instance TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS memory_entries (
  id TEXT PRIMARY KEY,
  instance TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS briefs (
  id TEXT PRIMARY KEY,
  instance TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS url_scans (
  url_hash TEXT PRIMARY KEY,
  result_json TEXT NOT NULL,
  checked_at INTEGER NOT NULL
);
