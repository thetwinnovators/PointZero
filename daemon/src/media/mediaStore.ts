// daemon/src/media/mediaStore.ts
import Database from 'better-sqlite3'
import { randomBytes } from 'node:crypto'
import { initMediaDb } from './db.js'

export type MediaJobStatus = 'queued' | 'generating' | 'done' | 'error' | 'cancelled'
export type MediaJobType   = 'image' | 'video'
export type MediaJobMode   = 'text-to-image' | 'image-to-video' | 'text-to-video'
export type MediaProvider  = 'higgsfield' | 'falai'

export interface MediaJob {
  id: string
  provider: MediaProvider
  providerJobId: string | null
  type: MediaJobType
  mode: MediaJobMode
  model: string
  prompt: string
  sourceImageUrl: string | null
  status: MediaJobStatus
  resultUrl: string | null
  error: string | null
  createdAt: string
  updatedAt: string
  stillUrl: string | null
  stage1ModelId: string | null
  stage: number
}

export interface CreateMediaJobParams {
  provider: MediaProvider
  type: MediaJobType
  mode: MediaJobMode
  model: string
  prompt: string
  sourceImageUrl?: string | null
}

export class MediaStore {
  private db: Database.Database
  private readonly ownsDb: boolean

  constructor(dbOrPath: string | Database.Database) {
    if (typeof dbOrPath === 'string') {
      this.db = new Database(dbOrPath)
      this.db.pragma('journal_mode = WAL')
      this.ownsDb = true
    } else {
      this.db = dbOrPath
      this.ownsDb = false
    }
    initMediaDb(this.db)
  }

  create(params: CreateMediaJobParams): MediaJob {
    const now = new Date().toISOString()
    const job: MediaJob = {
      id: randomBytes(8).toString('hex'),
      provider: params.provider,
      providerJobId: null,
      type: params.type,
      mode: params.mode,
      model: params.model,
      prompt: params.prompt,
      sourceImageUrl: params.sourceImageUrl ?? null,
      status: 'queued',
      resultUrl: null,
      error: null,
      createdAt: now,
      updatedAt: now,
    }
    this.db.prepare(`
      INSERT INTO media_jobs
        (id, provider, providerJobId, type, mode, model, prompt, sourceImageUrl, status, resultUrl, error, createdAt, updatedAt)
      VALUES
        (@id, @provider, @providerJobId, @type, @mode, @model, @prompt, @sourceImageUrl, @status, @resultUrl, @error, @createdAt, @updatedAt)
    `).run(job)
    return job
  }

  get(id: string): MediaJob | null {
    const row = this.db.prepare(`SELECT * FROM media_jobs WHERE id = ?`).get(id) as any
    return row ? this._row(row) : null
  }

  update(id: string, patch: Partial<Pick<MediaJob, 'status' | 'resultUrl' | 'error' | 'providerJobId' | 'stillUrl' | 'stage1ModelId' | 'stage'>>): MediaJob | null {
    if (!this.get(id)) return null
    const now = new Date().toISOString()
    const keys = Object.keys(patch) as Array<keyof typeof patch>
    if (keys.length === 0) return this.get(id)
    const sets = keys.map(k => `${k} = @${k}`).join(', ')
    this.db.prepare(`UPDATE media_jobs SET ${sets}, updatedAt = @updatedAt WHERE id = @id`)
      .run({ ...patch, updatedAt: now, id })
    return this.get(id)
  }

  list(limit = 50): MediaJob[] {
    const rows = this.db.prepare(`SELECT * FROM media_jobs ORDER BY createdAt DESC LIMIT ?`).all(limit) as any[]
    return rows.map(r => this._row(r))
  }

  delete(id: string): void {
    this.db.prepare(`DELETE FROM media_jobs WHERE id = ?`).run(id)
  }

  close(): void {
    if (this.ownsDb) this.db.close()
  }

  private _row(r: any): MediaJob {
    return {
      id: r.id,
      provider: r.provider,
      providerJobId: r.providerJobId ?? null,
      type: r.type,
      mode: r.mode,
      model: r.model,
      prompt: r.prompt,
      sourceImageUrl: r.sourceImageUrl ?? null,
      status: r.status,
      resultUrl: r.resultUrl ?? null,
      error: r.error ?? null,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      stillUrl: r.stillUrl ?? null,
      stage1ModelId: r.stage1ModelId ?? null,
      stage: r.stage ?? 1,
    }
  }
}
