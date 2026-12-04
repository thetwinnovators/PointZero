// daemon/src/pointzero/backup/service.ts: backups of your projects, and
// restoring one (roadmap 0c, F-3a).
//
// A backup is a folder in <home>/backups/, never anywhere else:
//
//   <home>/backups/<id>/pointzero.db   the database, copied with SQLite's online
//                                      backup, so a backup taken while the app
//                                      saves is still consistent
//   <home>/backups/<id>/attachments/   files attached to projects (they live
//                                      outside the database)
//   <home>/backups/<id>/media/         images saved to Media
//   <home>/backups/<id>/backup.json    when, which kind, how many projects
//
// Kinds: "manual" (Back up now), "daily" (automatic, once a day) and
// "before-restore" (the safety copy of the current data that every restore
// takes first). The newest KEEP of each kind are kept; older ones are deleted.
// Anything else in the folder (such as the one-time legacy-import backup) is
// left alone.
//
// Restore never merges: it checks the backup first (it opens, passes
// integrity_check, has the expected tables, is not from a newer PointZero),
// takes a before-restore backup, then replaces the database through SQLite's
// backup API, so the server's open connection sees the restored data at once,
// and replaces the file folders. The app must then be reloaded.

import Database from 'better-sqlite3'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SCHEMA_VERSION } from '../sprints/fields.js'

export const KEEP = 7
export const DAY_MS = 24 * 60 * 60 * 1000
export const BACKUP_KINDS = ['manual', 'daily', 'before-restore'] as const
export type BackupKind = typeof BACKUP_KINDS[number]
/** Folders of <home> that hold project files outside the database. */
export const FILE_DIRS = ['attachments', 'media'] as const
/** Tables a backup must have to be restored. */
export const REQUIRED_TABLES = ['sprints', 'pz_meta'] as const
const DB_FILE = 'pointzero.db'
const INFO_FILE = 'backup.json'
const ID = /^\d{8}-\d{6}-\d{3}-(manual|daily|before-restore)(-\d{1,3})?$/

export interface BackupInfo {
  id: string
  kind: BackupKind
  createdAt: string
  projects: number
  files: number
  bytes: number
  schemaVersion: number | null
}

export interface BackupCheck {
  ok: boolean
  problems: string[]
  projects: number | null
  schemaVersion: number | null
}

export interface RestoreResult {
  restoredFrom: BackupInfo
  safetyBackup: BackupInfo
}

export class BackupError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0')
function stamp(d: Date): string {
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}-${pad(d.getUTCMilliseconds(), 3)}`
}

function countFiles(dir: string): { files: number; bytes: number } {
  let files = 0; let bytes = 0
  if (!existsSync(dir)) return { files, bytes }
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    const s = statSync(p)
    if (s.isDirectory()) { const c = countFiles(p); files += c.files; bytes += c.bytes } else { files++; bytes += s.size }
  }
  return { files, bytes }
}

export interface BackupServiceOptions {
  /** The server's open connection to the live database. */
  db: Database.Database
  /** The live database's file. */
  dbPath: string
  /** PointZero's data folder; backups go in <home>/backups. */
  home: string
  /** Run after a restore, on the live connection: brings an older backup up to this schema. */
  reinit?: (db: Database.Database) => void
  now?: () => Date
  log?: (message: string) => void
}

export class BackupService {
  readonly dir: string
  private busy: Promise<unknown> = Promise.resolve()
  private timers: NodeJS.Timeout[] = []

  constructor(private readonly o: BackupServiceOptions) {
    this.dir = join(o.home, 'backups')
  }

  private now(): Date { return (this.o.now ?? (() => new Date()))() }

  /** One backup or restore at a time; the daily one waits for Back up now and the other way round. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.busy.then(fn, fn)
    this.busy = run.catch(() => undefined)
    return run
  }

  private readInfo(id: string): BackupInfo | null {
    try {
      const info = JSON.parse(readFileSync(join(this.dir, id, INFO_FILE), 'utf8')) as BackupInfo
      return info.id === id && (BACKUP_KINDS as readonly string[]).includes(info.kind) ? info : null
    } catch { return null }
  }

  /** Every backup, newest first. */
  list(): BackupInfo[] {
    if (!existsSync(this.dir)) return []
    return readdirSync(this.dir)
      .filter((name) => ID.test(name))
      .map((id) => this.readInfo(id))
      .filter((b): b is BackupInfo => !!b)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
  }

  get(id: string): BackupInfo | null {
    return ID.test(id) ? this.readInfo(id) : null
  }

  lastBackupAt(kind?: BackupKind): string | null {
    return this.list().find((b) => !kind || b.kind === kind)?.createdAt ?? null
  }

  create(kind: BackupKind): Promise<BackupInfo> {
    return this.exclusive(() => this.createNow(kind))
  }

  private async createNow(kind: BackupKind): Promise<BackupInfo> {
    mkdirSync(this.dir, { recursive: true })
    const at = this.now()
    let id = `${stamp(at)}-${kind}`
    for (let n = 2; existsSync(join(this.dir, id)); n++) id = `${stamp(at)}-${kind}-${n}`
    const partial = join(this.dir, `.partial-${id}`)
    rmSync(partial, { recursive: true, force: true })
    mkdirSync(partial)
    try {
      const file = join(partial, DB_FILE)
      // The online backup: a write from this connection during the copy is
      // carried into it, and one from any other connection restarts it, so the
      // result is always one consistent moment of the database. After the
      // first step everything left goes in one step (however much the
      // database grew), so steady saves cannot keep restarting it.
      await this.o.db.backup(file, { progress: () => 0x7fffffff })
      // One self-contained file (no -wal beside it), checked before it counts as a backup.
      const copy = new Database(file)
      let projects = 0
      let schemaVersion: number | null = null
      try {
        copy.pragma('journal_mode = DELETE')
        const ok = copy.pragma('integrity_check', { simple: true })
        if (ok !== 'ok') throw new Error(`the copy failed its integrity check (${String(ok)})`)
        projects = (copy.prepare(`SELECT COUNT(*) AS n FROM sprints`).get() as { n: number }).n
        schemaVersion = readSchemaVersion(copy)
      } finally { copy.close() }
      for (const d of FILE_DIRS) {
        const from = join(this.o.home, d)
        if (existsSync(from)) cpSync(from, join(partial, d), { recursive: true })
      }
      const { files, bytes } = countFiles(partial)
      const info: BackupInfo = {
        id, kind, createdAt: at.toISOString(), projects,
        files: files - 1, // the database itself is not one of "your files"
        bytes, schemaVersion,
      }
      writeFileSync(join(partial, INFO_FILE), JSON.stringify(info, null, 2), 'utf8')
      renameSync(partial, join(this.dir, id))
      this.prune(kind)
      return info
    } catch (e) {
      rmSync(partial, { recursive: true, force: true })
      throw new BackupError(`The backup was not made: ${(e as Error).message}`, 500)
    }
  }

  /** Keep the newest KEEP backups of a kind. */
  prune(kind: BackupKind, keep = KEEP): string[] {
    const old = this.list().filter((b) => b.kind === kind).slice(keep)
    for (const b of old) rmSync(join(this.dir, b.id), { recursive: true, force: true })
    return old.map((b) => b.id)
  }

  /** Check a backup without changing anything. */
  check(id: string): BackupCheck {
    const info = this.get(id)
    if (!info) return { ok: false, problems: ['There is no such backup.'], projects: null, schemaVersion: null }
    return checkDatabaseFile(join(this.dir, id, DB_FILE))
  }

  restore(id: string): Promise<RestoreResult> {
    return this.exclusive(() => this.restoreNow(id))
  }

  private async restoreNow(id: string): Promise<RestoreResult> {
    const info = this.get(id)
    if (!info) throw new BackupError('There is no such backup.', 404)
    const check = this.check(id)
    if (!check.ok) throw new BackupError(`This backup cannot be restored: ${check.problems.join(' ')}`, 422)

    // The current data first, so a restore can itself be undone.
    const safetyBackup = await this.createNow('before-restore')

    const db = this.o.db
    // Tables and indexes this version has; an older backup may lack some.
    const schema = db.prepare(`SELECT type, name, sql FROM sqlite_master
      WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND type IN ('table', 'index')`).all() as Array<{ type: string; name: string; sql: string }>

    const src = new Database(join(this.dir, id, DB_FILE), { readonly: true, fileMustExist: true })
    try {
      // Written through SQLite, into the live file: the server's connection
      // sees the restored database on its next read, with nothing merged.
      await src.backup(this.o.dbPath)
    } finally { src.close() }

    const have = new Set((db.prepare(`SELECT name FROM sqlite_master`).all() as Array<{ name: string }>).map((r) => r.name))
    for (const t of schema.filter((s) => s.type === 'table')) if (!have.has(t.name)) db.exec(t.sql)
    for (const i of schema.filter((s) => s.type === 'index')) if (!have.has(i.name)) { try { db.exec(i.sql) } catch { /* its table changed shape */ } }
    this.o.reinit?.(db)

    for (const d of FILE_DIRS) {
      const live = join(this.o.home, d)
      const saved = join(this.dir, id, d)
      rmSync(live, { recursive: true, force: true })
      if (existsSync(saved)) cpSync(saved, live, { recursive: true })
    }
    this.o.log?.(`[PointZero] restored the backup of ${info.createdAt}; the data before it is in backup ${safetyBackup.id}`)
    return { restoredFrom: info, safetyBackup }
  }

  /** True when no daily backup was made in the last day. */
  dailyDue(): boolean {
    const last = this.lastBackupAt('daily')
    return !last || this.now().getTime() - Date.parse(last) >= DAY_MS - 30 * 60 * 1000
  }

  /** Make the daily backup when it is due. */
  async runDaily(): Promise<BackupInfo | null> {
    if (!this.dailyDue()) return null
    return this.create('daily')
  }

  /** Check once shortly after start, then every hour. */
  startSchedule(o: { firstMs?: number; everyMs?: number } = {}): void {
    this.stopSchedule()
    const tick = () => {
      this.runDaily().catch((e) => this.o.log?.(`[PointZero] daily backup failed: ${(e as Error).message}`))
    }
    this.timers.push(setTimeout(tick, o.firstMs ?? 30_000).unref())
    this.timers.push(setInterval(tick, o.everyMs ?? 60 * 60 * 1000).unref())
  }

  stopSchedule(): void {
    for (const t of this.timers) clearTimeout(t)
    this.timers = []
  }

  get scheduled(): boolean { return this.timers.length > 0 }

  /** Wait for a backup or restore in progress (used when the server closes). */
  idle(): Promise<unknown> { return this.busy }
}

function readSchemaVersion(db: Database.Database): number | null {
  try {
    const r = db.prepare(`SELECT value FROM pz_meta WHERE key = 'schema_version'`).get() as { value: string } | undefined
    const n = Number(r?.value)
    return Number.isFinite(n) && r ? n : null
  } catch { return null }
}

/** Opens, passes integrity_check, has the expected tables, and is not from a newer PointZero. */
export function checkDatabaseFile(file: string): BackupCheck {
  if (!existsSync(file)) return { ok: false, problems: ['The backup has no database file.'], projects: null, schemaVersion: null }
  let db: Database.Database
  try {
    db = new Database(file, { readonly: true, fileMustExist: true })
  } catch (e) {
    return { ok: false, problems: [`The database does not open (${(e as Error).message}).`], projects: null, schemaVersion: null }
  }
  const problems: string[] = []
  let projects: number | null = null
  let schemaVersion: number | null = null
  try {
    let ok: unknown
    try { ok = db.pragma('integrity_check', { simple: true }) } catch (e) { ok = (e as Error).message }
    if (ok !== 'ok') problems.push(`The database is damaged (${String(ok)}).`)
    else {
      const tables = new Set((db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as Array<{ name: string }>).map((r) => r.name))
      const missing = REQUIRED_TABLES.filter((t) => !tables.has(t))
      if (missing.length) problems.push(`The database is missing ${missing.join(' and ')}; it is not a PointZero backup.`)
      if (tables.has('sprints')) projects = (db.prepare(`SELECT COUNT(*) AS n FROM sprints`).get() as { n: number }).n
      schemaVersion = readSchemaVersion(db)
      if (schemaVersion != null && schemaVersion > SCHEMA_VERSION) {
        problems.push(`It was made by a newer PointZero (data version ${schemaVersion}; this one reads up to ${SCHEMA_VERSION}).`)
      }
    }
  } finally { db.close() }
  return { ok: problems.length === 0, problems, projects, schemaVersion }
}
