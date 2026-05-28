// daemon/src/media/mediaService.ts
import { readMediaCredentials } from './credentialsReader.js'
import { MediaStore, MediaJob, MediaProvider } from './mediaStore.js'
import * as higgsfield from './providers/higgsfield.js'
import type { NotificationService } from '../notifications/notificationService.js'

export interface GenerateImageParams {
  provider: MediaProvider
  model: string
  prompt: string
  width?: number
  height?: number
}

export interface GenerateVideoParams {
  provider: MediaProvider
  model: string
  prompt: string
  mode: 'image-to-video' | 'text-to-video'
  sourceImageUrl?: string | null
  t2iModel?: string
  i2vModel?: string
  aspectRatio?: string
}

export class MediaService {
  private store: MediaStore
  private polls = new Map<string, ReturnType<typeof setInterval>>()
  // SSE subscribers: jobId → Set of callbacks. Each callback is called whenever
  // the job's status changes so the browser can receive push updates instead of polling.
  private sseClients = new Map<string, Set<(job: MediaJob) => void>>()
  private _closed = false
  private notifSvc?: NotificationService

  constructor(dbPath: string, notifSvc?: NotificationService) {
    this.store = new MediaStore(dbPath)
    this.notifSvc = notifSvc
  }

  /** Fire a notification for terminal job states (done / error). */
  private _emitJobNotification(job: MediaJob): void {
    if (!this.notifSvc) return
    const kindLabel = job.type === 'video' ? 'Video' : 'Image'
    const promptSlug = job.prompt?.slice(0, 60) ?? 'Untitled'
    if (job.status === 'done') {
      this.notifSvc.emit({
        eventType: 'media_completed',
        severity:  'success',
        taskTitle: `${kindLabel}: ${promptSlug}`,
        title:     `${kindLabel} ready`,
        deepLink:  `/flow-create?job=${job.id}`,
      }).catch(() => {})
    } else if (job.status === 'error') {
      this.notifSvc.emit({
        eventType: 'media_failed',
        severity:  'warning',
        taskTitle: `${kindLabel}: ${promptSlug}`,
        title:     `${kindLabel} generation failed`,
        body:      job.error ?? undefined,
        deepLink:  `/flow-create?job=${job.id}`,
      }).catch(() => {})
    }
  }

  async generateImage(params: GenerateImageParams): Promise<MediaJob> {
    const creds = readMediaCredentials()
    if (!creds.higgsfield) {
      throw { code: 'no_credentials', message: 'Add your Higgsfield credentials in Connections.' }
    }
    const active = this.store.list(200).find(j => j.type === 'image' && (j.status === 'queued' || j.status === 'generating'))
    if (active) throw { code: 'busy', message: 'Image is already generating…' }

    const job = this.store.create({ provider: 'higgsfield', type: 'image', mode: 'text-to-image', model: params.model, prompt: params.prompt })
    this.store.update(job.id, { status: 'generating' })

    try {
      const w = params.width ?? 1024
      const h = params.height ?? 1024
      const ar = w === h ? '1:1' : w > h ? '16:9' : '9:16'
      const result = await higgsfield.generateImage(creds.higgsfield, { prompt: params.prompt, model: params.model, aspectRatio: ar })
      const done = this.store.update(job.id, { status: 'done', resultUrl: result.resultUrl })!
      this._emitJobNotification(done)
      return done
    } catch (err: any) {
      const failed = this.store.update(job.id, { status: 'error', error: err?.message ?? err?.error ?? String(err) })!
      this._emitJobNotification(failed)
      return failed
    }
  }

  async generateVideo(params: GenerateVideoParams): Promise<MediaJob> {
    const creds = readMediaCredentials()
    if (!creds.higgsfield) {
      throw { code: 'no_credentials', message: 'Add your Higgsfield credentials in Connections.' }
    }
    const active = this.store.list(200).find(j => j.type === 'video' && (j.status === 'queued' || j.status === 'generating'))
    if (active) throw { code: 'busy', message: 'Video is already generating…' }

    const job = this.store.create({
      provider: 'higgsfield', type: 'video', mode: params.mode,
      model: params.model, prompt: params.prompt, sourceImageUrl: params.sourceImageUrl,
    })
    this.store.update(job.id, { status: 'generating' })

    try {
      if (params.mode === 'text-to-video' && params.provider === 'higgsfield') {
        // Chained Soul→DoP: stage 1 blocks (T2I), stage 2 is async (I2V poll)
        const plusIdx = params.model.indexOf('+')
        const t2iModel = plusIdx !== -1 ? params.model.slice(0, plusIdx) : (params.t2iModel ?? 'higgsfield-ai/soul/standard')
        const i2vPart  = plusIdx !== -1 ? params.model.slice(plusIdx + 1) : null
        const i2vModel = params.i2vModel ?? (i2vPart ? `higgsfield-ai/${i2vPart}` : 'higgsfield-ai/dop/lite')
        const result = await higgsfield.startTextToVideoJob(creds.higgsfield, {
          prompt:      params.prompt,
          t2iModel,
          i2vModel,
          aspectRatio: params.aspectRatio ?? '16:9',
        })
        this.store.update(job.id, {
          providerJobId:  result.providerJobId,
          stillUrl:       result.stillUrl,
          stage1ModelId:  result.stage1ModelId,
          stage:          2,
        })
        this._startPoll(job.id, result.providerJobId)
        return this.store.get(job.id)!
      }
      // Standard I2V path
      const vjob = await higgsfield.startVideoJob(creds.higgsfield, {
        prompt: params.prompt, sourceImageUrl: params.sourceImageUrl ?? '', model: params.model,
      })
      this.store.update(job.id, { providerJobId: vjob.providerJobId })
      this._startPoll(job.id, vjob.providerJobId)
      return this.store.get(job.id)!
    } catch (err: any) {
      return this.store.update(job.id, { status: 'error', error: err?.message ?? err?.error ?? String(err) })!
    }
  }

  /**
   * Subscribe to live status changes for a job.
   * Returns an unsubscribe function; call it when the SSE connection closes.
   */
  subscribeJob(id: string, onUpdate: (job: MediaJob) => void): () => void {
    if (!this.sseClients.has(id)) this.sseClients.set(id, new Set())
    const set = this.sseClients.get(id)!
    set.add(onUpdate)
    return () => {
      set.delete(onUpdate)
      if (set.size === 0) this.sseClients.delete(id)
    }
  }

  private _notifySubscribers(id: string, job: MediaJob | null): void {
    if (!job) return
    this.sseClients.get(id)?.forEach((fn) => fn(job))
  }

  getJob(id: string): MediaJob | null {
    return this.store.get(id)
  }

  listJobs(limit = 50): MediaJob[] {
    return this.store.list(limit)
  }

  cancelJob(id: string): MediaJob | null {
    const job = this.store.get(id)
    if (!job) return null
    // Don't overwrite terminal states — cancelling a done or errored job is a no-op
    if (['done', 'error', 'cancelled'].includes(job.status)) return job
    const timer = this.polls.get(id)
    if (timer !== undefined) { clearInterval(timer); this.polls.delete(id) }
    if (job.providerJobId && job.provider === 'higgsfield') {
      const creds = readMediaCredentials()
      if (creds.higgsfield) higgsfield.cancelJob(creds.higgsfield, job.providerJobId).catch(() => {})
    }
    const cancelled = this.store.update(id, { status: 'cancelled' })
    this._notifySubscribers(id, cancelled)
    return cancelled
  }

  deleteJob(id: string): void {
    const timer = this.polls.get(id)
    if (timer) { clearInterval(timer); this.polls.delete(id) }
    this.store.delete(id)
  }

  getProviderStatus(): { higgsfield: boolean } {
    const creds = readMediaCredentials()
    return {
      higgsfield: !!(creds.higgsfield?.keyId && creds.higgsfield?.keySecret),
    }
  }

  shutdown(): void {
    this._closed = true
    for (const t of this.polls.values()) clearInterval(t)
    this.polls.clear()
    this.sseClients.clear()
    this.store.close()
  }

  private _startPoll(jobId: string, providerJobId: string): void {
    const timer = setInterval(async () => {
      if (this._closed) return
      const job = this.store.get(jobId)
      if (!job || job.status === 'cancelled' || job.status === 'error') {
        clearInterval(timer); this.polls.delete(jobId); return
      }
      try {
        const creds = readMediaCredentials()
        let result: { status: 'generating' | 'done' | 'error'; resultUrl?: string; error?: string }
        if (!creds.higgsfield) {
          if (!this._closed) this.store.update(jobId, { status: 'error', error: 'Higgsfield credentials removed.' })
          clearInterval(timer); this.polls.delete(jobId); return
        }
        result = await higgsfield.pollVideoJob(creds.higgsfield, providerJobId)
        if (result.status === 'done') {
          // Re-read the job before writing 'done' — the user may have cancelled
          // while this async poll iteration was in flight.
          const current = this.store.get(jobId)
          if (current?.status === 'cancelled') {
            clearInterval(timer); this.polls.delete(jobId); return
          }
          if (!this._closed) {
            const updated = this.store.update(jobId, { status: 'done', resultUrl: result.resultUrl ?? null })
            this._notifySubscribers(jobId, updated)
            if (updated) this._emitJobNotification(updated)
          }
          clearInterval(timer); this.polls.delete(jobId)
        } else if (result.status === 'error') {
          const current = this.store.get(jobId)
          if (!current || current.status === 'cancelled') {
            clearInterval(timer); this.polls.delete(jobId); return
          }
          if (!this._closed) {
            const updated = this.store.update(jobId, { status: 'error', error: result.error ?? 'Unknown error' })
            this._notifySubscribers(jobId, updated)
            if (updated) this._emitJobNotification(updated)
          }
          clearInterval(timer); this.polls.delete(jobId)
        }
      } catch (err: any) {
        const current = this.store.get(jobId)
        if (!current || current.status === 'cancelled') {
          clearInterval(timer); this.polls.delete(jobId); return
        }
        if (!this._closed) {
          const updated = this.store.update(jobId, { status: 'error', error: err?.message ?? err?.error ?? String(err) })
          this._notifySubscribers(jobId, updated)
          if (updated) this._emitJobNotification(updated)
        }
        clearInterval(timer); this.polls.delete(jobId)
      }
    }, 15_000)
    this.polls.set(jobId, timer)
  }
}
