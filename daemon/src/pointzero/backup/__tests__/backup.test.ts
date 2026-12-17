// Backups and restore (roadmap 0c): consistent during a save, kept to the last
// 7 per kind, checked before a restore, and a restore that replaces (never
// merges) after a safety backup.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Database from '../../sqlite.js'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BackupService, checkDatabaseFile, KEEP } from '../service.js'
import { SprintService } from '../../sprints/service.js'
import { initPointZeroDb, setMeta } from '../../sprints/db.js'
import { SCHEMA_VERSION } from '../../sprints/fields.js'

let tmp: string, home: string, dbPath: string, svc: SprintService, clock: Date
const backups = () => new BackupService({ db: svc.db, dbPath, home, reinit: initPointZeroDb, now: () => clock })
const tick = (ms = 1000) => { clock = new Date(clock.getTime() + ms) }
const titles = () => (svc.db.prepare(`SELECT title FROM sprints ORDER BY title`).all() as Array<{ title: string }>).map((r) => r.title)

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'pz-backup-'))
  home = join(tmp, 'home')
  mkdirSync(home)
  dbPath = join(home, 'pointzero.db')
  svc = new SprintService(dbPath)
  clock = new Date('2026-12-04T09:00:00.000Z')
})
afterEach(() => { try { svc.close() } catch { /* closed */ } rmSync(tmp, { recursive: true, force: true }) })

describe('backup', () => {
  it('copies the database and attached files into <home>/backups and records what it holds', async () => {
    svc.upsertItem({ id: 'vf_a', title: 'Alpha', status: 'partial', problemStatement: 'p' })
    mkdirSync(join(home, 'attachments', 'vf_a'), { recursive: true })
    writeFileSync(join(home, 'attachments', 'vf_a', 'at_0001'), 'interview notes')
    const b = await backups().create('manual')

    expect(b).toMatchObject({ kind: 'manual', projects: 1, files: 1, createdAt: clock.toISOString(), schemaVersion: SCHEMA_VERSION })
    const folder = join(home, 'backups', b.id)
    expect(readFileSync(join(folder, 'attachments', 'vf_a', 'at_0001'), 'utf8')).toBe('interview notes')
    // One self-contained file: no -wal beside it, and it passes its own check.
    expect(existsSync(join(folder, 'pointzero.db-wal'))).toBe(false)
    expect(checkDatabaseFile(join(folder, 'pointzero.db'))).toMatchObject({ ok: true, projects: 1 })
    expect(backups().list().map((x) => x.id)).toEqual([b.id])
    expect(backups().lastBackupAt()).toBe(clock.toISOString())
  })

  it('a backup taken during a save is consistent and restores cleanly', async () => {
    // Enough rows that the online backup takes many steps.
    const big = 'x'.repeat(4000)
    const insert = svc.db.prepare(`INSERT INTO sprints (id, title, status, problem_statement, created_at, updated_at) VALUES (?, ?, 'partial', ?, ?, ?)`)
    const batch = svc.db.transaction((from: number) => {
      for (let i = from; i < from + 10; i++) insert.run(`vf_${i}`, `P${i}`, big, clock.toISOString(), clock.toISOString())
    })
    for (let n = 0; n < 500; n += 10) batch(n)

    // Saves keep landing, ten rows to a transaction, from this connection and from another one.
    const other = new Database(dbPath)
    const otherInsert = other.prepare(`INSERT INTO sprints (id, title, status, problem_statement, created_at, updated_at) VALUES (?, ?, 'partial', ?, ?, ?)`)
    const otherBatch = other.transaction((from: number) => {
      for (let i = from; i < from + 10; i++) otherInsert.run(`vf_o${i}`, `O${i}`, big, clock.toISOString(), clock.toISOString())
    })
    let next = 500
    let saving = true
    let saves = 0
    const loop = () => {
      if (!saving) return
      batch(next); otherBatch(next); next += 10; saves++
      setImmediate(loop)
    }
    setImmediate(loop)
    const svcB = backups()
    const b = await svcB.create('manual')
    saving = false
    other.close()
    expect(saves).toBeGreaterThan(0)

    const file = join(home, 'backups', b.id, 'pointzero.db')
    const check = checkDatabaseFile(file)
    expect(check.ok).toBe(true)
    // Whole transactions only: never a part of a save.
    expect(check.projects! % 10).toBe(0)
    expect(check.projects!).toBeGreaterThanOrEqual(500)

    // Restoring it gives a database that opens cleanly with exactly those projects.
    const r = await svcB.restore(b.id)
    expect(r.restoredFrom.id).toBe(b.id)
    expect(svc.db.pragma('integrity_check', { simple: true })).toBe('ok')
    expect((svc.db.prepare(`SELECT COUNT(*) AS n FROM sprints`).get() as { n: number }).n).toBe(check.projects)
    svc.close()
    const reopened = new Database(dbPath, { readonly: true })
    expect(reopened.pragma('integrity_check', { simple: true })).toBe('ok')
    reopened.close()
  })
})

describe('retention', () => {
  it('keeps the newest 7 of each kind and leaves other files in the folder alone', async () => {
    const s = backups()
    mkdirSync(join(home, 'backups'), { recursive: true })
    writeFileSync(join(home, 'backups', 'legacy-jobs-20261101.db'), 'legacy import backup')
    const daily: string[] = []
    for (let i = 0; i < KEEP + 3; i++) { daily.push((await s.create('daily')).id); tick(60_000) }
    const manual = (await s.create('manual')).id

    const kept = s.list()
    expect(kept.filter((b) => b.kind === 'daily').map((b) => b.id)).toEqual(daily.slice(-KEEP).reverse())
    expect(kept.map((b) => b.id)).toContain(manual)
    expect(readdirSync(join(home, 'backups'))).toContain('legacy-jobs-20261101.db')
    expect(readdirSync(join(home, 'backups')).some((n) => n.startsWith('.partial-'))).toBe(false)
  })

  it('the daily backup runs once a day', async () => {
    const s = backups()
    expect(s.dailyDue()).toBe(true)
    expect(await s.runDaily()).toMatchObject({ kind: 'daily' })
    tick(60 * 60 * 1000)
    expect(await s.runDaily()).toBeNull()
    await s.create('manual')               // Back up now does not stand in for the daily one, nor stop it
    tick(23 * 60 * 60 * 1000)
    expect(await s.runDaily()).toMatchObject({ kind: 'daily' })
    expect(s.list().filter((b) => b.kind === 'daily')).toHaveLength(2)
  })
})

describe('integrity checks', () => {
  it('passes a good backup', async () => {
    const s = backups()
    const b = await s.create('manual')
    expect(s.check(b.id)).toMatchObject({ ok: true, problems: [] })
  })

  it('refuses a damaged file, a database that is not PointZero, a newer one and an unknown id', async () => {
    const s = backups()
    const damaged = await s.create('manual'); tick()
    writeFileSync(join(home, 'backups', damaged.id, 'pointzero.db'), Buffer.concat([Buffer.from('SQLite format 3\0'), Buffer.alloc(4096, 7)]))
    expect(s.check(damaged.id).ok).toBe(false)
    expect(s.check(damaged.id).problems.join(' ')).toMatch(/damaged|does not open/)

    const foreign = await s.create('manual'); tick()
    const f = join(home, 'backups', foreign.id, 'pointzero.db')
    rmSync(f)
    const other = new Database(f); other.exec(`CREATE TABLE notes (x TEXT)`); other.close()
    expect(s.check(foreign.id)).toMatchObject({ ok: false })
    expect(s.check(foreign.id).problems[0]).toMatch(/missing sprints and pz_meta/)

    const newer = await s.create('manual'); tick()
    const n = new Database(join(home, 'backups', newer.id, 'pointzero.db'))
    setMeta(n, 'schema_version', String(SCHEMA_VERSION + 1)); n.close()
    expect(s.check(newer.id).problems[0]).toMatch(/newer PointZero/)

    expect(s.check('../../etc').ok).toBe(false)
    expect(s.check('20261204-090000-000-manual-9').problems).toEqual(['There is no such backup.'])
  })
})

describe('restore', () => {
  it('replaces the projects and files, after a safety backup of the current data', async () => {
    const s = backups()
    svc.upsertItem({ id: 'vf_a', title: 'Alpha', status: 'partial', problemStatement: 'p' })
    mkdirSync(join(home, 'attachments', 'vf_a'), { recursive: true })
    writeFileSync(join(home, 'attachments', 'vf_a', 'at_0001'), 'old file')
    const before = await s.create('manual'); tick()

    svc.upsertItem({ id: 'vf_b', title: 'Beta', status: 'partial', problemStatement: 'p' })
    svc.upsertItem({ id: 'vf_a', title: 'Alpha renamed', status: 'partial', problemStatement: 'p' })
    writeFileSync(join(home, 'attachments', 'vf_a', 'at_0002'), 'new file')
    expect(titles()).toEqual(['Alpha renamed', 'Beta'])

    const r = await s.restore(before.id)
    // The live connection sees the backup's data: replaced, not merged.
    expect(titles()).toEqual(['Alpha'])
    expect(readdirSync(join(home, 'attachments', 'vf_a'))).toEqual(['at_0001'])
    // The data from just before the restore is kept, and can itself be restored.
    expect(r.safetyBackup).toMatchObject({ kind: 'before-restore', projects: 2, files: 2 })
    tick()
    await s.restore(r.safetyBackup.id)
    expect(titles()).toEqual(['Alpha renamed', 'Beta'])
    expect(readdirSync(join(home, 'attachments', 'vf_a')).sort()).toEqual(['at_0001', 'at_0002'])
  })

  it('brings back tables a backup from before a feature lacks', async () => {
    const s = backups()
    svc.db.exec(`CREATE TABLE IF NOT EXISTS attachments (id TEXT PRIMARY KEY)`)
    const b = await s.create('manual'); tick()
    const old = new Database(join(home, 'backups', b.id, 'pointzero.db'))
    old.exec(`DROP TABLE attachments`); old.close()
    await s.restore(b.id)
    expect(svc.db.prepare(`SELECT name FROM sqlite_master WHERE name = 'attachments'`).get()).toBeTruthy()
  })

  it('changes nothing when the backup fails its check', async () => {
    const s = backups()
    svc.upsertItem({ id: 'vf_a', title: 'Alpha', status: 'partial', problemStatement: 'p' })
    const b = await s.create('manual'); tick()
    writeFileSync(join(home, 'backups', b.id, 'pointzero.db'), 'not a database')
    await expect(s.restore(b.id)).rejects.toMatchObject({ status: 422 })
    expect(titles()).toEqual(['Alpha'])
    expect(s.list().some((x) => x.kind === 'before-restore')).toBe(false)
  })
})
