// src/lib/providers/falai.js
// Fal.ai adapter — video generation only.
// Images remain on HuggingFace; Fal.ai is wired in because video models
// (Wan 2.1, CogVideoX etc.) require dedicated GPU hardware not available on
// HuggingFace's free inference tier.
import { FAL_CONFIG } from '../falConfig.js'

const QUEUE_BASE = 'https://queue.fal.run'

// Fal.ai does not expose a job-cancel endpoint; cancellation is local-only.
export const SUPPORTS_CANCEL = false

function _authHeaders() {
  return {
    'Authorization': `Key ${FAL_CONFIG.key}`,
    'Content-Type': 'application/json',
  }
}

function _normaliseError(res, body) {
  if (res.status === 401 || res.status === 403) return { code: 'auth',       message: 'Invalid Fal.ai key — check Settings.' }
  if (res.status === 429)                        return { code: 'rate_limit', message: 'Fal.ai rate limit hit — try again in a moment.' }
  const detail = body?.detail ?? body?.message ?? body?.error
  const msg = typeof detail === 'string' ? detail : detail ? JSON.stringify(detail) : `Request failed (HTTP ${res.status})`
  return { code: 'unknown', message: msg }
}

// Kicks off an async video generation job via Fal.ai's queue API.
// Returns: { providerJobId: string }
// Throws:  { code, message }
export async function startVideoJob({ prompt, sourceImageUrl, model }) {
  if (!FAL_CONFIG.key) throw { code: 'no_token', message: 'Add your Fal.ai API key in Settings.' }

  // sourceImageUrl may be a base64 data URI or an HTTPS URL.
  // Fal.ai accepts both formats on supported models.
  const payload = sourceImageUrl
    ? { image_url: sourceImageUrl, prompt }
    : { prompt }

  let res
  try {
    res = await fetch(`${QUEUE_BASE}/${model}`, {
      method:  'POST',
      headers: _authHeaders(),
      body:    JSON.stringify(payload),
    })
  } catch (err) {
    throw { code: 'network', message: 'Could not reach Fal.ai — check your internet connection.' }
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}))
    throw _normaliseError(res, errBody)
  }

  const data = await res.json()
  if (data?.request_id) return { providerJobId: data.request_id }
  throw { code: 'unknown', message: 'Fal.ai returned no request_id.' }
}

// Polls status + fetches result when complete.
// model is required to construct the queue status/result URLs.
// Returns: { status: 'generating' }
//          { status: 'done', resultUrl: string }
//          { status: 'error', error: string }
// Throws:  { code, message } on HTTP error
export async function pollVideoJob(providerJobId, model) {
  if (!FAL_CONFIG.key) throw { code: 'no_token', message: 'Add your Fal.ai API key in Settings.' }

  let statusRes
  try {
    statusRes = await fetch(`${QUEUE_BASE}/${model}/requests/${providerJobId}/status`, {
      headers: { 'Authorization': `Key ${FAL_CONFIG.key}` },
    })
  } catch {
    throw { code: 'network', message: 'Could not reach Fal.ai — check your internet connection.' }
  }

  if (!statusRes.ok) {
    const errBody = await statusRes.json().catch(() => ({}))
    throw _normaliseError(statusRes, errBody)
  }

  const statusData = await statusRes.json()

  if (statusData.status === 'COMPLETED') {
    let resultRes
    try {
      resultRes = await fetch(`${QUEUE_BASE}/${model}/requests/${providerJobId}`, {
        headers: { 'Authorization': `Key ${FAL_CONFIG.key}` },
      })
    } catch {
      throw { code: 'network', message: 'Could not reach Fal.ai — check your internet connection.' }
    }

    if (!resultRes.ok) {
      const errBody = await resultRes.json().catch(() => ({}))
      throw _normaliseError(resultRes, errBody)
    }

    const result = await resultRes.json()
    // Fal.ai returns { video: { url } } or { videos: [{ url }] } depending on model
    const url = result?.video?.url ?? result?.videos?.[0]?.url ?? null
    if (!url) throw { code: 'unknown', message: 'Fal.ai completed but returned no video URL.' }
    return { status: 'done', resultUrl: url }
  }

  if (statusData.status === 'FAILED') {
    const errMsg = statusData?.error ?? statusData?.detail ?? 'Video generation failed on Fal.ai.'
    return { status: 'error', error: typeof errMsg === 'string' ? errMsg : JSON.stringify(errMsg) }
  }

  // IN_QUEUE or IN_PROGRESS → still running
  return { status: 'generating' }
}
