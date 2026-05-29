// daemon/src/media/providers/falai.ts
import type { FalCreds } from '../credentialsReader.js'
import { ensurePublicImageUrl } from '../imageUpload.js'

const SYNC_BASE  = 'https://fal.run'
const QUEUE_BASE = 'https://queue.fal.run'

export interface ImageResult    { resultUrl: string }
export interface VideoJobResult { providerJobId: string }
export interface PollResult     { status: 'generating' | 'done' | 'error'; resultUrl?: string; error?: string }

function authHeaders(c: FalCreds): Record<string, string> {
  return { 'Authorization': `Key ${c.key}`, 'Content-Type': 'application/json' }
}

function throwNormalised(status: number, body: unknown): never {
  const b = body as Record<string, unknown> | null
  if (status === 401) throw { code: 'auth', message: 'Invalid Fal.ai credentials — check Connections.' }
  if (status === 402) throw { code: 'no_credits', message: 'Fal.ai account has no credits remaining.' }
  if (status === 429) throw { code: 'rate_limit', message: 'Fal.ai rate limit hit — try again in a moment.' }
  if (status === 403) {
    const detail = (b?.['detail'] as string | undefined) ?? ''
    if (/locked|balance|credit|exhaust/i.test(detail)) {
      throw { code: 'no_credits', message: 'Fal.ai account has no credits remaining.' }
    }
    throw { code: 'auth', message: 'Invalid Fal.ai credentials — check Connections.' }
  }
  const msg = b?.['message'] ?? b?.['error'] ?? b?.['detail'] ?? `Request failed (HTTP ${status})`
  throw { code: 'provider_error', message: typeof msg === 'string' ? msg : JSON.stringify(msg) }
}

export async function generateImage(c: FalCreds, p: { prompt: string; model: string; imageSize: string }): Promise<ImageResult> {
  let res: Response
  try {
    res = await fetch(`${SYNC_BASE}/${p.model}`, {
      method: 'POST', headers: authHeaders(c),
      body: JSON.stringify({ prompt: p.prompt, image_size: p.imageSize, num_images: 1 }),
    })
  } catch {
    throw { code: 'network', message: 'Could not reach Fal.ai — check your internet connection.' }
  }
  if (!res.ok) throwNormalised(res.status, await res.json().catch(() => ({})))
  const data = await res.json() as Record<string, unknown>
  const images = data?.['images'] as Array<{ url?: string }> | undefined
  const url = images?.[0]?.url ?? null
  if (!url) throw { code: 'provider_error', message: 'Fal.ai returned no image URL.' }
  return { resultUrl: url }
}

export async function startVideoJob(c: FalCreds, p: { prompt: string; sourceImageUrl?: string | null; model: string }): Promise<VideoJobResult> {
  const payload: Record<string, unknown> = { prompt: p.prompt }
  if (p.sourceImageUrl) {
    const publicUrl = await ensurePublicImageUrl(p.sourceImageUrl)
    payload['image_url'] = publicUrl
  }
  let res: Response
  try {
    res = await fetch(`${QUEUE_BASE}/${p.model}`, { method: 'POST', headers: authHeaders(c), body: JSON.stringify(payload) })
  } catch {
    throw { code: 'network', message: 'Could not reach Fal.ai — check your internet connection.' }
  }
  if (!res.ok) throwNormalised(res.status, await res.json().catch(() => ({})))
  const data = await res.json() as Record<string, unknown>
  const id = data?.['request_id'] ?? null
  if (!id) throw { code: 'provider_error', message: 'Fal.ai returned no request_id.' }
  return { providerJobId: id as string }
}

export async function pollVideoJob(c: FalCreds, providerJobId: string, model: string): Promise<PollResult> {
  let res: Response
  try {
    res = await fetch(`${QUEUE_BASE}/${model}/requests/${providerJobId}/status`, {
      headers: { 'Authorization': `Key ${c.key}` },
    })
  } catch {
    throw { code: 'network', message: 'Could not reach Fal.ai — check your internet connection.' }
  }
  if (!res.ok) throwNormalised(res.status, await res.json().catch(() => ({})))
  const data = await res.json() as Record<string, unknown>
  const status = (data?.['status'] as string | undefined) ?? ''
  if (status === 'COMPLETED') {
    let resultRes: Response
    try {
      resultRes = await fetch(`${QUEUE_BASE}/${model}/requests/${providerJobId}`, {
        headers: { 'Authorization': `Key ${c.key}` },
      })
    } catch {
      throw { code: 'network', message: 'Could not reach Fal.ai — check your internet connection.' }
    }
    if (!resultRes.ok) throwNormalised(resultRes.status, await resultRes.json().catch(() => ({})))
    const result = await resultRes.json() as Record<string, unknown>
    const video = result?.['video'] as { url?: string } | undefined
    const output = result?.['output'] as { video?: { url?: string } } | undefined
    const url = video?.url ?? output?.video?.url ?? null
    if (!url) throw { code: 'provider_error', message: 'Fal.ai job completed but returned no video URL.' }
    return { status: 'done', resultUrl: url }
  }
  if (status === 'FAILED') {
    return { status: 'error', error: (data?.['error'] as string | undefined) ?? 'Fal.ai video generation failed.' }
  }
  return { status: 'generating' }
}
