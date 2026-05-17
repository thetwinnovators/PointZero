// src/lib/providers/huggingface.js
import { HF_CONFIG } from '../hfConfig.js'

// HuggingFace migrated from api-inference.huggingface.co to router.huggingface.co/hf-inference
// (which has correct CORS headers for browser-side requests).
const BASE = 'https://router.huggingface.co/hf-inference'

// HuggingFace's async inference API has no reliable cancel endpoint.
// cancelJob() in mediaGeneration.js only cancels locally.
export const SUPPORTS_CANCEL = false

function _authHeaders() {
  return {
    'Authorization': `Bearer ${HF_CONFIG.token}`,
    'Content-Type': 'application/json',
  }
}

function _normaliseError(res, body) {
  if (res.status === 401) return { code: 'auth',       message: 'Invalid HuggingFace token. Check Settings.' }
  if (res.status === 429) return { code: 'rate_limit', message: 'HuggingFace rate limit hit — try again in a moment.' }
  if (res.status === 503) return { code: 'loading',    message: 'Model is warming up — retrying…' }
  const msg = body?.error ?? body?.message ?? `Request failed (HTTP ${res.status})`
  return { code: 'unknown', message: msg }
}

// Synchronous image generation.
// Returns: { resultUrl: string }   (blob URL)
// Throws:  { code: string, message: string }
export async function generateImage({ prompt, model, width, height }) {
  if (!HF_CONFIG.token) throw { code: 'no_token', message: 'Add your HuggingFace token in Settings.' }

  const body = JSON.stringify({ inputs: prompt, parameters: { width, height } })
  const headers = _authHeaders()

  async function attempt() {
    try {
      return await fetch(`${BASE}/models/${model}`, { method: 'POST', headers, body })
    } catch (err) {
      throw { code: 'network', message: 'Could not reach HuggingFace — check your internet connection.' }
    }
  }

  let res = await attempt()

  // Model loading: retry up to 3 times with a 5 s delay each time.
  if (res.status === 503) {
    for (let i = 0; i < 3; i++) {
      await new Promise(r => setTimeout(r, 5000))
      res = await attempt()
      if (res.status !== 503) break
    }
  }

  if (res.status === 503) throw { code: 'loading', message: 'Model failed to load after 3 retries.' }
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}))
    throw _normaliseError(res, errBody)
  }

  const contentType = res.headers.get('content-type') ?? ''
  if (!contentType.includes('image/')) {
    const errBody = await res.json().catch(() => ({}))
    throw _normaliseError({ status: res.status }, errBody)
  }

  const blob = await res.blob()
  return { resultUrl: URL.createObjectURL(blob) }
}

// Kicks off an async video generation job.
// Returns: { providerJobId: string } for async jobs
//          { providerJobId: null, immediateUrl: string } if the model responded synchronously
// Throws:  { code, message }
export async function startVideoJob({ prompt, sourceImageUrl, model }) {
  if (!HF_CONFIG.token) throw { code: 'no_token', message: 'Add your HuggingFace token in Settings.' }

  // NOTE: Some HF I2V models (e.g. Wan2.1-I2V-14B-720P) may require a publicly
  // accessible HTTPS image URL rather than a base64 data URI. If the model
  // rejects the request, the caller (mediaGeneration.js) should upload the image
  // to a temporary store first. For models that accept data URIs, this works as-is.
  const inputs = sourceImageUrl
    ? { inputs: sourceImageUrl, parameters: { prompt } }
    : { inputs: prompt }

  let res
  try {
    res = await fetch(`${BASE}/models/${model}`, {
      method:  'POST',
      headers: { ..._authHeaders(), 'X-Wait-For-Model': 'false' },
      body:    JSON.stringify(inputs),
    })
  } catch (err) {
    throw { code: 'network', message: 'Could not reach HuggingFace — check your internet connection.' }
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}))
    throw _normaliseError(res, errBody)
  }

  const data = await res.json().catch(() => ({}))

  // Async path: HF returns { id: "..." }
  if (data?.id) return { providerJobId: data.id }

  // Synchronous path: model returned result immediately
  return { providerJobId: null, immediateUrl: data?.url ?? null }
}

// Polls the status of an async video job.
// Returns: { status: 'generating' }
//          { status: 'done', resultUrl: string }
//          { status: 'error', error: string }
// Throws:  { code, message } on HTTP error
// _model is accepted for interface parity with falai.js but unused here.
export async function pollVideoJob(providerJobId, _model) {
  if (!HF_CONFIG.token) throw { code: 'no_token', message: 'Add your HuggingFace token in Settings.' }

  let res
  try {
    res = await fetch(`${BASE}/v1/async/jobs/${providerJobId}`, {
      headers: { 'Authorization': `Bearer ${HF_CONFIG.token}` },
    })
  } catch (err) {
    throw { code: 'network', message: 'Could not reach HuggingFace — check your internet connection.' }
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}))
    throw _normaliseError(res, errBody)
  }

  const data = await res.json()

  if (data.status === 'succeeded') {
    return { status: 'done', resultUrl: data.outputs?.[0]?.url ?? null }
  }
  if (data.status === 'failed') {
    return { status: 'error', error: data.error ?? 'Video generation failed.' }
  }
  return { status: 'generating' }
}
