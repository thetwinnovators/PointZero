// daemon/src/knowledge/knowledgeService.ts
// CRUD + bulk migration + rolling backups for the knowledge store
// (documents + folders). Mirrors the venture-flow service pattern: the module
// owns its better-sqlite3 connection (WAL) against its own DB file.
//
// Items round-trip through raw_json — the service parses it back to the exact
// frontend object; promoted columns are only a query/fallback layer.
import Database from 'better-sqlite3'
import {
  closeSync, copyFileSync, mkdirSync, openSync, readdirSync, readSync, statSync, unlinkSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { basename, join } from 'node:path'
import { initKnowledgeDb } from './db.js'

/** Frontend document object: DocumentMeta + optional `content` body. */
export interface KnowledgeDocument {
  id: string
  title?: string
  folderId?: string | null
  tags?: string[]
  excerpt?: string | null
  sourceType?: string | null
  url?: string | null
  createdAt?: string
  updatedAt?: string | null
  content?: { plainText?: string; raw?: string | null; normalizedMarkdown?: string | null } | null
  [key: string]: any
}

/** Frontend folder object. */
export interface KnowledgeFolder {
  id: string
  name?: string
  createdAt?: string
  updatedAt?: string | null
  shared?: boolean
  [key: string]: any
}

export interface KnowledgeStatus {
  documents: number
  folders: number
  migratedAt: string | null
}

const BACKUP_KEEP = 7
const BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000

/**
 * The backups this owns. Named once so writing, listing and pruning cannot
 * disagree about which files are its own.
 *
 * Four digits or six: the stamp carries seconds now, and backups written before
 * it did are still on disk. A pattern that only accepted the new shape would
 * make the old files invisible — never pruned, and never compared against, so
 * the next restart would copy on top of a state it already held.
 *
 * Sorting still works across both. The first four digits decide every
 * comparison that matters, and where a minute is shared, `.` sorts before `0`,
 * which puts the older short form first — as though it were written at :00.
 */
const BACKUP_FILE = /^knowledge-\d{8}-\d{4}(?:\d{2})?\.db$/

/**
 * Whether two files hold the same bytes.
 *
 * Size first, which settles almost every real change without opening either
 * one — a knowledge base that has gained a note is a different length. Only a
 * size match is worth hashing for, and that is the case this exists to catch:
 * a restart with nothing written since the last backup.
 *
 * Read in chunks rather than whole. These files are tens of megabytes today and
 * the routine's whole job is to keep working as they grow; loading both into
 * memory to compare them would make a backup the heaviest thing the daemon does
 * on a restart.
 */
function sameContents(a: string, b: string): boolean {
  try {
    if (statSync(a).size !== statSync(b).size) return false
    return hashFile(a) === hashFile(b)
  } catch {
    // Unreadable or vanished: fall through to taking the backup, which is the
    // safe direction to be wrong in.
    return false
  }
}

function hashFile(path: string): string {
  const h = createHash('sha256')
  const fd = openSync(path, 'r')
  try {
    const buf = Buffer.allocUnsafe(1 << 20)
    for (;;) {
      const n = readSync(fd, buf, 0, buf.length, null)
      if (n <= 0) break
      h.update(buf.subarray(0, n))
    }
  } finally {
    closeSync(fd)
  }
  return h.digest('hex')
}

function parseJson(s: any, fallback: any): any {
  if (s == null) return fallback
  try { return JSON.parse(s) } catch { return fallback }
}

/**
 * The name a backup is filed under: YYYYMMDD-HHMMSS.
 *
 * Seconds because a minute was not enough to tell two backups apart. Two inside
 * the same minute shared a name and the second silently replaced the first,
 * which cost a slot in the window without anybody being told. Exported so the
 * format can be tested directly rather than by waiting for a clock to move.
 */
export function backupStamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`
    + `-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

const countWords = (text: unknown): number =>
  (String(text ?? '').trim().match(/\S+/g) ?? []).length

function rowToDocument(row: any, light: boolean): KnowledgeDocument {
  const raw = parseJson(row.raw_json, null)
  if (raw && typeof raw === 'object' && raw.id) {
    if (!light) return raw as KnowledgeDocument
    // Light rows carry the full meta but never the content body — except for
    // its size. The document cards count words from the body they were given,
    // so omitting it made every card read "0 words" on a library full of
    // real articles, which looks exactly like the blank-document bug.
    const { content: _omit, ...meta } = raw
    // A document the user created carries its own wordCount and keeps it —
    // only fill the gap for one that never had a count, which is every
    // research document the daemon wrote.
    if (typeof meta.wordCount !== 'number') meta.wordCount = countWords(row.content)
    return meta as KnowledgeDocument
  }
  // Corrupt/absent raw_json — rebuild what we can from the promoted columns.
  const doc: KnowledgeDocument = {
    id:         row.id,
    title:      row.title,
    folderId:   row.folder_id ?? null,
    excerpt:    row.excerpt ?? null,
    tags:       parseJson(row.tags_json, []),
    sourceType: row.source ?? null,
    url:        row.url ?? null,
    createdAt:  row.created_at,
    updatedAt:  row.updated_at ?? null,
  }
  if (!light && row.content != null) doc.content = { id: row.id, plainText: row.content } as any
  if (light) (doc as any).wordCount = countWords(row.content)
  return doc
}

function rowToFolder(row: any): KnowledgeFolder {
  const raw = parseJson(row.raw_json, null)
  if (raw && typeof raw === 'object' && raw.id) return raw as KnowledgeFolder
  return {
    id:        row.id,
    name:      row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? null,
    shared:    !!row.shared,
  }
}

export class KnowledgeService {
  private db: Database.Database
  private dbPath: string
  private backupsDir: string | null
  private backupTimer: ReturnType<typeof setInterval> | null = null

  constructor(dbPath: string, opts: { backupsDir?: string } = {}) {
    this.dbPath = dbPath
    this.backupsDir = opts.backupsDir ?? null
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    initKnowledgeDb(this.db)
  }

  // ── Documents ──────────────────────────────────────────────────────────────

  listDocuments(opts: { light?: boolean } = {}): KnowledgeDocument[] {
    const light = !!opts.light
    const rows = this.db.prepare(
      `SELECT * FROM documents ORDER BY created_at DESC`
    ).all() as any[]
    return rows.map((r) => rowToDocument(r, light))
  }

  getDocument(id: string): KnowledgeDocument | null {
    const row = this.db.prepare(`SELECT * FROM documents WHERE id = ?`).get(id)
    return row ? rowToDocument(row, false) : null
  }

  /**
   * Upsert with content-preserving merge: a meta-only PUT (no content body)
   * must never clobber a body the daemon already holds. The client's list view
   * is light and its localStorage copy may have quota-dropped the body, so
   * meta-only writes are the norm, not the exception.
   */
  upsertDocument(doc: KnowledgeDocument): KnowledgeDocument {
    if (!doc || typeof doc !== 'object' || !doc.id) throw new Error('document id required')
    const now = new Date().toISOString()
    const existing = this.db.prepare(
      `SELECT raw_json, content, created_at FROM documents WHERE id = ?`
    ).get(doc.id) as any

    const next: KnowledgeDocument = { ...doc, id: String(doc.id) }
    if (!next.createdAt) next.createdAt = existing?.created_at ?? now
    if (!next.updatedAt) next.updatedAt = now

    const incoming = next.content
    const hasIncomingBody = !!(incoming && typeof incoming === 'object' &&
      (incoming.plainText || incoming.raw || incoming.normalizedMarkdown))
    if (!hasIncomingBody && existing) {
      const prev = parseJson(existing.raw_json, null)
      if (prev && typeof prev === 'object' && prev.content) next.content = prev.content
      else if (existing.content != null) next.content = { id: next.id, plainText: existing.content } as any
      else if (next.content === undefined) delete next.content
    }

    const contentText =
      next.content && typeof next.content === 'object' && typeof next.content.plainText === 'string'
        ? next.content.plainText
        : null

    // A machine-written research document with no body is not a document —
    // it renders as "Content unavailable" and there is nothing to read, cite
    // or learn from. This happens when a client re-syncs its metadata-only
    // copy of a row that no longer exists, which resurrects deleted research
    // as an empty shell. Refuse the write rather than create the shell.
    //
    // Skipped rather than thrown: this arrives inside the client's bulk sync
    // transaction, and one invalid row must not roll back the user's own
    // documents alongside it.
    if (!contentText?.trim() && next.sourceType === 'auto_research') {
      console.warn(`[knowledge] refused blank research document "${next.title ?? next.id}" — no body to store`)
      return next
    }

    this.db.prepare(`INSERT INTO documents (
      id, title, folder_id, content, excerpt, tags_json, source, url,
      created_at, updated_at, raw_json
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET
      title      = excluded.title,
      folder_id  = excluded.folder_id,
      content    = excluded.content,
      excerpt    = excluded.excerpt,
      tags_json  = excluded.tags_json,
      source     = excluded.source,
      url        = excluded.url,
      updated_at = excluded.updated_at,
      raw_json   = excluded.raw_json`).run(
      next.id,
      String(next.title ?? 'Untitled'),
      next.folderId ?? null,
      contentText,
      next.excerpt ?? null,
      JSON.stringify(Array.isArray(next.tags) ? next.tags : []),
      next.sourceType ?? null,
      next.url ?? null,
      next.createdAt,
      next.updatedAt,
      JSON.stringify(next),
    )
    return this.getDocument(next.id)!
  }

  deleteDocument(id: string): boolean {
    const result = this.db.prepare(`DELETE FROM documents WHERE id = ?`).run(id)
    return result.changes > 0
  }

  // ── Folders ────────────────────────────────────────────────────────────────

  listFolders(): KnowledgeFolder[] {
    const rows = this.db.prepare(`SELECT * FROM folders ORDER BY created_at ASC`).all() as any[]
    return rows.map(rowToFolder)
  }

  getFolder(id: string): KnowledgeFolder | null {
    const row = this.db.prepare(`SELECT * FROM folders WHERE id = ?`).get(id)
    return row ? rowToFolder(row) : null
  }

  upsertFolder(folder: KnowledgeFolder): KnowledgeFolder {
    if (!folder || typeof folder !== 'object' || !folder.id) throw new Error('folder id required')
    const now = new Date().toISOString()
    const existing = this.db.prepare(`SELECT created_at FROM folders WHERE id = ?`).get(folder.id) as any
    const next: KnowledgeFolder = { ...folder, id: String(folder.id) }
    if (!next.createdAt) next.createdAt = existing?.created_at ?? now

    this.db.prepare(`INSERT INTO folders (id, name, created_at, updated_at, shared, raw_json)
    VALUES (?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET
      name       = excluded.name,
      updated_at = excluded.updated_at,
      shared     = excluded.shared,
      raw_json   = excluded.raw_json`).run(
      next.id,
      String(next.name ?? 'New Folder'),
      next.createdAt,
      next.updatedAt ?? now,
      next.shared ? 1 : 0,
      JSON.stringify(next),
    )
    return this.getFolder(next.id)!
  }

  /**
   * Delete a folder and unlink its documents (folderId → null), mirroring the
   * frontend's removeFolder semantics — in both the promoted column and each
   * document's raw_json so the two never drift.
   */
  deleteFolder(id: string): boolean {
    const tx = this.db.transaction((fid: string): boolean => {
      const res = this.db.prepare(`DELETE FROM folders WHERE id = ?`).run(fid)
      if (res.changes === 0) return false
      const rows = this.db.prepare(`SELECT id, raw_json FROM documents WHERE folder_id = ?`).all(fid) as any[]
      const upd = this.db.prepare(`UPDATE documents SET folder_id = NULL, raw_json = ? WHERE id = ?`)
      for (const row of rows) {
        const raw = parseJson(row.raw_json, null)
        if (raw && typeof raw === 'object') {
          raw.folderId = null
          upd.run(JSON.stringify(raw), row.id)
        } else {
          this.db.prepare(`UPDATE documents SET folder_id = NULL WHERE id = ?`).run(row.id)
        }
      }
      return true
    })
    return tx(id)
  }

  // ── Migration ──────────────────────────────────────────────────────────────

  /**
   * Bulk import in ONE transaction. Idempotent — upserts by id, so running the
   * same payload twice leaves the same rows. Returns imported counts.
   */
  bulkImport(payload: { documents?: KnowledgeDocument[]; folders?: KnowledgeFolder[] }): { documents: number; folders: number } {
    const documents = Array.isArray(payload?.documents) ? payload.documents.filter((d) => d && d.id) : []
    const folders   = Array.isArray(payload?.folders)   ? payload.folders.filter((f) => f && f.id)   : []
    const tx = this.db.transaction(() => {
      for (const f of folders)   this.upsertFolder(f)
      for (const d of documents) this.upsertDocument(d)
    })
    tx()
    return { documents: documents.length, folders: folders.length }
  }

  getStatus(): KnowledgeStatus {
    const d = this.db.prepare(`SELECT COUNT(*) AS c FROM documents`).get() as any
    const f = this.db.prepare(`SELECT COUNT(*) AS c FROM folders`).get() as any
    const m = this.db.prepare(`SELECT value FROM schema_meta WHERE key = 'migrated_at'`).get() as any
    return { documents: d?.c ?? 0, folders: f?.c ?? 0, migratedAt: m?.value ?? null }
  }

  /** Stamp migrated_at exactly once (INSERT OR IGNORE — later calls are no-ops). */
  markMigratedOnce(): void {
    this.db.prepare(
      `INSERT OR IGNORE INTO schema_meta(key, value) VALUES ('migrated_at', ?)`
    ).run(new Date().toISOString())
  }

  // ── Rolling backups ────────────────────────────────────────────────────────

  /** Immediate backup + a 24h interval. No-op for :memory: DBs / missing dir. */
  startBackups(): void {
    if (this.backupTimer) return
    this.backupNow()
    this.backupTimer = setInterval(() => this.backupNow(), BACKUP_INTERVAL_MS)
    if (typeof (this.backupTimer as any)?.unref === 'function') (this.backupTimer as any).unref()
  }

  /** The newest existing backup by its stamp, or null when there are none. */
  private newestBackup(): string | null {
    if (!this.backupsDir) return null
    try {
      // The stamp sorts lexicographically as it does chronologically.
      const files = readdirSync(this.backupsDir)
        .filter((f) => BACKUP_FILE.test(f))
        .sort()
      const last = files[files.length - 1]
      return last ? join(this.backupsDir, last) : null
    } catch {
      return null
    }
  }

  /**
   * Copy the live DB file to backupsDir/knowledge-YYYYMMDD-HHMMSS.db. A
   * wal_checkpoint(TRUNCATE) first folds the WAL into the main file so a plain
   * file copy is a complete snapshot. Prunes to the newest BACKUP_KEEP after.
   *
   * ── Unchanged means no copy ─────────────────────────────────────────────
   *
   * This runs once on construction and then daily, and construction happens on
   * every daemon restart. Restart it seven times in a day without writing
   * anything and the old version kept seven copies of one state — measured, on
   * a real machine: seven files, 23.6 MB each, byte-identical, and between them
   * they pushed the only real snapshot to the edge of a seven-deep window. A
   * backup set that cannot survive a busy afternoon of restarts is not a backup
   * set.
   *
   * So the live file is compared with the newest backup first, and a copy is
   * only written when they differ. Returns the backup that now represents the
   * current state either way — a skip is not a failure, and the caller should
   * not have to tell them apart. `null` still means it did not happen.
   */
  backupNow(): string | null {
    if (!this.backupsDir || this.dbPath === ':memory:') return null
    try {
      this.db.pragma('wal_checkpoint(TRUNCATE)')
      mkdirSync(this.backupsDir, { recursive: true })

      const newest = this.newestBackup()
      if (newest && sameContents(this.dbPath, newest)) {
        console.log(`[knowledge] backup skipped: unchanged since ${basename(newest)}`)
        return newest
      }

      const dest = join(this.backupsDir, `knowledge-${backupStamp()}.db`)
      copyFileSync(this.dbPath, dest)
      const pruned = this.pruneBackups()
      console.log(`[knowledge] backup written: ${dest}${pruned ? ` (pruned ${pruned})` : ''}`)
      return dest
    } catch (err: any) {
      console.warn('[knowledge] backup failed:', err?.message ?? err)
      return null
    }
  }

  /** Keep the newest `keep` knowledge-*.db backups; delete the rest. */
  pruneBackups(keep: number = BACKUP_KEEP): number {
    if (!this.backupsDir) return 0
    try {
      const files = readdirSync(this.backupsDir)
        .filter((f) => BACKUP_FILE.test(f))
        .sort() // stamp format sorts lexicographically == chronologically
      const excess = files.slice(0, Math.max(0, files.length - keep))
      for (const f of excess) unlinkSync(join(this.backupsDir, f))
      return excess.length
    } catch (err: any) {
      console.warn('[knowledge] backup prune failed:', err?.message ?? err)
      return 0
    }
  }

  close(): void {
    if (this.backupTimer) { clearInterval(this.backupTimer); this.backupTimer = null }
    this.db.close()
  }
}
