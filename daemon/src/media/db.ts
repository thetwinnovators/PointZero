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
const CREATE_INDEX = `CREATE INDEX IF NOT EXISTS media_jobs_createdAt_idx ON media_jobs (createdAt DESC)`

export function initMediaDb(db: Database.Database): void {
  db.prepare(CREATE_TABLE).run()
  db.prepare(CREATE_INDEX).run()
}
