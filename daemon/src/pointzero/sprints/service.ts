// daemon/src/pointzero/sprints/service.ts
//
// Sprint persistence. All column handling comes from FIELDS (fields.ts).

import Database from 'better-sqlite3'
import { FIELDS, toRow, fromRow } from './fields.js'
import { initPointZeroDb } from './db.js'

export type Sprint = Record<string, any> & { id: string; title: string; problemStatement: string }

const COLUMNS = FIELDS.map((f) => f.column)
// created_at keeps its first value; every other column takes the new one.
const UPSERT_SQL = `INSERT INTO sprints (${COLUMNS.join(', ')})
  VALUES (${COLUMNS.map(() => '?').join(', ')})
  ON CONFLICT(id) DO UPDATE SET
  ${COLUMNS.filter((c) => c !== 'id' && c !== 'created_at').map((c) => `${c} = excluded.${c}`).join(',\n  ')}`

export class SprintService {
  readonly db: Database.Database

  constructor(dbPathOrDb: string | Database.Database) {
    this.db = typeof dbPathOrDb === 'string' ? new Database(dbPathOrDb) : dbPathOrDb
    initPointZeroDb(this.db)
  }

  listItems(opts: { limit?: number; offset?: number } = {}): Sprint[] {
    const rows = this.db.prepare(`SELECT * FROM sprints ORDER BY created_at DESC LIMIT ? OFFSET ?`)
      .all(opts.limit ?? 100, opts.offset ?? 0) as Record<string, any>[]
    return rows.map((r) => fromRow(r) as Sprint)
  }

  getItem(id: string): Sprint | null {
    const row = this.db.prepare(`SELECT * FROM sprints WHERE id = ?`).get(id) as Record<string, any> | undefined
    return row ? (fromRow(row) as Sprint) : null
  }

  upsertItem(item: Sprint): Sprint {
    this.db.prepare(UPSERT_SQL).run(...toRow(item, new Date().toISOString()))
    return this.getItem(item.id)!
  }

  deleteItem(id: string): boolean {
    return this.db.prepare(`DELETE FROM sprints WHERE id = ?`).run(id).changes > 0
  }

  /** Bulk upsert, for items the browser held while the server was down. */
  importItems(items: Sprint[]): void {
    this.db.transaction(() => { for (const it of items) this.upsertItem(it) })()
  }

  close(): void { this.db.close() }
}
