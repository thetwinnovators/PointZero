// daemon/src/media/__tests__/routes.test.ts
import { describe, it, expect, vi } from 'vitest'
import Fastify from 'fastify'
import Database from 'better-sqlite3'
import { initMediaDb } from '../db.js'
import { MediaStore } from '../mediaStore.js'
import { MediaService } from '../mediaService.js'
import { registerMediaRoutes } from '../routes.js'

function requireAuth(_req: any, _reply: any) { return true }

async function buildApp() {
  const db = new Database(':memory:')
  initMediaDb(db)
  const store = new MediaStore(db)
  const svc = new MediaService(':memory:')
  ;(svc as any).store = store
  const app = Fastify()
  registerMediaRoutes(app, svc, requireAuth)
  await app.ready()
  return { app, svc }
}

describe('GET /media/providers', () => {
  it('returns provider status object', async () => {
    const { app, svc } = await buildApp()
    vi.spyOn(svc, 'getProviderStatus').mockReturnValue({ higgsfield: false, falai: true })
    const res = await app.inject({ method: 'GET', url: '/media/providers' })
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ higgsfield: false, falai: true })
    svc.shutdown()
    await app.close()
  })
})

describe('GET /media/jobs', () => {
  it('returns jobs array', async () => {
    const { app, svc } = await buildApp()
    vi.spyOn(svc, 'listJobs').mockReturnValue([])
    const res = await app.inject({ method: 'GET', url: '/media/jobs' })
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ jobs: [] })
    svc.shutdown()
    await app.close()
  })
})

describe('GET /media/job/:id', () => {
  it('returns 404 when job not found', async () => {
    const { app, svc } = await buildApp()
    vi.spyOn(svc, 'getJob').mockReturnValue(null)
    const res = await app.inject({ method: 'GET', url: '/media/job/notfound' })
    expect(res.statusCode).toBe(404)
    svc.shutdown()
    await app.close()
  })

  it('returns job when found', async () => {
    const { app, svc } = await buildApp()
    const mockJob = { id: 'abc', status: 'done', provider: 'higgsfield' } as any
    vi.spyOn(svc, 'getJob').mockReturnValue(mockJob)
    const res = await app.inject({ method: 'GET', url: '/media/job/abc' })
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body).id).toBe('abc')
    svc.shutdown()
    await app.close()
  })
})

describe('POST /media/generate-image', () => {
  it('returns 400 when provider missing', async () => {
    const { app, svc } = await buildApp()
    const res = await app.inject({
      method: 'POST', url: '/media/generate-image',
      payload: { model: 'soul', prompt: 'a cat' },
    })
    expect(res.statusCode).toBe(400)
    svc.shutdown()
    await app.close()
  })

  it('returns job on success', async () => {
    const { app, svc } = await buildApp()
    const mockJob = { id: 'img1', status: 'done', resultUrl: 'https://x.test/img.jpg' } as any
    vi.spyOn(svc, 'generateImage').mockResolvedValue(mockJob)
    const res = await app.inject({
      method: 'POST', url: '/media/generate-image',
      payload: { provider: 'higgsfield', model: 'soul', prompt: 'a cat' },
    })
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body).id).toBe('img1')
    svc.shutdown()
    await app.close()
  })

  it('returns 400 with error shape on service throw', async () => {
    const { app, svc } = await buildApp()
    vi.spyOn(svc, 'generateImage').mockRejectedValue({ code: 'no_credentials', message: 'Add your credentials.' })
    const res = await app.inject({
      method: 'POST', url: '/media/generate-image',
      payload: { provider: 'higgsfield', model: 'soul', prompt: 'a cat' },
    })
    expect(res.statusCode).toBe(400)
    const body = JSON.parse(res.body)
    expect(body.code).toBe('no_credentials')
    svc.shutdown()
    await app.close()
  })
})

describe('POST /media/generate-video', () => {
  it('returns 400 when mode missing', async () => {
    const { app, svc } = await buildApp()
    const res = await app.inject({
      method: 'POST', url: '/media/generate-video',
      payload: { provider: 'higgsfield', model: 'dop/lite', prompt: 'waves' },
    })
    expect(res.statusCode).toBe(400)
    svc.shutdown()
    await app.close()
  })

  it('returns job on success', async () => {
    const { app, svc } = await buildApp()
    const mockJob = { id: 'vid1', status: 'generating', type: 'video' } as any
    vi.spyOn(svc, 'generateVideo').mockResolvedValue(mockJob)
    const res = await app.inject({
      method: 'POST', url: '/media/generate-video',
      payload: { provider: 'higgsfield', model: 'dop/lite', prompt: 'waves', mode: 'image-to-video' },
    })
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body).id).toBe('vid1')
    svc.shutdown()
    await app.close()
  })

  it('returns 400 with error shape on service throw', async () => {
    const { app, svc } = await buildApp()
    vi.spyOn(svc, 'generateVideo').mockRejectedValue({ code: 'busy', message: 'Video is already generating…' })
    const res = await app.inject({
      method: 'POST', url: '/media/generate-video',
      payload: { provider: 'higgsfield', model: 'dop/lite', prompt: 'waves', mode: 'text-to-video' },
    })
    expect(res.statusCode).toBe(400)
    const body = JSON.parse(res.body)
    expect(body.code).toBe('busy')
    svc.shutdown()
    await app.close()
  })
})

describe('POST /media/job/:id/cancel', () => {
  it('returns 404 when job not found', async () => {
    const { app, svc } = await buildApp()
    vi.spyOn(svc, 'cancelJob').mockReturnValue(null)
    const res = await app.inject({ method: 'POST', url: '/media/job/nope/cancel', payload: {} })
    expect(res.statusCode).toBe(404)
    svc.shutdown()
    await app.close()
  })
})

describe('DELETE /media/job/:id', () => {
  it('returns 200 on success', async () => {
    const { app, svc } = await buildApp()
    vi.spyOn(svc, 'getJob').mockReturnValue({ id: 'x' } as any)
    vi.spyOn(svc, 'deleteJob').mockImplementation(() => {})
    const res = await app.inject({ method: 'DELETE', url: '/media/job/x' })
    expect(res.statusCode).toBe(200)
    svc.shutdown()
    await app.close()
  })

  it('returns 404 when job not found', async () => {
    const { app, svc } = await buildApp()
    vi.spyOn(svc, 'getJob').mockReturnValue(null)
    const res = await app.inject({ method: 'DELETE', url: '/media/job/nope' })
    expect(res.statusCode).toBe(404)
    svc.shutdown()
    await app.close()
  })
})
