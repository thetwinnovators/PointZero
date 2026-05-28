// daemon/src/media/providers/higgsfield.ts
import type { HiggsfieldCreds } from '../credentialsReader.js'
import { ensurePublicImageUrl } from '../imageUpload.js'

const BASE = 'https://platform.higgsfield.ai'

export interface ImageResult    { resultUrl: string }
export interface VideoJobResult { providerJobId: string }
export interface PollResult     { status: 'generating' | 'done' | 'error'; resultUrl?: string; error?: string }

function authHeaders(c: HiggsfieldCreds): Record<string, string> {
  return { 'Authorization': `Key ${c.keyId}:${c.keySecret}`, 'Content-Type': 'application/json', 'Accept': 'application/json' }
}

function throwNormalised(status: number, body: unknown): never {
  if (status === 401)  throw { code: 'auth',       message: 'Invalid Higgsfield credentials — check Connections.' }
  if (status === 402)  throw { code: 'no_credits', message: 'Higgsfield account has no credits remaining.' }
  if (status === 429)  throw { code: 'rate_limit', message: 'Higgsfield rate limit hit — try again in a moment.' }
  const b = body as Record<string, unknown> | null
  if (status === 403) {
    const detail = b?.['detail'] as string | undefined
    if (typeof detail === 'string' && detail.toLowerCase().includes('credit')) {
      throw { code: 'no_credits', message: 'Higgsfield account has no credits remaining.' }
    }
    throw { code: 'auth', message: 'Invalid Higgsfield credentials — check Connections.' }
  }
  // Pydantic v2 validation errors come back as { detail: [{type, loc, msg, input, url}] }
  const detail = b?.['detail']
  if (Array.isArray(detail) && detail[0]?.type === 'url_too_long') {
    throw { code: 'url_too_long', message: 'Source image URL too long — upload to tmpfiles failed or was bypassed.' }
  }
  const rawMsg = b?.['message'] ?? b?.['error'] ?? (Array.isArray(detail) ? null : detail)
  const msg = rawMsg != null
    ? `${typeof rawMsg === 'string' ? rawMsg : JSON.stringify(rawMsg)} (HTTP ${status})`
    : `Request failed (HTTP ${status})`
  console.error('[higgsfield] API error', status, JSON.stringify(b).slice(0, 200))
  throw { code: 'provider_error', message: msg }
}

async function submitJob(c: HiggsfieldCreds, modelId: string, payload: unknown): Promise<string> {
  let res: Response
  try {
    console.log('[higgsfield] POST', `${BASE}/${modelId}`)
    res = await fetch(`${BASE}/${modelId}`, { method: 'POST', headers: authHeaders(c), body: JSON.stringify(payload) })
  } catch (netErr: any) {
    console.error('[higgsfield] fetch failed', netErr?.cause ?? netErr?.code ?? netErr?.message ?? netErr)
    throw { code: 'network', message: `Could not reach Higgsfield: ${netErr?.cause?.code ?? netErr?.code ?? netErr?.message ?? 'unknown network error'}` }
  }
  if (!res.ok) throwNormalised(res.status, await res.json().catch(() => ({})))
  const data = await res.json().catch(() => ({})) as Record<string, unknown>
  const id = data?.['request_id'] ?? null
  if (!id) throw { code: 'provider_error', message: 'Higgsfield returned no request_id.' }
  return id as string
}

async function pollOnce(c: HiggsfieldCreds, requestId: string): Promise<Record<string, unknown>> {
  const url = `${BASE}/requests/${requestId}/status`
  console.log('[higgsfield] GET', url)
  let res: Response
  try {
    res = await fetch(url, { headers: { 'Authorization': `Key ${c.keyId}:${c.keySecret}` } })
  } catch (netErr: any) {
    console.error('[higgsfield] poll fetch failed', netErr?.cause ?? netErr?.code ?? netErr?.message ?? netErr)
    throw { code: 'network', message: `Could not reach Higgsfield: ${netErr?.cause?.code ?? netErr?.code ?? netErr?.message ?? 'unknown network error'}` }
  }
  if (!res.ok) throwNormalised(res.status, await res.json().catch(() => ({})))
  const data = await res.json() as Record<string, unknown>
  console.log('[higgsfield] poll status', data?.['status'], JSON.stringify(data).slice(0, 120))
  return data
}

async function pollUntilDone(c: HiggsfieldCreds, requestId: string, timeoutMs = 180_000, _pollIntervalMs = 3_000): Promise<Record<string, unknown>> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, _pollIntervalMs))
    const data   = await pollOnce(c, requestId)
    const status = (data?.['status'] as string | undefined) ?? ''
    if (status === 'completed') return data
    if (status === 'failed') throw { code: 'provider_error', message: (data?.['error'] as string | undefined) ?? 'Generation failed.' }
    if (status === 'nsfw')   throw { code: 'nsfw', message: 'Content rejected by Higgsfield safety filter.' }
  }
  throw { code: 'timeout', message: 'Image generation timed out after 3 minutes.' }
}

export async function generateImage(c: HiggsfieldCreds, p: { prompt: string; model: string; aspectRatio: string }): Promise<ImageResult> {
  const requestId = await submitJob(c, p.model, { prompt: p.prompt, aspect_ratio: p.aspectRatio, resolution: '720p' })
  const completed = await pollUntilDone(c, requestId)
  const images = completed?.['images'] as Array<{ url?: string }> | undefined
  const url = images?.[0]?.url ?? null
  if (!url) throw { code: 'provider_error', message: 'Higgsfield completed but returned no image URL.' }
  return { resultUrl: url }
}

export async function startVideoJob(
  c: HiggsfieldCreds,
  p: { prompt: string; sourceImageUrl: string; model: string },
): Promise<VideoJobResult> {
  if (!p.sourceImageUrl) {
    throw { code: 'bad_input', message: 'Img->Video requires a source image.' }
  }

  // Higgsfield rejects URLs >2083 chars and does not accept inline base64.
  // If the client sent a data: URL (from a dropped file), upload it to a public
  // host first and pass the returned CDN URL.
  let publicUrl: string
  try {
    publicUrl = await ensurePublicImageUrl(p.sourceImageUrl)
  } catch (e: any) {
    throw { code: 'provider_error', message: e?.message ?? 'Could not prepare source image.' }
  }

  const requestId = await submitJob(c, p.model, {
    image_url: publicUrl,
    prompt:    p.prompt,
    duration:  5,
  })
  return { providerJobId: requestId }
}

export async function pollVideoJob(c: HiggsfieldCreds, providerJobId: string): Promise<PollResult> {
  const data   = await pollOnce(c, providerJobId)
  const status = ((data?.['status'] as string | undefined) ?? '').toLowerCase()
  if (status === 'completed') {
    const video = data?.['video'] as { url?: string } | undefined
    const url = video?.url ?? null
    if (!url) throw { code: 'provider_error', message: 'Higgsfield job completed but returned no video URL.' }
    return { status: 'done', resultUrl: url }
  }
  if (status === 'failed' || status === 'nsfw') {
    const errMsg = data?.['error'] ?? (status === 'nsfw' ? 'Content rejected by safety filter.' : 'Video generation failed.')
    return { status: 'error', error: typeof errMsg === 'string' ? errMsg : JSON.stringify(errMsg) }
  }
  return { status: 'generating' }
}

export async function cancelJob(c: HiggsfieldCreds, requestId: string): Promise<void> {
  try {
    await fetch(`${BASE}/requests/${requestId}/cancel`, { method: 'POST', headers: authHeaders(c) })
  } catch { /* best-effort */ }
}

/**
 * Higgsfield does NOT expose a pure text-to-video endpoint. We chain Soul (T2I)
 * into DoP (I2V) using the same prompt, then return a synthetic two-stage job
 * descriptor that mediaService.ts will poll.
 *
 * Stage 1 (Soul) blocks here — it's fast (<30s) and the result feeds Stage 2.
 * Stage 2 (DoP) returns its request_id so the existing poll loop handles it.
 */
export async function startTextToVideoJob(
  c: HiggsfieldCreds,
  p: { prompt: string; t2iModel: string; i2vModel: string; aspectRatio: string },
): Promise<{ providerJobId: string; stillUrl: string; stage1ModelId: string }> {
  // Stage 1 — Soul T2I (synchronous wait)
  const t2iRequestId = await submitJob(c, p.t2iModel, {
    prompt:        p.prompt,
    aspect_ratio:  p.aspectRatio,
    resolution:    '720p',
  })
  const completed = await pollUntilDone(c, t2iRequestId)
  const images    = completed?.['images'] as Array<{ url?: string }> | undefined
  const stillUrl  = images?.[0]?.url ?? null
  if (!stillUrl) throw { code: 'provider_error', message: 'T2V stage 1 (Soul) returned no image.' }

  // Stage 2 — DoP I2V (returns request_id, the existing poll loop handles it)
  const i2vRequestId = await submitJob(c, p.i2vModel, {
    image_url: stillUrl,
    prompt:    p.prompt,
    duration:  5,
  })
  return { providerJobId: i2vRequestId, stillUrl, stage1ModelId: p.t2iModel }
}
