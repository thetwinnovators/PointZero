// daemon/src/media/providers/higgsfield.ts
import type { HiggsfieldCreds } from '../credentialsReader.js'

const BASE = 'https://platform.higgsfield.ai'

// Higgsfield Soul image generation is synchronous — POST → get image back directly.
// Endpoint is fixed; the model tier only affects which resolution literal we send.
const IMAGE_ENDPOINT = '/v1/text2image/soul'

// Specific resolution strings Higgsfield requires for each aspect ratio + tier.
const IMAGE_RES: Record<string, { standard: string; hd: string }> = {
  '1:1':  { standard: '1536x1536', hd: '2048x2048' },
  '16:9': { standard: '1696x960',  hd: '2048x1152' },
  '9:16': { standard: '960x1696',  hd: '1152x2048' },
}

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
  const rawMsg = b?.['message'] ?? b?.['error'] ?? b?.['detail']
  const msg = rawMsg != null
    ? `${typeof rawMsg === 'string' ? rawMsg : JSON.stringify(rawMsg)} (HTTP ${status})`
    : `Request failed (HTTP ${status})`
  console.error('[higgsfield] throwNormalised', status, JSON.stringify(b).slice(0, 200))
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
  // Try /v1/requests first (new versioned API); fall back to /requests (old path).
  const url = `${BASE}/v1/requests/${requestId}/status`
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
  // Soul image generation is async: POST queues a job, poll requests/{id}/status until done.
  // Response shape: { id, type, created_at, jobs: [{ id, job_set_type, ... }] }
  const tier = p.model.includes('hd') ? 'hd' : 'standard'
  const width_and_height = IMAGE_RES[p.aspectRatio]?.[tier] ?? '1536x1536'

  let res: Response
  try {
    console.log('[higgsfield] POST', `${BASE}${IMAGE_ENDPOINT}`, { aspect_ratio: p.aspectRatio, width_and_height })
    res = await fetch(`${BASE}${IMAGE_ENDPOINT}`, {
      method: 'POST',
      headers: authHeaders(c),
      body: JSON.stringify({ params: { prompt: p.prompt, aspect_ratio: p.aspectRatio, width_and_height } }),
    })
  } catch (netErr: any) {
    console.error('[higgsfield] fetch failed', netErr?.cause ?? netErr?.code ?? netErr?.message ?? netErr)
    throw { code: 'network', message: `Could not reach Higgsfield: ${netErr?.cause?.code ?? netErr?.code ?? netErr?.message ?? 'unknown'}` }
  }

  if (!res.ok) throwNormalised(res.status, await res.json().catch(() => ({})))

  const data = await res.json().catch(() => ({})) as Record<string, unknown>

  // Prefer the individual job ID from jobs[0].id; fall back to the top-level job-set id.
  const jobs = data?.['jobs'] as Array<Record<string, unknown>> | undefined
  const jobId = (jobs?.[0]?.['id'] ?? data?.['id']) as string | null
  if (!jobId) throw { code: 'provider_error', message: `Higgsfield returned no job ID. Body: ${JSON.stringify(data).slice(0, 200)}` }

  console.log('[higgsfield] queued job', jobId, '— polling for result…')

  // Poll until completed. pollUntilDone uses ${BASE}/requests/${jobId}/status.
  const completed = await pollUntilDone(c, jobId)

  // Extract image URL from the completed status response.
  const images = completed?.['images'] as Array<{ url?: string }> | undefined
  const url = (
    images?.[0]?.url ??
    (completed?.['output'] as any)?.['url'] ??
    completed?.['url'] as string | undefined ??
    (completed?.['outputs'] as any)?.[0]?.['url']
  ) ?? null

  if (!url) throw { code: 'provider_error', message: `Higgsfield completed but returned no image URL. Body: ${JSON.stringify(completed).slice(0, 200)}` }
  return { resultUrl: url }
}

export async function startVideoJob(c: HiggsfieldCreds, p: { prompt: string; sourceImageUrl: string; model: string }): Promise<VideoJobResult> {
  const requestId = await submitJob(c, p.model, { image_url: p.sourceImageUrl, prompt: p.prompt, duration: 5 })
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
