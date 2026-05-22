// daemon/src/media/__tests__/mediaStore.test.ts
import { describe, it, expect, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { initMediaDb } from '../db.js'
import { MediaStore } from '../mediaStore.js'

function makeStore() {
  const db = new Database(':memory:')
  initMediaDb(db)
  // Pass the db directly — MediaStore accepts a Database instance for testing
  return new MediaStore(db)
}

describe('MediaStore', () => {
  let store: MediaStore

  beforeEach(() => { store = makeStore() })

  it('create returns a job with status queued', () => {
    const job = store.create({ provider: 'higgsfield', type: 'image', mode: 'text-to-image', model: 'soul', prompt: 'a cat' })
    expect(job.status).toBe('queued')
    expect(job.id).toBeTruthy()
    expect(job.providerJobId).toBeNull()
    expect(job.resultUrl).toBeNull()
    expect(job.error).toBeNull()
  })

  it('get returns null for unknown id', () => {
    expect(store.get('nope')).toBeNull()
  })

  it('get returns job after create', () => {
    const job = store.create({ provider: 'falai', type: 'video', mode: 'text-to-video', model: 'kling', prompt: 'waves' })
    expect(store.get(job.id)).toMatchObject({ id: job.id, provider: 'falai' })
  })

  it('update changes status and updatedAt', async () => {
    const job = store.create({ provider: 'higgsfield', type: 'image', mode: 'text-to-image', model: 'soul', prompt: 'a dog' })
    await new Promise(r => setTimeout(r, 5))
    const updated = store.update(job.id, { status: 'generating' })
    expect(updated?.status).toBe('generating')
    expect(updated?.updatedAt).not.toBe(job.updatedAt)
  })

  it('update sets resultUrl and status done', () => {
    const job = store.create({ provider: 'higgsfield', type: 'image', mode: 'text-to-image', model: 'soul', prompt: 'a dog' })
    const updated = store.update(job.id, { status: 'done', resultUrl: 'https://example.com/img.jpg' })
    expect(updated?.resultUrl).toBe('https://example.com/img.jpg')
    expect(updated?.status).toBe('done')
  })

  it('update returns null for unknown id', () => {
    expect(store.update('nope', { status: 'done' })).toBeNull()
  })

  it('update with empty patch is a no-op and returns current job', () => {
    const job = store.create({ provider: 'higgsfield', type: 'image', mode: 'text-to-image', model: 'soul', prompt: 'x' })
    const result = store.update(job.id, {})
    expect(result?.id).toBe(job.id)
    expect(result?.status).toBe('queued')
  })

  it('list returns jobs ordered by createdAt DESC', async () => {
    store.create({ provider: 'higgsfield', type: 'image', mode: 'text-to-image', model: 'soul', prompt: 'first' })
    await new Promise(r => setTimeout(r, 5))
    store.create({ provider: 'higgsfield', type: 'image', mode: 'text-to-image', model: 'soul', prompt: 'second' })
    const jobs = store.list()
    expect(jobs.at(0)?.prompt).toBe('second')
    expect(jobs.at(1)?.prompt).toBe('first')
  })

  it('list respects limit', () => {
    for (let i = 0; i < 5; i++) {
      store.create({ provider: 'higgsfield', type: 'image', mode: 'text-to-image', model: 'soul', prompt: `prompt ${i}` })
    }
    expect(store.list(3)).toHaveLength(3)
  })

  it('delete removes the job', () => {
    const job = store.create({ provider: 'higgsfield', type: 'image', mode: 'text-to-image', model: 'soul', prompt: 'bye' })
    store.delete(job.id)
    expect(store.get(job.id)).toBeNull()
  })

  it('delete is a no-op for unknown id', () => {
    expect(() => store.delete('nope')).not.toThrow()
  })
})
