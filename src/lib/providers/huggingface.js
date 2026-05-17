// src/lib/providers/huggingface.js
import { HF_CONFIG } from '../hfConfig.js'

const BASE = 'https://api-inference.huggingface.co'

// HuggingFace's async inference API has no reliable cancel endpoint.
// cancelJob() in mediaGeneration.js only cancels locally.
export const SUPPORTS_CANCEL = false

function _authHeaders() {
  return {
    'Authorization': `Bearer ${HF_CONFIG.token}`,
    'Content-Type': 'application/json',
  }
}

function _mkError(code, message) {
  return Object.assign(new Error(message), { code, message })
}

function _normaliseError(res, body) {
  if (res.status === 401) return _mkError('auth',       'Invalid HuggingFace token. Check Settings.')
  if (res.status === 429) return _mkError('rate_limit', 'HuggingFace rate limit hit — try again in a moment.')
  if (res.status === 503) return _mkError('loading',    'Model is warming up — retrying…')
  const msg = body?.error ?? body?.message ?? `Request failed (HTTP ${res.status})`
  return _mkError('unknown', msg)
}

// Synchronous image generation.
// Returns: { resultUrl: string }   (blob URL)
// Throws:  { code: string, message: string }
export async function generateImage({ prompt, model, width, height }) {
  if (!HF_CONFIG.token) throw _mkError('no_token', 'Add your HuggingFace token in Settings.')

  const body = JSON.stringify({ inputs: prompt, parameters: { width, height } })
  const headers = _authHeaders()

  async function attempt() {
    return fetch(`${BASE}/models/${model}`, { method: 'POST', headers, body })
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

  if (res.status === 503) throw _mkError('loading', 'Model failed to load after 3 retries.')
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}))
    throw _normaliseError(res, errBody)
  }

  const blob = await res.blob()
  return { resultUrl: URL.createObjectURL(blob) }
}

// Kicks off an async video generation job.
// Returns: { providerJobId: string } for async jobs
//          { providerJobId: null, immediateUrl: string } if the model responded synchronously
// Throws:  { code, message }
export async function startVideoJob({ prompt, sourceImageUrl, model }) {
  if (!HF_CONFIG.token) throw _mkError('no_token', 'Add your HuggingFace token in Settings.')

  const inputs = sourceImageUrl
    ? { inputs: sourceImageUrl, parameters: { prompt } }
    : { inputs: prompt }

  const res = await fetch(`${BASE}/models/${model}`, {
    method:  'POST',
    headers: { ..._authHeaders(), 'X-Wait-For-Model': 'false' },
    body:    JSON.stringify(inputs),
  })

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
export async function pollVideoJob(providerJobId) {
  if (!HF_CONFIG.token) throw _mkError('no_token', 'Add your HuggingFace token in Settings.')

  const res = await fetch(`${BASE}/v1/async/jobs/${providerJobId}`, {
    headers: { 'Authorization': `Bearer ${HF_CONFIG.token}` },
  })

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
