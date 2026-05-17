// src/lib/mediaGeneration.js
import { createJob, saveJob, updateJob, getJob, getActiveJob, loadJobs } from './generationHistory.js'
import * as hf from './providers/huggingface.js'
import * as fal from './providers/falai.js'

// Images → HuggingFace (free tier supports FLUX / SDXL)
// Video  → Fal.ai     (HF free tier doesn't host video models)
const _imageProvider = () => hf
const _videoProvider = () => fal

// jobId → intervalId for active video polling loops
const _polls = new Map()

// ── Images ──────────────────────────────────────────────────────────────────

export async function generateImage({ prompt, model, width, height }) {
  if (getActiveJob('image')) throw { code: 'busy', message: 'Image is already generating…' }

  const job = createJob({ type: 'image', mode: 'text-to-image', provider: 'huggingface', model, prompt })
  saveJob(job)

  try {
    updateJob(job.id, { status: 'generating' })
    const { resultUrl } = await _imageProvider().generateImage({ prompt, model, width, height })
    return updateJob(job.id, { status: 'done', resultUrl })
  } catch (err) {
    return updateJob(job.id, { status: 'error', error: err.message ?? JSON.stringify(err) })
  }
}

// ── Video ────────────────────────────────────────────────────────────────────

export async function generateVideo({ prompt, sourceImageUrl, model, mode }) {
  if (getActiveJob('video')) throw { code: 'busy', message: 'Video is already generating…' }

  const job = createJob({
    type: 'video', mode, provider: 'falai', model,
    prompt, sourceImageUrl: sourceImageUrl ?? null,
  })
  // Note: the getActiveJob → createJob → saveJob sequence runs synchronously
  // (no await between them), so two sequential same-tick calls are safely
  // serialised. However, two truly concurrent callers (e.g. in tests that don't
  // await the first call) both see no active job before either persists — the UI
  // busy guard is the intended last line of defence for the concurrent case.
  saveJob(job)

  try {
    updateJob(job.id, { status: 'generating' })
    const { providerJobId, immediateUrl } = await _videoProvider().startVideoJob({ prompt, sourceImageUrl, model })

    if (immediateUrl) return updateJob(job.id, { status: 'done', resultUrl: immediateUrl })

    updateJob(job.id, { providerJobId })
    _startPoll(job.id, providerJobId)
    return getJob(job.id)
  } catch (err) {
    return updateJob(job.id, { status: 'error', error: err.message ?? JSON.stringify(err) })
  }
}

function _startPoll(jobId, providerJobId) {
  const id = setInterval(async () => {
    const current = getJob(jobId)
    if (!current || current.status === 'cancelled' || current.status === 'error') {
      clearInterval(id); _polls.delete(jobId); return
    }
    try {
      // model is passed so the provider can construct model-scoped poll URLs
      // (required by Fal.ai; HuggingFace ignores the second argument).
      const result = await _videoProvider().pollVideoJob(providerJobId, current.model)
      if (result.status === 'done') {
        updateJob(jobId, { status: 'done', resultUrl: result.resultUrl })
        clearInterval(id); _polls.delete(jobId)
      } else if (result.status === 'error') {
        updateJob(jobId, { status: 'error', error: result.error })
        clearInterval(id); _polls.delete(jobId)
      }
      // 'generating' → keep polling
    } catch (err) {
      updateJob(jobId, { status: 'error', error: err.message ?? JSON.stringify(err) })
      clearInterval(id); _polls.delete(jobId)
    }
  }, 15_000)
  _polls.set(jobId, id)
}

// ── Shared ───────────────────────────────────────────────────────────────────

export function getJobStatus(jobId) {
  return getJob(jobId)
}

// Local-only cancellation. HuggingFace does not support upstream job cancel.
// Note: a poll tick already past the `await pollVideoJob` call may still write
// a final 'done' status after cancellation. This is an accepted limitation.
export function cancelJob(jobId) {
  const id = _polls.get(jobId)
  if (id) { clearInterval(id); _polls.delete(jobId) }
  return updateJob(jobId, { status: 'cancelled' })
}

// Call once on app startup.
// Image jobs cannot be resumed (they were synchronous HTTP calls).
// Video jobs with a providerJobId can resume polling.
export function resumeInterruptedJobs() {
  for (const job of loadJobs()) {
    // Null out session-only blob URLs — they become stale after a reload.
    if (job.resultUrl?.startsWith('blob:')) {
      updateJob(job.id, { resultUrl: null })
    }

    if (job.status !== 'queued' && job.status !== 'generating') continue

    if (job.type === 'video' && job.providerJobId) {
      if (!_polls.has(job.id)) _startPoll(job.id, job.providerJobId)
    } else {
      updateJob(job.id, { status: 'error', error: 'Generation interrupted by page reload.' })
    }
  }
}

// Test helper — clears all active poll intervals. Call in afterEach.
export function _resetPollsForTest() {
  for (const id of _polls.values()) clearInterval(id)
  _polls.clear()
}
