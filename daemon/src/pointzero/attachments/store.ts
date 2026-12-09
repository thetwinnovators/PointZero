// daemon/src/pointzero/attachments/store.ts — files attached to a sprint, and
// what Copilot may read of them (unattended update §3).
//
// Every file is attached with a permission chosen at upload, never a default
// (AT-1): "read" (Copilot can read) or "stored_only". The permission is
// enforced HERE, at retrieval (AT-3): `retrieve` returns passages only from
// readable files of the sprint asked about (AT-12), and from a stored-only
// file only when the person allowed it for this one request ("Allow once").
// For other stored-only files it returns names, never text, so Copilot can
// ask "Allow me to read …?" (AT-4).
//
// Text is extracted at upload for every readable type, so switching a file to
// readable takes effect at once; extracting is not reading: no extracted text
// leaves this server except through `retrieve` under those rules, or to the
// person themselves (`text`, the file viewer).
//
// Files live in <home>/attachments/<sprintId>/<id>; names are kept in the
// database only. Deleting removes the file and its index (AT-11).
//
//   GET    /api/attachments/info
//   GET    /api/sprints/:id/attachments
//   POST   /api/sprints/:id/attachments            { name, data (base64), permission }
//   PATCH  /api/sprints/:id/attachments/:aid       { permission }
//   DELETE /api/sprints/:id/attachments/:aid
//   GET    /api/sprints/:id/attachments/:aid/file  the file itself
//   GET    /api/sprints/:id/attachments/:aid/text  the extracted text, for the person's viewer
//   PUT    /api/sprints/:id/attachments/:aid/notes { notes }  Agent .0's notes on a readable file
//
// Notes (user, 2026-12-07: "keep the knowledge in the project's context"):
// Agent .0 reads each readable file once and writes short notes on it, which
// then go with every question about the project. They are kept with the file,
// so deleting the file deletes them, and setting it to stored only clears them.
//   POST   /api/sprints/:id/attachments/retrieve   { query, k?, allowOnce? }  Copilot's only way in

import type Database from 'better-sqlite3'
import type { FastifyInstance } from 'fastify'
import { mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { extractText, chunkText, terms, score, extOf, layoutOf, MAX_BYTES, TYPES } from './extract.js'
import type { CopilotAudit } from '../copilot/audit.js'

export type Permission = 'read' | 'stored_only'
export const PERMISSIONS: ReadonlySet<string> = new Set(['read', 'stored_only'])

export interface Attachment {
  id: string; sprintId: string; name: string; ext: string; size: number; permission: Permission
  status: string; message: string | null; pages: number | null; chars: number; passages: number
  uploadedAt: string; lastReadAt: string | null; readable: boolean
  notes: string | null; notesAt: string | null
}

export const MAX_NOTES = 4000

const ID = /^at_[a-z0-9]{8,32}$/

export class AttachmentStore {
  constructor(private readonly db: Database.Database, private readonly home: string) {
    db.prepare(`CREATE TABLE IF NOT EXISTS attachments (
      id TEXT PRIMARY KEY, sprint_id TEXT NOT NULL, name TEXT NOT NULL, ext TEXT NOT NULL, size INTEGER NOT NULL,
      permission TEXT NOT NULL, status TEXT NOT NULL, message TEXT, pages INTEGER, chars INTEGER NOT NULL DEFAULT 0,
      uploaded_at TEXT NOT NULL, last_read_at TEXT)`).run()
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_attachments_sprint ON attachments(sprint_id)`).run()
    const cols = new Set((db.prepare(`PRAGMA table_info(attachments)`).all() as any[]).map((c) => c.name))
    if (!cols.has('notes')) db.prepare(`ALTER TABLE attachments ADD COLUMN notes TEXT`).run()
    if (!cols.has('notes_at')) db.prepare(`ALTER TABLE attachments ADD COLUMN notes_at TEXT`).run()
    db.prepare(`CREATE TABLE IF NOT EXISTS attachment_chunks (
      attachment_id TEXT NOT NULL, n INTEGER NOT NULL, text TEXT NOT NULL, PRIMARY KEY (attachment_id, n))`).run()
  }

  private dir(sprintId: string): string { return join(this.home, 'attachments', sprintId.replace(/[^\w-]/g, '_')) }

  private row(r: Record<string, any>): Attachment {
    const passages = (this.db.prepare(`SELECT COUNT(*) AS n FROM attachment_chunks WHERE attachment_id = ?`).get(r['id']) as { n: number }).n
    return {
      id: r['id'], sprintId: r['sprint_id'], name: r['name'], ext: r['ext'], size: r['size'], permission: r['permission'],
      status: r['status'], message: r['message'], pages: r['pages'], chars: r['chars'], passages,
      uploadedAt: r['uploaded_at'], lastReadAt: r['last_read_at'], readable: r['status'] === 'indexed',
      // Notes only while Agent .0 may read the file.
      notes: r['permission'] === 'read' ? (r['notes'] ?? null) : null, notesAt: r['permission'] === 'read' ? (r['notes_at'] ?? null) : null,
    }
  }

  list(sprintId: string): Attachment[] {
    return (this.db.prepare(`SELECT * FROM attachments WHERE sprint_id = ? ORDER BY uploaded_at`).all(sprintId) as any[]).map((r) => this.row(r))
  }

  get(sprintId: string, id: string): Attachment | null {
    const r = this.db.prepare(`SELECT * FROM attachments WHERE id = ? AND sprint_id = ?`).get(id, sprintId) as any
    return r ? this.row(r) : null
  }

  async add(sprintId: string, name: string, buf: Buffer, permission: Permission): Promise<Attachment> {
    const id = `at_${randomBytes(8).toString('hex')}`
    const ex = await extractText(name, buf)
    // A file that cannot be read can only be stored (AT-10).
    const perm: Permission = ex.status === 'indexed' ? permission : 'stored_only'
    mkdirSync(this.dir(sprintId), { recursive: true })
    writeFileSync(join(this.dir(sprintId), id), buf)
    const chunks = ex.status === 'indexed' ? chunkText(ex.text) : []
    this.db.transaction(() => {
      this.db.prepare(`INSERT INTO attachments (id, sprint_id, name, ext, size, permission, status, message, pages, chars, uploaded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, sprintId, name.slice(0, 200), extOf(name), buf.length, perm, ex.status, ex.message, ex.pages, ex.text.length, new Date().toISOString())
      const ins = this.db.prepare(`INSERT INTO attachment_chunks (attachment_id, n, text) VALUES (?, ?, ?)`)
      chunks.forEach((t, n) => ins.run(id, n, t))
    })()
    return this.get(sprintId, id)!
  }

  setPermission(sprintId: string, id: string, permission: Permission): Attachment | null {
    const a = this.get(sprintId, id)
    if (!a) return null
    if (permission === 'read' && !a.readable) throw new Error(a.message ?? 'This file cannot be read.')
    this.db.prepare(`UPDATE attachments SET permission = ? WHERE id = ? AND sprint_id = ?`).run(permission, id, sprintId)
    if (permission !== 'read') this.db.prepare(`UPDATE attachments SET notes = NULL, notes_at = NULL WHERE id = ?`).run(id)
    return this.get(sprintId, id)
  }

  remove(sprintId: string, id: string): boolean {
    const a = this.get(sprintId, id)
    if (!a) return false
    this.db.transaction(() => {
      this.db.prepare(`DELETE FROM attachment_chunks WHERE attachment_id = ?`).run(id)
      this.db.prepare(`DELETE FROM attachments WHERE id = ?`).run(id)
    })()
    rmSync(join(this.dir(sprintId), id), { force: true })
    return true
  }

  /** Agent .0's notes on a file it may read; refused for a stored-only file. */
  setNotes(sprintId: string, id: string, notes: string): Attachment | null {
    const a = this.get(sprintId, id)
    if (!a) return null
    if (a.permission !== 'read' || !a.readable) throw new Error('Agent .0 may not read this file, so it keeps no notes on it.')
    const t = String(notes ?? '').trim().slice(0, MAX_NOTES)
    this.db.prepare(`UPDATE attachments SET notes = ?, notes_at = ? WHERE id = ?`).run(t || null, t ? new Date().toISOString() : null, id)
    return this.get(sprintId, id)
  }

  /**
   * Files kept as stored only because their type could not be read when they
   * were uploaded, read again now that it can (PPTX, 2026-12-07). They stay
   * stored only: whether Agent .0 may read them is still the person's choice.
   */
  async reextract(): Promise<number> {
    let n = 0
    for (const r of this.db.prepare(`SELECT * FROM attachments WHERE status = 'unsupported'`).all() as any[]) {
      if (!TYPES[r.ext]) continue
      const p = join(this.dir(r.sprint_id), r.id)
      if (!existsSync(p)) continue
      const ex = await extractText(r.name, readFileSync(p))
      const chunks = ex.status === 'indexed' ? chunkText(ex.text) : []
      this.db.transaction(() => {
        this.db.prepare(`UPDATE attachments SET status = ?, message = ?, pages = ?, chars = ? WHERE id = ?`).run(ex.status, ex.message, ex.pages, ex.text.length, r.id)
        this.db.prepare(`DELETE FROM attachment_chunks WHERE attachment_id = ?`).run(r.id)
        const ins = this.db.prepare(`INSERT INTO attachment_chunks (attachment_id, n, text) VALUES (?, ?, ?)`)
        chunks.forEach((t, i) => ins.run(r.id, i, t))
      })()
      n++
    }
    return n
  }

  file(sprintId: string, id: string): Buffer | null {
    const a = this.get(sprintId, id)
    const p = a ? join(this.dir(sprintId), id) : null
    return p && existsSync(p) ? readFileSync(p) : null
  }

  /** The person's own view of a file's text, passage by passage. */
  text(sprintId: string, id: string): string[] | null {
    if (!this.get(sprintId, id)) return null
    return (this.db.prepare(`SELECT text FROM attachment_chunks WHERE attachment_id = ? ORDER BY n`).all(id) as any[]).map((r) => r.text)
  }

  /**
   * Copilot's only way to file content (AT-3). Passages from this sprint's
   * readable files (and stored-only files in `allowOnce`), best first; for
   * other stored-only files that match, their names only.
   */
  retrieve(sprintId: string, query: string, o: { k?: number; allowOnce?: string[]; only?: string[]; start?: number } = {}): {
    passages: Array<{ attachmentId: string; name: string; n: number; text: string; score: number }>
    storedOnly: Array<{ id: string; name: string }>
  } {
    const ts = terms(query)
    const k = Math.max(1, Math.min(8, o.k ?? 3))
    const once = new Set(o.allowOnce ?? [])
    const only = o.only?.length ? new Set(o.only) : null
    const files = this.list(sprintId).filter((a) => a.readable && (!only || only.has(a.id)))
    const open = files.filter((a) => a.permission === 'read' || once.has(a.id))
    const closed = files.filter((a) => a.permission !== 'read' && !once.has(a.id))
    const passages: Array<{ attachmentId: string; name: string; n: number; text: string; score: number }> = []
    for (const a of open) {
      for (const r of this.db.prepare(`SELECT n, text FROM attachment_chunks WHERE attachment_id = ?`).all(a.id) as any[]) {
        // No terms (notes on a file): the file in order, from `start`.
        if (!ts.length && o.start && r.n < o.start) continue
        const s = ts.length ? score(r.text, ts) : 1 / (r.n + 1)
        if (s > 0) passages.push({ attachmentId: a.id, name: a.name, n: r.n, text: r.text, score: s })
      }
    }
    passages.sort((x, y) => y.score - x.score || x.n - y.n)
    const top = passages.slice(0, k)
    const now = new Date().toISOString()
    for (const id of new Set(top.map((p) => p.attachmentId))) this.db.prepare(`UPDATE attachments SET last_read_at = ? WHERE id = ?`).run(now, id)
    const storedOnly = ts.length ? closed.filter((a) => {
      const hit = (this.db.prepare(`SELECT text FROM attachment_chunks WHERE attachment_id = ?`).all(a.id) as any[]).some((r) => score(r.text, ts) >= 1.5)
      return hit || score(a.name, ts) > 0
    }).map((a) => ({ id: a.id, name: a.name })) : []
    return { passages: top, storedOnly }
  }

  /** Files whose sprint no longer exists (deleted): removed at start-up. */
  prune(exists: (sprintId: string) => boolean): number {
    let n = 0
    for (const r of this.db.prepare(`SELECT id, sprint_id FROM attachments`).all() as any[]) if (!exists(r.sprint_id) && this.remove(r.sprint_id, r.id)) n++
    return n
  }
}

export function registerAttachmentRoutes(app: FastifyInstance, store: AttachmentStore, o: {
  requireAuth: (req: any, reply: any) => boolean
  sprintExists: (id: string) => boolean
  audit: CopilotAudit
  ollamaRemote: boolean
}): void {
  const sprint = (req: any, reply: any): string | null => {
    if (!o.requireAuth(req, reply)) return null
    const id = String(req.params?.id ?? '')
    if (!o.sprintExists(id)) { reply.code(404).send({ error: 'project not found' }); return null }
    return id
  }

  app.get('/attachments/info', async (req, reply) => {
    if (!o.requireAuth(req, reply)) return
    return { maxBytes: MAX_BYTES, types: Object.keys(TYPES), ollamaRemote: o.ollamaRemote }
  })

  app.get('/sprints/:id/attachments', async (req, reply) => {
    const id = sprint(req, reply); if (!id) return
    return { attachments: store.list(id) }
  })

  app.post('/sprints/:id/attachments', { bodyLimit: Math.ceil(MAX_BYTES * 1.4) + 4096 }, async (req, reply) => {
    const id = sprint(req, reply); if (!id) return
    const b = (req.body ?? {}) as Record<string, any>
    const name = String(b['name'] ?? '').replace(/[\\/\u0000-\u001f]/g, '_').trim()
    if (!name) return reply.code(400).send({ error: 'name required' })
    // AT-1: the choice is made at upload; there is no default.
    if (!PERMISSIONS.has(String(b['permission']))) return reply.code(400).send({ error: 'choose “Upload and read file” or “Upload file for future context”' })
    const buf = Buffer.from(String(b['data'] ?? ''), 'base64')
    if (!buf.length) return reply.code(400).send({ error: 'the file is empty' })
    if (buf.length > MAX_BYTES) return reply.code(413).send({ error: `the file is larger than ${MAX_BYTES / 1024 / 1024} MB` })
    const a = await store.add(id, name, buf, b['permission'] as Permission)
    o.audit.record({ sprintId: id, action: 'attachment', outcome: 'uploaded', args: { id: a.id, name: a.name, permission: a.permission, status: a.status } })
    return reply.code(201).send({ attachment: a })
  })

  app.patch('/sprints/:id/attachments/:aid', async (req, reply) => {
    const id = sprint(req, reply); if (!id) return
    const aid = String((req.params as any).aid)
    const permission = String(((req.body ?? {}) as any)['permission'])
    if (!ID.test(aid)) return reply.code(404).send({ error: 'not found' })
    if (!PERMISSIONS.has(permission)) return reply.code(400).send({ error: 'permission must be read or stored_only' })
    try {
      const a = store.setPermission(id, aid, permission as Permission)
      if (!a) return reply.code(404).send({ error: 'not found' })
      o.audit.record({ sprintId: id, action: 'attachment', outcome: 'permission', args: { id: aid, name: a.name, permission } })
      return { attachment: a }
    } catch (e) { return reply.code(409).send({ error: String((e as Error).message) }) }
  })

  app.delete('/sprints/:id/attachments/:aid', async (req, reply) => {
    const id = sprint(req, reply); if (!id) return
    const aid = String((req.params as any).aid)
    const a = ID.test(aid) ? store.get(id, aid) : null
    if (!a || !store.remove(id, aid)) return reply.code(404).send({ error: 'not found' })
    o.audit.record({ sprintId: id, action: 'attachment', outcome: 'deleted', args: { id: aid, name: a.name } })
    return reply.code(204).send()
  })

  app.get('/sprints/:id/attachments/:aid/file', async (req, reply) => {
    const id = sprint(req, reply); if (!id) return
    const aid = String((req.params as any).aid)
    const a = ID.test(aid) ? store.get(id, aid) : null
    const buf = a ? store.file(id, aid) : null
    if (!a || !buf) return reply.code(404).send({ error: 'not found' })
    return reply
      .header('Content-Type', 'application/octet-stream')
      .header('Content-Disposition', `attachment; filename="${a.name.replace(/[^\w. -]/g, '_')}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(buf)
  })

  app.get('/sprints/:id/attachments/:aid/text', async (req, reply) => {
    const id = sprint(req, reply); if (!id) return
    const aid = String((req.params as any).aid)
    const t = ID.test(aid) ? store.text(id, aid) : null
    if (!t) return reply.code(404).send({ error: 'not found' })
    return { passages: t }
  })

  // The file as it was laid out, for the viewer (user, 2026-12-09). The person's own
  // view, like /text: not .0's, so it is not audited as a read.
  app.get('/sprints/:id/attachments/:aid/layout', async (req, reply) => {
    const id = sprint(req, reply); if (!id) return
    const aid = String((req.params as any).aid)
    const a = ID.test(aid) ? store.get(id, aid) : null
    const buf = a ? store.file(id, aid) : null
    if (!a || !buf) return reply.code(404).send({ error: 'not found' })
    return await layoutOf(a.name, buf)
  })

  app.put('/sprints/:id/attachments/:aid/notes', async (req, reply) => {
    const id = sprint(req, reply); if (!id) return
    const aid = String((req.params as any).aid)
    if (!ID.test(aid)) return reply.code(404).send({ error: 'not found' })
    try {
      const a = store.setNotes(id, aid, String(((req.body ?? {}) as any)['notes'] ?? ''))
      if (!a) return reply.code(404).send({ error: 'not found' })
      o.audit.record({ sprintId: id, action: 'attachment', outcome: 'notes', args: { id: aid, name: a.name } })
      return { attachment: a }
    } catch (e) { return reply.code(409).send({ error: String((e as Error).message) }) }
  })

  app.post('/sprints/:id/attachments/retrieve', async (req, reply) => {
    const id = sprint(req, reply); if (!id) return
    const b = (req.body ?? {}) as Record<string, any>
    const allowOnce = Array.isArray(b['allowOnce']) ? b['allowOnce'].map(String).filter((x: string) => ID.test(x)) : []
    const only = Array.isArray(b['only']) ? b['only'].map(String).filter((x: string) => ID.test(x)) : undefined
    const start = Math.max(0, Math.min(10_000, Math.floor(Number(b['start']) || 0)))
    const r = store.retrieve(id, String(b['query'] ?? '').slice(0, 2000), { k: Number(b['k']) || 3, allowOnce, start, ...(only ? { only } : {}) })
    if (r.passages.length) o.audit.record({ sprintId: id, action: 'attachment', outcome: allowOnce.length ? 'allowed-once' : 'read', args: { files: [...new Set(r.passages.map((p) => p.name))] } })
    return r
  })
}
