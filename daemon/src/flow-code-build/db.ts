// daemon/src/flow-code-build/db.ts
//
// Schema for Flow Code › Build. M1 needs only the two tables the execution
// engine cannot work without: the record of what was asked and decided, and
// the grants that let a repeat of the same action through without asking again.
//
// Approvals are stored, not just held in memory, for one reason: a decision is
// the user's, and a run that is cancelled or a daemon that restarts must not
// quietly lose the fact that something was denied. The run record is also the
// only place anyone can later check what a build was allowed to do.

import type Database from 'better-sqlite3'

const TABLES = [
  // One row per request. `key` is the grant identity from commandTiers
  // (`npm:install`), deliberately narrower than the command name so that
  // allowing one npm subcommand does not allow the rest of npm.
  `CREATE TABLE IF NOT EXISTS fcb_approvals (
    id          TEXT PRIMARY KEY,
    run_id      TEXT NOT NULL,
    project_id  TEXT NOT NULL,
    key         TEXT NOT NULL,
    action      TEXT NOT NULL,
    reason      TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'pending',
    created_at  TEXT NOT NULL,
    decided_at  TEXT
  )`,

  // A "Allow for project" grant. Scoped to the project rather than the run,
  // because the user is answering about the project's workspace, not about one
  // attempt at it.
  `CREATE TABLE IF NOT EXISTS fcb_permissions (
    project_id  TEXT NOT NULL,
    key         TEXT NOT NULL,
    granted_at  TEXT NOT NULL,
    PRIMARY KEY (project_id, key)
  )`,
]

const INDEXES = [
  `CREATE INDEX IF NOT EXISTS fcb_approvals_run_idx    ON fcb_approvals (run_id)`,
  `CREATE INDEX IF NOT EXISTS fcb_approvals_status_idx ON fcb_approvals (status)`,
]

export function migrateFlowCodeBuild(db: Database.Database): void {
  for (const sql of TABLES) db.exec(sql)
  for (const sql of INDEXES) db.exec(sql)
}
