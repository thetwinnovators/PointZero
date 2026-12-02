// daemon/src/pointzero/migrate/legacyImport.ts
//
// pointzero-allow-retired-names
//   This module, and its tests, are the only PointZero code allowed to name
//   the previous product: it reads that product's data directory and table.
//   scripts/pointzero/check-names.mjs skips files carrying the marker above.
//
// ── What it does ─────────────────────────────────────────────────────────────
// Copies every sprint from the previous product's database
// (~/.flowagent/jobs.db, table venture_flow_items) into PointZero's own
// (~/.pointzero/pointzero.db, table sprints). That file also holds other
// apps' tables, so it is read, never moved, renamed or written.
//
//  1. Back up the legacy database with SQLite's online backup (read-only
//     source) into <home>/backups/, and check the backup: integrity_check
//     must pass and its row count must match the source's.
//  2. In one transaction, copy each row column by column, as stored, into
//     `sprints`. A sprint PointZero already has is never overwritten.
//     schema_version is raised to 3; nothing else is transformed.
//  3. Record what was done in pz_meta. A later start sees the record and does
//     not import again (idempotent). The legacy data is never deleted.
//
// Launch Kits: the previous product only began saving them to its database
// in this release (they lived in browser storage), and it saves them the
// first time its Projects list is opened. So on every start, a PointZero sprint
// with no kit picks one up from the legacy row if one has appeared since.

import Database from 'better-sqlite3'
import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { FIELDS, SCHEMA_VERSION } from '../sprints/fields.js'
import { getMeta, setMeta } from '../sprints/db.js'

export const LEGACY_DB = join(homedir(), '.flowagent', 'jobs.db')
export const LEGACY_TABLE = 'venture_flow_items'

/** PointZero column → legacy column, where they differ. */
const RENAMED: Record<string, string> = { followup_questions: 'followup_questions_json' }
const legacyColumn = (column: string): string => RENAMED[column] ?? column

export interface ImportReport {
  state: 'no-legacy' | 'imported' | 'already-imported'
  source: string
  imported: number
  alreadyPresent: number
  kitsPickedUp: number
  backup: string | null
  at: string | null
}

function stamp(d: Date): string {
  return d.toISOString().replace(/[:.]/g, '-')
}

export async function importLegacySprints(o: {
  db: Database.Database
  home: string
  legacyDbPath?: string
  now?: () => Date
}): Promise<ImportReport> {
  const source = o.legacyDbPath ?? LEGACY_DB
  const now = o.now ?? (() => new Date())
  const base: ImportReport = { state: 'no-legacy', source, imported: 0, alreadyPresent: 0, kitsPickedUp: 0, backup: null, at: null }
  if (!existsSync(source)) return base

  const legacy = new Database(source, { readonly: true, fileMustExist: true })
  try {
    const hasTable = legacy.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(LEGACY_TABLE)
    if (!hasTable) return base
    const legacyCols = new Set((legacy.prepare(`PRAGMA table_info(${LEGACY_TABLE})`).all() as Array<{ name: string }>).map((c) => c.name))

    const doneAt = getMeta(o.db, 'legacy_import_at')
    let report: ImportReport
    if (doneAt) {
      report = { ...base, state: 'already-imported', at: doneAt, backup: getMeta(o.db, 'legacy_import_backup'),
        imported: Number(getMeta(o.db, 'legacy_import_count') ?? 0) }
    } else {
      // 1. Backup, verified before anything is copied.
      const backupDir = join(o.home, 'backups')
      mkdirSync(backupDir, { recursive: true })
      const backup = join(backupDir, `legacy-jobs-${stamp(now())}.db`)
      await legacy.backup(backup)
      const sourceCount = (legacy.prepare(`SELECT COUNT(*) AS n FROM ${LEGACY_TABLE}`).get() as { n: number }).n
      const check = new Database(backup, { readonly: true })
      try {
        const ok = check.pragma('integrity_check', { simple: true })
        const backupCount = (check.prepare(`SELECT COUNT(*) AS n FROM ${LEGACY_TABLE}`).get() as { n: number }).n
        if (ok !== 'ok' || backupCount !== sourceCount) {
          throw new Error(`legacy backup failed verification (integrity: ${ok}, rows ${backupCount}/${sourceCount}); nothing was imported`)
        }
      } finally { check.close() }

      // 2. Copy, as stored.
      const columns = FIELDS.map((f) => f.column)
      const insert = o.db.prepare(`INSERT INTO sprints (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})
        ON CONFLICT(id) DO NOTHING`)
      const rows = legacy.prepare(`SELECT * FROM ${LEGACY_TABLE}`).all() as Record<string, unknown>[]
      let imported = 0
      o.db.transaction(() => {
        for (const row of rows) {
          const values = FIELDS.map((f) => {
            if (f.column === 'schema_version') return SCHEMA_VERSION
            const col = legacyColumn(f.column)
            const v = legacyCols.has(col) ? row[col] : undefined
            if (v != null) return v
            // NOT NULL columns the legacy row lacks (older schema) take their default.
            if (f.sqlDefault != null) return f.sqlDefault.replace(/^'|'$/g, '')
            return null
          })
          imported += insert.run(...values).changes
        }
        const at = now().toISOString()
        setMeta(o.db, 'legacy_import_at', at)
        setMeta(o.db, 'legacy_import_source', source)
        setMeta(o.db, 'legacy_import_count', String(imported))
        setMeta(o.db, 'legacy_import_backup', backup)
      })()
      report = { ...base, state: 'imported', imported, alreadyPresent: rows.length - imported, backup, at: getMeta(o.db, 'legacy_import_at') }
    }

    // Late Launch Kits (see the header): fill only where PointZero has none.
    if (legacyCols.has('build_kit_json')) {
      const kits = legacy.prepare(`SELECT id, build_kit_json FROM ${LEGACY_TABLE} WHERE build_kit_json IS NOT NULL`).all() as Array<{ id: string; build_kit_json: string }>
      const fill = o.db.prepare(`UPDATE sprints SET build_kit_json = ? WHERE id = ? AND build_kit_json IS NULL`)
      o.db.transaction(() => { for (const k of kits) report.kitsPickedUp += fill.run(k.build_kit_json, k.id).changes })()
    }
    return report
  } finally {
    legacy.close()
  }
}
