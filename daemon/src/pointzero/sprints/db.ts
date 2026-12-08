// daemon/src/pointzero/sprints/db.ts
//
// The PointZero database: ~/.pointzero/pointzero.db.
//   sprints   one row per sprint; columns generated from FIELDS
//   pz_meta   key/value facts about this database (schema version, what was
//             imported from where and when)

import type Database from 'better-sqlite3'
import { FIELDS, SCHEMA_VERSION, columnSql } from './fields.js'

export function initPointZeroDb(db: Database.Database): void {
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.prepare(`CREATE TABLE IF NOT EXISTS sprints (\n  ${FIELDS.map(columnSql).join(',\n  ')}\n)`).run()

  // Columns added to FIELDS after a database was created are added here. A
  // new NOT NULL column needs a DEFAULT for existing rows, which columnSql
  // gives every NOT NULL field except the required ones.
  const have = new Set((db.prepare(`PRAGMA table_info(sprints)`).all() as Array<{ name: string }>).map((c) => c.name))
  for (const f of FIELDS) {
    if (!have.has(f.column)) db.prepare(`ALTER TABLE sprints ADD COLUMN ${columnSql(f)}`).run()
  }

  // Rows from an earlier schema: the new columns above arrived with their
  // empty defaults, which is all a 3 → 4 upgrade needs.
  // 19 → 20: two new columns with empty lists; no project has questions to ask yet. No data changes.
  // 17 → 18: one new column, empty; no project has researched its client yet.
  // 16 → 17: one new column, empty; the app records what each output was
  // made from on the next save, so nothing is stale at first. No data changes.
  // 15 → 16: one new column, empty; older projects have no approved path
  // (the app derives one when it needs it). No data changes.
  // 14 → 15: three new columns. project_type is filled from project_mode
  // (client_discovery → client, anything else → idea); the start answers
  // and chosen outputs stay empty, since older projects had none.
  db.prepare(`UPDATE sprints SET project_type = CASE WHEN project_mode = 'client_discovery' THEN 'client' ELSE 'idea' END
    WHERE project_type IS NULL AND (schema_version IS NULL OR schema_version < 15)`).run()
  // 11 → 12: two new columns with empty lists; no data changes.
  // 12 → 13: five new columns with empty lists (D3); no data changes.
  // 13 → 14: new columns with empty lists (the Value Proposition Canvas, and
  // D4's personas, journeys, findings and research plan) and one empty; no data changes.
  // 10 → 11: four new columns; project_mode defaults to 'idea', which every
  // earlier project is. No data changes.
  // 9 → 10: one new column with an empty default; older sprints have no
  // record, and the app infers only their analysis stages as AI.
  // 8 → 9: two new columns with empty defaults; no data changes.
  // 7 → 8: three new columns with empty defaults; no data changes.
  // 6 → 7: one new column (copilot_history_json); no data changes.
  // 5 → 6: three new columns with empty defaults; no data changes.
  // 4 → 5: a disposition used to replace the status ('validated', 'parked',
  // 'dropped'), losing whether the run was complete or partial. It moves to
  // the disposition column; the status becomes what the stage data shows.
  db.prepare(`UPDATE sprints
      SET disposition_json = json_object('value', status, 'reason', NULL, 'decidedAt', updated_at),
          status = CASE WHEN stage5_json IS NOT NULL AND stage5_json != 'null' THEN 'complete' ELSE 'partial' END
    WHERE status IN ('validated', 'parked', 'dropped') AND (schema_version IS NULL OR schema_version < 5)`).run()
  db.prepare(`UPDATE sprints SET schema_version = ? WHERE schema_version IS NULL OR schema_version < ?`).run(SCHEMA_VERSION, SCHEMA_VERSION)

  db.prepare(`CREATE INDEX IF NOT EXISTS idx_sprints_status     ON sprints(status)`).run()
  db.prepare(`CREATE INDEX IF NOT EXISTS idx_sprints_created_at ON sprints(created_at DESC)`).run()
  db.prepare(`CREATE TABLE IF NOT EXISTS pz_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`).run()
  db.prepare(`INSERT INTO pz_meta (key, value) VALUES ('schema_version', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(String(SCHEMA_VERSION))
}

export function getMeta(db: Database.Database, key: string): string | null {
  const row = db.prepare(`SELECT value FROM pz_meta WHERE key = ?`).get(key) as { value: string } | undefined
  return row?.value ?? null
}

export function setMeta(db: Database.Database, key: string, value: string): void {
  db.prepare(`INSERT INTO pz_meta (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, value)
}
