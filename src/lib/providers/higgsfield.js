// src/lib/providers/higgsfield.js
// Higgsfield AI adapter — image and video generation. v2
// API docs: https://higgsfield.ai/docs/api
import { HIGGSFIELD_CONFIG } from '../higgsfieldConfig.js'

const BASE = '/api/higgsfield'

export const SUPPORTS_CANCEL = false

function _authHeaders() {
  return {
    'Authorization': `Key ${HIGGSFIELD_CONFIG.keyId}:${HIGGSFIELD_CONFIG.keySecret}`,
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
// Higgsfield requires specific resolution literals — inferred from aspect ratio + model tier.
const _IMAGE_RES = {
  '1:1':  { standard: '1536x1536', hd: '2048x2048' },
  '16:9': { standard: '1696x960',  hd: '2048x1152' },
  '9:16': { standard: '960x1696',  hd: '1152x2048' },
}

export async function generateImage({ prompt, model, width, height }) {
  if (!HIGGSFIELD_CONFIG.keyId || !HIGGSFIELD_CONFIG.keySecret) throw { code: 'no_token', message: 'Add your Higgsfield credentials in Connections.' }

  const aspect_ratio = width === height ? '1:1' : width > height ? '16:9' : '9:16'
  const tier = (model ?? '').includes('hd') ? 'hd' : 'standard'
  const width_and_height = _IMAGE_RES[aspect_ratio]?.[tier] ?? '1536x1536'

  let res
  try {
    res = await fetch(`${BASE}/v1/text2image/soul`, {
      method: 'POST',
      headers: _authHeaders(),
      body: JSON.stringify({ params: { prompt, aspect_ratio, width_and_height } }),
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

  // Map internal model IDs → Higgsfield DOP model names
  const MODEL_MAP = {
    'higgsfield/cosmos-1.5b': 'dop-lite',
    'higgsfield/cosmos-7b':   'dop-preview',
  }
  const higgsfieldModel = MODEL_MAP[model] ?? 'dop-lite'

  const endpoint = `${BASE}/v1/image2video/dop`

  const payload = sourceImageUrl
    ? { prompt, model: higgsfieldModel, input_images: [sourceImageUrl], enhance_prompt: true }
    : { prompt, model: higgsfieldModel, enhance_prompt: true }

  let res
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: _authHeaders(),
      body: JSON.stringify({ params: payload }),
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
    res = await fetch(`${BASE}/requests/${providerJobId}/status`, {
      headers: _authHeaders(),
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

  if (status === 'failed' || status === 'error' || status === 'nsfw' || status === 'canceled') {
    const errMsg = data?.error ?? data?.message
      ?? (status === 'nsfw' ? 'Content rejected by Higgsfield safety filter.' : 'Video generation failed on Higgsfield.')
    return { status: 'error', error: typeof errMsg === 'string' ? errMsg : JSON.stringify(errMsg) }
  }

  return { status: 'generating' }
}
