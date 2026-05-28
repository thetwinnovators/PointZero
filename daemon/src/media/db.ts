// daemon/src/media/db.ts
import type Database from 'better-sqlite3'

const CREATE_TABLE = `
  CREATE TABLE IF NOT EXISTS media_jobs (
    id             TEXT PRIMARY KEY,
    provider       TEXT NOT NULL,
    providerJobId  TEXT,
    type           TEXT NOT NULL,
    mode           TEXT NOT NULL,
    model          TEXT NOT NULL,
    prompt         TEXT NOT NULL,
    sourceImageUrl TEXT,
    status         TEXT NOT NULL,
    resultUrl      TEXT,
    error          TEXT,
    createdAt      TEXT NOT NULL,
    updatedAt      TEXT NOT NULL
  )
`
const CREATE_INDEX = `CREATE INDEX IF NOT EXISTS media_jobs_createdAt_idx ON media_jobs (createdAt)`

export function initMediaDb(db: Database.Database): void {
  db.prepare(CREATE_TABLE).run()
  db.prepare(CREATE_INDEX).run()
  // Migration: add T2V stage columns (idempotent — SQLite throws if column exists)
  for (const sql of [
    `ALTER TABLE media_jobs ADD COLUMN stillUrl TEXT`,
    `ALTER TABLE media_jobs ADD COLUMN stage1ModelId TEXT`,
    `ALTER TABLE media_jobs ADD COLUMN stage INTEGER DEFAULT 1`,
  ]) {
    try { db.prepare(sql).run() } catch { /* column already exists */ }
  }
}
