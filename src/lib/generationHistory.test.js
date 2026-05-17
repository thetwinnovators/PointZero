import { describe, it, expect, beforeEach } from 'vitest'
import {
  createJob, saveJob, loadJobs, updateJob, getJob,
  getLastDoneJob, getActiveJob,
} from './generationHistory.js'

beforeEach(() => { localStorage.clear() })

describe('createJob', () => {
  it('returns a job with all required fields and sensible defaults', () => {
    const job = createJob({ prompt: 'a sunset' })
    expect(job.prompt).toBe('a sunset')
    expect(job.status).toBe('queued')
    expect(job.type).toBe('image')
    expect(job.mode).toBe('text-to-image')
    expect(job.provider).toBe('huggingface')
    expect(job.providerJobId).toBeNull()
    expect(job.resultUrl).toBeNull()
    expect(job.thumbnailUrl).toBeNull()
    expect(job.error).toBeNull()
    expect(typeof job.id).toBe('string')
    expect(job.id.length).toBeGreaterThan(0)
    expect(typeof job.createdAt).toBe('number')
    expect(typeof job.updatedAt).toBe('number')
  })

  it('allows overriding any default via partial', () => {
    const job = createJob({ type: 'video', mode: 'image-to-video', model: 'Wan-AI/Wan2.1-I2V-14B-720P' })
    expect(job.type).toBe('video')
    expect(job.mode).toBe('image-to-video')
    expect(job.model).toBe('Wan-AI/Wan2.1-I2V-14B-720P')
  })
})

describe('saveJob / loadJobs', () => {
  it('persists a new job and retrieves it', () => {
    const job = createJob({ prompt: 'hello' })
    saveJob(job)
    const jobs = loadJobs()
    expect(jobs).toHaveLength(1)
    expect(jobs[0].prompt).toBe('hello')
  })

  it('updates an existing job in-place (same id, no duplicate)', () => {
    const job = createJob({ prompt: 'hello' })
    saveJob(job)
    saveJob({ ...job, status: 'done' })
    const jobs = loadJobs()
    expect(jobs).toHaveLength(1)
    expect(jobs[0].status).toBe('done')
  })

  it('evicts the oldest job when the list exceeds 50 entries', () => {
    for (let i = 0; i < 52; i++) saveJob(createJob({ prompt: `job-${i}` }))
    const jobs = loadJobs()
    expect(jobs).toHaveLength(50)
    expect(jobs[0].prompt).toBe('job-2')
  })
})

describe('updateJob', () => {
  it('merges the patch into the existing record', () => {
    const job = createJob({ prompt: 'p' })
    saveJob(job)
    const updated = updateJob(job.id, { status: 'done', resultUrl: 'blob:fake' })
    expect(updated.status).toBe('done')
    expect(updated.resultUrl).toBe('blob:fake')
    expect(updated.prompt).toBe('p')
  })

  it('sets updatedAt to a value >= createdAt', () => {
    const job = createJob({ prompt: 'p' })
    saveJob(job)
    const updated = updateJob(job.id, { status: 'generating' })
    expect(updated.updatedAt).toBeGreaterThanOrEqual(job.createdAt)
  })

  it('returns null for an unknown id', () => {
    expect(updateJob('nonexistent-id', { status: 'done' })).toBeNull()
  })
})

describe('getJob', () => {
  it('returns the job by id', () => {
    const job = createJob({ prompt: 'hi' })
    saveJob(job)
    expect(getJob(job.id)?.prompt).toBe('hi')
  })

  it('returns null when id not found', () => {
    expect(getJob('missing')).toBeNull()
  })
})

describe('getLastDoneJob', () => {
  it('returns the most recently saved done job of the requested type', () => {
    const a = createJob({ type: 'image', status: 'done', prompt: 'first' })
    const b = createJob({ type: 'image', status: 'done', prompt: 'second' })
    saveJob(a); saveJob(b)
    expect(getLastDoneJob('image').prompt).toBe('second')
  })

  it('ignores jobs of a different type', () => {
    saveJob(createJob({ type: 'image', status: 'done', prompt: 'img' }))
    expect(getLastDoneJob('video')).toBeNull()
  })

  it('ignores non-done jobs', () => {
    saveJob(createJob({ type: 'image', status: 'error', prompt: 'fail' }))
    expect(getLastDoneJob('image')).toBeNull()
  })
})

describe('getActiveJob', () => {
  it('returns a queued job', () => {
    const job = createJob({ type: 'image', status: 'queued' })
    saveJob(job)
    expect(getActiveJob('image')?.id).toBe(job.id)
  })

  it('returns a generating job', () => {
    const job = createJob({ type: 'video', status: 'generating' })
    saveJob(job)
    expect(getActiveJob('video')?.id).toBe(job.id)
  })

  it('returns null when no active job of the type exists', () => {
    saveJob(createJob({ type: 'image', status: 'done' }))
    expect(getActiveJob('image')).toBeNull()
  })

  it('returns null when active job is of a different type', () => {
    saveJob(createJob({ type: 'image', status: 'generating' }))
    expect(getActiveJob('video')).toBeNull()
  })
})
