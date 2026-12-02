// daemon/src/pointzero/images/store.ts — generated images, kept by this server.
//
// PointZero has no media library; this is its closest place: the bytes in
// <home>/media/images/<id>.<ext>, the metadata in the pz_media table. Every
// image is marked AI-generated, with the prompt, provider, model, seed and
// when it was made. A generated image is not "saved" until the person selects
// Save to Media; unsaved ones are removed after UNSAVED_DAYS. Nothing here
// puts an image into a project: that would take the person's own action.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import type Database from 'better-sqlite3'

export const UNSAVED_DAYS = 7
const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }
const ID_RE = /^img_[a-z0-9]{16}$/

export interface MediaMeta {
  id: string
  aiGenerated: true
  prompt: string
  negativePrompt?: string
  provider: string
  model: string
  seed: number | null
  createdAt: string
  width: number | null
  height: number | null
  mimeType: string
  bytes: number
  saved: boolean
  savedAt: string | null
  alt: string
  /** Who wrote the alt text: the person, or a model (a suggestion they accepted). */
  altBy: 'person' | 'ai' | null
}

export class MediaStore {
  readonly dir: string

  constructor(private readonly db: Database.Database, home: string, private readonly now: () => Date = () => new Date()) {
    this.dir = join(home, 'media', 'images')
    db.exec(`CREATE TABLE IF NOT EXISTS pz_media (id TEXT PRIMARY KEY, json TEXT NOT NULL, saved INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`)
  }

  private file(m: { id: string; mimeType: string }): string { return join(this.dir, `${m.id}.${EXT[m.mimeType] ?? 'bin'}`) }

  add(bytes: Buffer, m: Omit<MediaMeta, 'id' | 'aiGenerated' | 'createdAt' | 'bytes' | 'saved' | 'savedAt' | 'alt' | 'altBy'>): MediaMeta {
    if (!EXT[m.mimeType]) throw new Error(`Not an image type PointZero keeps: ${m.mimeType}`)
    mkdirSync(this.dir, { recursive: true })
    const meta: MediaMeta = {
      ...m, id: `img_${randomBytes(8).toString('hex')}`, aiGenerated: true, createdAt: this.now().toISOString(),
      bytes: bytes.length, saved: false, savedAt: null, alt: '', altBy: null,
    }
    writeFileSync(this.file(meta), bytes)
    this.db.prepare(`INSERT INTO pz_media (id, json, saved, created_at) VALUES (?, ?, 0, ?)`).run(meta.id, JSON.stringify(meta), meta.createdAt)
    return meta
  }

  get(id: string): MediaMeta | null {
    if (!ID_RE.test(id)) return null
    const r = this.db.prepare(`SELECT json FROM pz_media WHERE id = ?`).get(id) as any
    return r ? JSON.parse(r.json) : null
  }

  read(id: string): { meta: MediaMeta; bytes: Buffer } | null {
    const meta = this.get(id)
    if (!meta) return null
    const f = this.file(meta)
    return existsSync(f) ? { meta, bytes: readFileSync(f) } : null
  }

  /** Save to Media: keep it, with the alt text the person accepted or wrote. */
  save(id: string, alt: string, altBy: 'person' | 'ai' | null): MediaMeta | null {
    const meta = this.get(id)
    if (!meta) return null
    const next: MediaMeta = { ...meta, saved: true, savedAt: meta.savedAt ?? this.now().toISOString(), alt: String(alt ?? '').trim().slice(0, 300), altBy: String(alt ?? '').trim() ? altBy : null }
    this.db.prepare(`UPDATE pz_media SET json = ?, saved = 1 WHERE id = ?`).run(JSON.stringify(next), id)
    return next
  }

  /** Saved images, newest first. */
  listSaved(limit = 60): MediaMeta[] {
    return (this.db.prepare(`SELECT json FROM pz_media WHERE saved = 1 ORDER BY created_at DESC LIMIT ?`).all(limit) as any[]).map((r) => JSON.parse(r.json))
  }

  /** Remove generated images nobody saved, older than UNSAVED_DAYS. Returns how many. */
  pruneUnsaved(days = UNSAVED_DAYS): number {
    const cutoff = new Date(this.now().getTime() - days * 86_400_000).toISOString()
    const rows = this.db.prepare(`SELECT json FROM pz_media WHERE saved = 0 AND created_at < ?`).all(cutoff) as any[]
    for (const r of rows) {
      const m = JSON.parse(r.json) as MediaMeta
      rmSync(this.file(m), { force: true })
      this.db.prepare(`DELETE FROM pz_media WHERE id = ?`).run(m.id)
    }
    return rows.length
  }
}
