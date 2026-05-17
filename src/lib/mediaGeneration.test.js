// src/lib/mediaGeneration.test.js
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as hf  from './providers/huggingface.js'
import * as fal from './providers/falai.js'
import { HF_CONFIG }  from './hfConfig.js'
import { FAL_CONFIG } from './falConfig.js'
import {
  generateImage, generateVideo, getJobStatus, cancelJob,
  resumeInterruptedJobs, _resetPollsForTest,
} from './mediaGeneration.js'

beforeEach(() => {
  HF_CONFIG.token = 'hf_test_token'
  FAL_CONFIG.key  = 'fal_test_key'
  localStorage.clear()
  vi.useFakeTimers()
})
afterEach(() => {
  _resetPollsForTest()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('generateImage', () => {
  it('creates a done job with resultUrl on success', async () => {
    vi.spyOn(hf, 'generateImage').mockResolvedValueOnce({ resultUrl: 'blob:fake' })
    const job = await generateImage({
      prompt: 'sunset', model: 'black-forest-labs/FLUX.1-schnell', width: 1024, height: 1024,
    })
    expect(job.status).toBe('done')
    expect(job.resultUrl).toBe('blob:fake')
    expect(job.type).toBe('image')
  })

  it('creates an error job when the provider throws', async () => {
    vi.spyOn(hf, 'generateImage').mockRejectedValueOnce({ code: 'rate_limit', message: 'Rate limited.' })
    const job = await generateImage({
      prompt: 'x', model: 'black-forest-labs/FLUX.1-schnell', width: 1024, height: 1024,
    })
    expect(job.status).toBe('error')
    expect(job.error).toContain('Rate limited')
  })

  it('throws busy error when an image job is already active', async () => {
    vi.spyOn(hf, 'generateImage').mockResolvedValue({ resultUrl: 'blob:fake' })
    // Start one, don't await — leaves it in 'generating' state
    const p = generateImage({ prompt: 'a', model: 'm', width: 512, height: 512 })
    await expect(
      generateImage({ prompt: 'b', model: 'm', width: 512, height: 512 })
    ).rejects.toMatchObject({ code: 'busy' })
    await p // clean up
  })
})

describe('generateVideo', () => {
  it('creates a generating job and starts polling when providerJobId is returned', async () => {
    vi.spyOn(fal, 'startVideoJob').mockResolvedValueOnce({ providerJobId: 'pj-1' })
    vi.spyOn(fal, 'pollVideoJob').mockResolvedValue({ status: 'generating' })

    const job = await generateVideo({
      prompt: 'waves', sourceImageUrl: 'data:image/jpeg;base64,/9j/abc',
      model: 'fal-ai/wan/v2.1/1.3b/image-to-video', mode: 'image-to-video',
    })
    expect(job.status).toBe('generating')
    expect(job.providerJobId).toBe('pj-1')
    expect(job.provider).toBe('falai')
  })

  it('marks job done when polling returns succeeded', async () => {
    vi.spyOn(fal, 'startVideoJob').mockResolvedValueOnce({ providerJobId: 'pj-2' })
    vi.spyOn(fal, 'pollVideoJob')
      .mockResolvedValueOnce({ status: 'generating' })
      .mockResolvedValueOnce({ status: 'done', resultUrl: 'https://cdn.fal.run/video.mp4' })

    const model = 'fal-ai/wan/v2.1/1.3b/text-to-video'
    const job = await generateVideo({ prompt: 'rain', sourceImageUrl: null, model, mode: 'text-to-video' })

    // Advance two polling intervals (15 s each)
    await vi.advanceTimersByTimeAsync(15_000)
    await vi.advanceTimersByTimeAsync(15_000)

    const updated = getJobStatus(job.id)
    expect(updated.status).toBe('done')
    expect(updated.resultUrl).toBe('https://cdn.fal.run/video.mp4')
  })
})

describe('cancelJob', () => {
  it('marks the job as cancelled in localStorage', async () => {
    vi.spyOn(fal, 'startVideoJob').mockResolvedValueOnce({ providerJobId: 'pj-3' })
    vi.spyOn(fal, 'pollVideoJob').mockResolvedValue({ status: 'generating' })

    const job = await generateVideo({
      prompt: 'fire', sourceImageUrl: null,
      model: 'fal-ai/wan/v2.1/1.3b/text-to-video', mode: 'text-to-video',
    })
    cancelJob(job.id)
    expect(getJobStatus(job.id).status).toBe('cancelled')
  })

  it('stops polling after cancel — pollVideoJob not called after cancel', async () => {
    vi.spyOn(fal, 'startVideoJob').mockResolvedValueOnce({ providerJobId: 'pj-4' })
    const pollSpy = vi.spyOn(fal, 'pollVideoJob').mockResolvedValue({ status: 'generating' })

    const job = await generateVideo({
      prompt: 'storm', sourceImageUrl: null,
      model: 'fal-ai/wan/v2.1/1.3b/text-to-video', mode: 'text-to-video',
    })
    cancelJob(job.id)
    const callsBefore = pollSpy.mock.calls.length

    await vi.advanceTimersByTimeAsync(30_000) // two polling intervals
    expect(pollSpy.mock.calls.length).toBe(callsBefore) // no new polls
  })
})

describe('_startPoll error handling', () => {
  it('marks job as error and stops polling when pollVideoJob rejects', async () => {
    vi.spyOn(fal, 'startVideoJob').mockResolvedValueOnce({ providerJobId: 'pj-err' })
    const pollSpy = vi.spyOn(fal, 'pollVideoJob').mockRejectedValue({ code: 'unknown', message: 'Network error' })

    const job = await generateVideo({
      prompt: 'storm', sourceImageUrl: null,
      model: 'fal-ai/wan/v2.1/1.3b/text-to-video', mode: 'text-to-video',
    })

    await vi.advanceTimersByTimeAsync(15_000)

    const updated = getJobStatus(job.id)
    expect(updated.status).toBe('error')
    expect(updated.error).toContain('Network error')

    // No further polls after error
    const callsBefore = pollSpy.mock.calls.length
    await vi.advanceTimersByTimeAsync(15_000)
    expect(pollSpy.mock.calls.length).toBe(callsBefore)
  })

  it('self-clears the interval when job is externally marked error before the tick fires', async () => {
    vi.spyOn(fal, 'startVideoJob').mockResolvedValueOnce({ providerJobId: 'pj-ext' })
    const pollSpy = vi.spyOn(fal, 'pollVideoJob').mockResolvedValue({ status: 'generating' })

    const job = await generateVideo({
      prompt: 'ext', sourceImageUrl: null,
      model: 'fal-ai/wan/v2.1/1.3b/text-to-video', mode: 'text-to-video',
    })

    // Externally mark the job as error (simulates another caller failing it)
    const { updateJob } = await import('./generationHistory.js')
    updateJob(job.id, { status: 'error', error: 'External error' })

    // Advance one interval — the poll tick should see the error status and self-clear
    await vi.advanceTimersByTimeAsync(15_000)
    const callsAfterOneTick = pollSpy.mock.calls.length

    await vi.advanceTimersByTimeAsync(15_000)
    // No additional polls after self-clear
    expect(pollSpy.mock.calls.length).toBe(callsAfterOneTick)
  })
})

describe('resumeInterruptedJobs', () => {
  it('marks stale image jobs as error on startup', async () => {
    // Simulate a job that was persisted as 'generating' before a reload
    const { createJob, saveJob } = await import('./generationHistory.js')
    const stale = createJob({ type: 'image', status: 'generating', prompt: 'stale' })
    saveJob(stale)

    resumeInterruptedJobs()

    const { getJob } = await import('./generationHistory.js')
    expect(getJob(stale.id).status).toBe('error')
  })

  it('resumes polling for video jobs with a providerJobId', async () => {
    const { createJob, saveJob } = await import('./generationHistory.js')
    const model = 'fal-ai/wan/v2.1/1.3b/text-to-video'
    const videoJob = createJob({
      type: 'video', status: 'generating',
      providerJobId: 'resume-pj-1', model,
      prompt: 'resumable',
    })
    saveJob(videoJob)

    const pollSpy = vi.spyOn(fal, 'pollVideoJob').mockResolvedValue({ status: 'generating' })

    resumeInterruptedJobs()

    // Advance one polling interval — pollVideoJob should have been called with (providerJobId, model)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(pollSpy).toHaveBeenCalledWith('resume-pj-1', model)
  })
})
