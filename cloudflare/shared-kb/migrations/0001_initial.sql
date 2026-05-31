-- FlowAgent Shared KB — initial schema
-- Apply: wrangler d1 migrations apply flowagent-shared-kb --remote

-- Single table for all shared records (topics, documents, manual_content, memory_entries, briefs).
-- table_name column identifies which slice a row belongs to.
CREATE TABLE IF NOT EXISTS shared_records (
  table_name TEXT    NOT NULL,
  id         TEXT    NOT NULL,
  instance   TEXT    NOT NULL,
  data       TEXT    NOT NULL,          -- JSON blob (max 256 KB enforced by worker)
  updated_at INTEGER NOT NULL,          -- Unix ms — last-write-wins conflict resolution
  deleted    INTEGER NOT NULL DEFAULT 0, -- tombstone: 1 = deleted on source instance
  PRIMARY KEY (table_name, id)
);

CREATE INDEX IF NOT EXISTS idx_sr_updated       ON shared_records(updated_at);
CREATE INDEX IF NOT EXISTS idx_sr_table_updated ON shared_records(table_name, updated_at);

-- Per-instance per-minute request counter for rate limiting (240 req/min default).
-- Fails open if missing — worker logs a warning and allows the request.
CREATE TABLE IF NOT EXISTS rate_buckets (
  instance      TEXT    NOT NULL,
  minute_bucket INTEGER NOT NULL,
  count         INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (instance, minute_bucket)
);
