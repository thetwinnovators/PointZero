// src/lib/providers/higgsfield.js
// Higgsfield AI adapter — image and video generation.
// API docs: https://higgsfield.ai/docs/api
import { HIGGSFIELD_CONFIG } from '../higgsfieldConfig.js'

const BASE = 'https://api.higgsfield.ai/v1'

export const SUPPORTS_CANCEL = false

function _authHeaders() {
  return {
    'Authorization': `Bearer ${HIGGSFIELD_CONFIG.keySecret}`,
    'X-Api-Key-Id': HIGGSFIELD_CONFIG.keyId,
    'Content-Type': 'application/json',
  }
}

function _normaliseError(res, body) {
  if (res.status === 401 || res.status === 403) return { code: 'auth',       message: 'Invalid Higgsfield API key — check Connections.' }
  if (res.status === 429)                        return { code: 'rate_limit', message: 'Higgsfield rate limit hit — try again in a moment.' }
  if (res.status === 402)                        return { code: 'no_credits', message: 'Higgsfield account has no credits remaining.' }
  const msg = body?.message ?? body?.error ?? body?.detail ?? `Request failed (HTTP ${res.status})`
  return { code: 'unknown', message: typeof msg === 'string' ? msg : JSON.stringify(msg) }
}

// Synchronous image generation.
// Returns: { resultUrl: string }  (blob URL from returned image bytes, or HTTPS URL)
// Throws:  { code, message }
export async function generateImage({ prompt, model, width, height }) {
  if (!HIGGSFIELD_CONFIG.keyId || !HIGGSFIELD_CONFIG.keySecret) throw { code: 'no_token', message: 'Add your Higgsfield credentials in Connections.' }

  let res
  try {
    res = await fetch(`${BASE}/generation/text-to-image`, {
      method: 'POST',
      headers: _authHeaders(),
      body: JSON.stringify({ prompt, model, width, height }),
    })
  } catch {
    throw { code: 'network', message: 'Could not reach Higgsfield — check your internet connection.' }
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}))
    throw _normaliseError(res, errBody)
  }

  const contentType = res.headers.get('content-type') ?? ''
  if (contentType.includes('image/')) {
    const blob = await res.blob()
    return { resultUrl: URL.createObjectURL(blob) }
  }

  const data = await res.json().catch(() => ({}))
  const url = data?.url ?? data?.image_url ?? data?.output?.url ?? null
  if (!url) throw { code: 'unknown', message: 'Higgsfield returned no image URL.' }
  return { resultUrl: url }
}

// Kicks off an async video generation job.
// Returns: { providerJobId: string }
//          { providerJobId: null, immediateUrl: string }  if synchronous response
// Throws:  { code, message }
export async function startVideoJob({ prompt, sourceImageUrl, model }) {
  if (!HIGGSFIELD_CONFIG.keyId || !HIGGSFIELD_CONFIG.keySecret) throw { code: 'no_token', message: 'Add your Higgsfield credentials in Connections.' }

  const endpoint = sourceImageUrl
    ? `${BASE}/generation/image-to-video`
    : `${BASE}/generation/text-to-video`

  const payload = sourceImageUrl
    ? { prompt, image_url: sourceImageUrl, model }
    : { prompt, model }

  let res
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: _authHeaders(),
      body: JSON.stringify(payload),
    })
  } catch {
    throw { code: 'network', message: 'Could not reach Higgsfield — check your internet connection.' }
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}))
    throw _normaliseError(res, errBody)
  }

  const data = await res.json().catch(() => ({}))

  // Immediate URL response (synchronous model)
  const immediateUrl = data?.url ?? data?.video_url ?? data?.output?.url ?? null
  if (immediateUrl && !data?.id && !data?.job_id) {
    return { providerJobId: null, immediateUrl }
  }

  const jobId = data?.id ?? data?.job_id ?? null
  if (!jobId) throw { code: 'unknown', message: 'Higgsfield returned no job ID.' }
  return { providerJobId: jobId }
}

// Polls the status of an async video job.
// Returns: { status: 'generating' }
//          { status: 'done', resultUrl: string }
//          { status: 'error', error: string }
// Throws:  { code, message } on HTTP error
export async function pollVideoJob(providerJobId, _model) {
  if (!HIGGSFIELD_CONFIG.keyId || !HIGGSFIELD_CONFIG.keySecret) throw { code: 'no_token', message: 'Add your Higgsfield credentials in Connections.' }

  let res
  try {
    res = await fetch(`${BASE}/generation/${providerJobId}`, {
      headers: {
        'Authorization': `Bearer ${HIGGSFIELD_CONFIG.keySecret}`,
        'X-Api-Key-Id': HIGGSFIELD_CONFIG.keyId,
      },
    })
  } catch {
    throw { code: 'network', message: 'Could not reach Higgsfield — check your internet connection.' }
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}))
    throw _normaliseError(res, errBody)
  }

  const data = await res.json()
  const status = (data?.status ?? '').toLowerCase()

  if (status === 'succeeded' || status === 'completed' || status === 'done') {
    const url = data?.output?.url ?? data?.url ?? data?.video_url ?? data?.outputs?.[0]?.url ?? null
    if (!url) throw { code: 'unknown', message: 'Higgsfield job completed but returned no video URL.' }
    return { status: 'done', resultUrl: url }
  }

  if (status === 'failed' || status === 'error') {
    const errMsg = data?.error ?? data?.message ?? 'Video generation failed on Higgsfield.'
    return { status: 'error', error: typeof errMsg === 'string' ? errMsg : JSON.stringify(errMsg) }
  }

  return { status: 'generating' }
}
