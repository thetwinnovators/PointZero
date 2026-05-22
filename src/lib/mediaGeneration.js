// src/lib/mediaGeneration.js
// Thin client — all work happens in the daemon. Exports the same API as before
// so FlowCreate.jsx requires only minimal changes.
import {
  daemonGenerateImage,
  daemonGenerateVideo,
  daemonGetJob,
  daemonCancelJob,
  daemonDeleteJob,
  daemonListJobs,
  daemonGetProviders,
} from './mediaApi.js'

export async function generateImage({ prompt, model, width, height, provider = 'higgsfield' }) {
  return daemonGenerateImage({ prompt, model, width, height, provider })
}

export async function generateVideo({ prompt, sourceImageUrl, model, mode, provider = 'higgsfield' }) {
  return daemonGenerateVideo({ prompt, sourceImageUrl: sourceImageUrl ?? null, model, mode, provider })
}

// Returns a Promise (was synchronous before — FlowCreate polling loop must await it)
export async function getJobStatus(jobId) {
  return daemonGetJob(jobId).catch(() => null)
}

export async function cancelJob(jobId) {
  return daemonCancelJob(jobId).catch(() => null)
}

export async function deleteJob(jobId) {
  return daemonDeleteJob(jobId).catch(() => null)
}

export async function loadJobs(limit = 50) {
  return daemonListJobs(limit).catch(() => [])
}

export async function getProviderStatus() {
  return daemonGetProviders().catch(() => ({ higgsfield: false, falai: false }))
}

// No-op — daemon handles interrupted video jobs on startup automatically
export function resumeInterruptedJobs() {}
