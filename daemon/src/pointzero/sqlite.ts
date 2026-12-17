// daemon/src/pointzero/sqlite.ts — PointZero's database, on Node's built-in
// SQLite (node:sqlite).
//
// Until 2026-12-17 the server used the better-sqlite3 add-on, a separately
// compiled .node file. Windows App Control started blocking that file, and the
// server could not start (user, 2026-12-17: "Switch the database"). node:sqlite
// is part of Node itself, so nothing extra is loaded. The files on disk are the
// same SQLite format: existing projects open unchanged.
//
// This keeps the small part of the better-sqlite3 surface PointZero uses, so
// the rest of the server reads as before: prepare(...).get/all/run, exec,
// pragma (with { simple }), transaction(fn) (nested ones become savepoints),
// backup(file) and close. Rows come back as plain objects.

import type { DatabaseSync as DatabaseSyncT, StatementSync } from 'node:sqlite'
import { existsSync } from 'node:fs'

// Fetched from Node at run time: the test runner's bundler does not know
// node:sqlite (it has no un-prefixed name) and would look for a file instead.
const { DatabaseSync, backup: sqliteBackup } = (process as unknown as { getBuiltinModule(id: string): unknown })
  .getBuiltinModule('node:sqlite') as typeof import('node:sqlite')

type Value = null | number | bigint | string | NodeJS.ArrayBufferView
type Row = Record<string, any>

export interface RunResult { changes: number; lastInsertRowid: number | bigint }
export interface OpenOptions { readonly?: boolean; fileMustExist?: boolean }

/** node:sqlite returns null-prototype rows; the server expects plain objects. */
const plain = (row: unknown): Row | undefined => (row == null ? undefined : { ...(row as Row) })

class Statement {
  constructor(private readonly s: StatementSync) {}
  run(...params: Value[]): RunResult {
    const r = this.s.run(...params)
    return { changes: Number(r.changes), lastInsertRowid: r.lastInsertRowid }
  }
  get(...params: Value[]): any {
    return plain(this.s.get(...params))
  }
  all(...params: Value[]): any[] {
    return this.s.all(...params).map((r) => plain(r) as Row)
  }
}

class Database {
  private readonly d: DatabaseSyncT
  private depth = 0
  readonly name: string

  constructor(file = ':memory:', o: OpenOptions = {}) {
    // better-sqlite3's fileMustExist: never create an empty database by mistake.
    if (o.fileMustExist && file !== ':memory:' && !existsSync(file)) throw new Error(`unable to open database file: ${file}`)
    this.d = new DatabaseSync(file, { readOnly: !!o.readonly })
    this.name = file
  }

  get open(): boolean { return this.d.isOpen }
  get inTransaction(): boolean { return this.d.isTransaction }

  prepare(sql: string): Statement {
    return new Statement(this.d.prepare(sql))
  }

  exec(sql: string): this {
    this.d.exec(sql)
    return this
  }

  /** `pragma('journal_mode = WAL')` gives the rows; `{ simple: true }` gives the first value. */
  pragma(source: string, o: { simple?: boolean } = {}): any {
    const rows = this.d.prepare(`PRAGMA ${source}`).all().map((r) => plain(r) as Row)
    if (!o.simple) return rows
    const first = rows[0]
    return first ? Object.values(first)[0] : undefined
  }

  /** Wraps fn so it runs all-or-nothing; a transaction inside another becomes a savepoint. */
  transaction<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
    return (...args: A): R => {
      const sp = this.depth > 0 ? `pz_sp_${this.depth}` : null
      this.d.exec(sp ? `SAVEPOINT ${sp}` : 'BEGIN')
      this.depth++
      const undo = () => {
        try { this.d.exec(sp ? `ROLLBACK TO ${sp}; RELEASE ${sp}` : 'ROLLBACK') } catch { /* already rolled back */ }
      }
      let result: R
      try {
        result = fn(...args)
      } catch (e) {
        this.depth--
        undo()
        throw e
      }
      this.depth--
      try {
        this.d.exec(sp ? `RELEASE ${sp}` : 'COMMIT')
      } catch (e) {
        undo()
        throw e
      }
      return result
    }
  }

  /**
   * A consistent copy of the whole database in `file`, taken while it stays open.
   * `progress` keeps better-sqlite3's meaning: it returns how many pages each step
   * copies (the backup service asks for everything at once, so steady saves from
   * another connection cannot keep restarting the copy). Without it, 100 per step.
   */
  async backup(file: string, o: { progress?: (info: { totalPages: number; remainingPages: number }) => number } = {}): Promise<void> {
    const asked = o.progress ? Number(o.progress({ totalPages: 0, remainingPages: 0 })) : 100
    const rate = Number.isFinite(asked) && asked > 0 ? Math.min(Math.floor(asked), 0x7fffffff) : 100
    await sqliteBackup(this.d, file, { rate })
  }

  close(): void {
    if (this.d.isOpen) this.d.close()
  }
}

type DatabaseInstance = Database
type StatementInstance = Statement
// The server writes `Database.Database` for the type, as it did with better-sqlite3.
// eslint-disable-next-line @typescript-eslint/no-namespace
declare namespace Database {
  export type Database = DatabaseInstance
  export type Statement = StatementInstance
}

export default Database
