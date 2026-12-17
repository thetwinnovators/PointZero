// The database adapter over Node's built-in SQLite (sqlite.ts): the parts of
// the old better-sqlite3 behaviour the server relies on.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from '../sqlite.js'

let tmp: string
let db: Database
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'pz-sqlite-'))
  db = new Database(join(tmp, 'a.db'))
  db.exec('CREATE TABLE t (id TEXT PRIMARY KEY, n INTEGER)')
})
afterEach(() => { db.close(); rmSync(tmp, { recursive: true, force: true }) })

const ids = () => (db.prepare('SELECT id FROM t ORDER BY id').all() as Array<{ id: string }>).map((r) => r.id)

describe('the database adapter', () => {
  it('returns plain rows, undefined for no row, and what a write changed', () => {
    const r = db.prepare('INSERT INTO t (id, n) VALUES (?, ?)').run('a', 1)
    expect(r.changes).toBe(1)
    const row = db.prepare('SELECT id, n FROM t WHERE id = ?').get('a')
    expect(Object.getPrototypeOf(row)).toBe(Object.prototype)
    expect(row).toEqual({ id: 'a', n: 1 })
    expect(db.prepare('SELECT id FROM t WHERE id = ?').get('zz')).toBeUndefined()
  })

  it('a transaction is all or nothing, and one inside another rolls back on its own', () => {
    const add = db.prepare('INSERT INTO t (id, n) VALUES (?, 0)')
    expect(() => db.transaction(() => { add.run('a'); throw new Error('stop') })()).toThrow('stop')
    expect(ids()).toEqual([])
    db.transaction(() => {
      add.run('b')
      try { db.transaction(() => { add.run('c'); throw new Error('inner') })() } catch { /* kept going */ }
      add.run('d')
    })()
    expect(ids()).toEqual(['b', 'd'])
    expect(db.inTransaction).toBe(false)
  })

  it('pragma gives rows, or the first value with simple', () => {
    expect(db.pragma('integrity_check', { simple: true })).toBe('ok')
    expect(db.pragma('journal_mode = WAL')).toEqual([{ journal_mode: 'wal' }])
  })

  it('will not create a missing file when it must exist, and opens read-only', () => {
    const missing = join(tmp, 'missing.db')
    expect(() => new Database(missing, { readonly: true, fileMustExist: true })).toThrow(/unable to open/)
    expect(existsSync(missing)).toBe(false)
    db.prepare('INSERT INTO t (id, n) VALUES (?, 0)').run('a')
    const ro = new Database(join(tmp, 'a.db'), { readonly: true, fileMustExist: true })
    try {
      expect(() => ro.prepare('INSERT INTO t (id, n) VALUES (?, 0)').run('b')).toThrow()
    } finally { ro.close() }
  })

  it('backs up to a file that opens on its own', async () => {
    db.prepare('INSERT INTO t (id, n) VALUES (?, 0)').run('a')
    const file = join(tmp, 'copy.db')
    await db.backup(file, { progress: () => 0x7fffffff })
    const copy = new Database(file)
    try { expect(copy.prepare('SELECT COUNT(*) AS n FROM t').get()).toEqual({ n: 1 }) } finally { copy.close() }
  })
})
