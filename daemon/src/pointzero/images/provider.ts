// daemon/src/pointzero/images/provider.ts — what every image generator does.
//
// Copilot's generate_image tool and the Settings card talk to one interface;
// the provider behind it (Cloudflare Workers AI, a ComfyUI server on this
// computer, Pollinations) is chosen in Settings. Switching provider changes
// nothing above this file.
//
// Errors are ImageGenError with a kind the route turns into a status and a
// sentence the person can act on: quota (429), auth (502), bad-request (400),
// policy (422), transient and unreachable (502, retried first).

export interface GenerateInput {
  prompt: string
  negativePrompt?: string
  width?: number
  height?: number
  steps?: number
  seed?: number
}

export interface GeneratedImage {
  bytes: Buffer
  mimeType: string
  model: string
  seed?: number
}

export interface ImageGenerationProvider {
  /** 'cloudflare' | 'comfyui' | 'pollinations' */
  readonly id: string
  /** False when prompts leave this computer. */
  readonly local: boolean
  generate(input: GenerateInput, signal?: AbortSignal): Promise<GeneratedImage>
  testConnection(signal?: AbortSignal): Promise<{ ok: boolean; message: string }>
}

export type ImageErrorKind = 'quota' | 'auth' | 'bad-request' | 'policy' | 'transient' | 'unreachable' | 'not-configured' | 'cancelled'

export class ImageGenError extends Error {
  constructor(public readonly kind: ImageErrorKind, message: string, public readonly retryAfterS?: number) {
    super(message)
    this.name = 'ImageGenError'
  }
}

export const STATUS_FOR: Record<ImageErrorKind, number> = {
  quota: 429, auth: 502, 'bad-request': 400, policy: 422, transient: 502, unreachable: 502, 'not-configured': 409, cancelled: 499,
}

/** The kind of error an HTTP status from a provider means. */
export function kindForStatus(status: number): ImageErrorKind {
  if (status === 429) return 'quota'
  if (status === 401 || status === 403) return 'auth'
  if (status === 400 || status === 404 || status === 413 || status === 422) return 'bad-request'
  return 'transient'
}

/** Image type from the first bytes; null when it is not an image we know. */
export function sniffImage(bytes: Buffer): string | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  return null
}

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) { reject(new ImageGenError('cancelled', 'Cancelled.')); return }
  const t = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve() }, ms)
  const onAbort = () => { clearTimeout(t); reject(new ImageGenError('cancelled', 'Cancelled.')) }
  signal?.addEventListener('abort', onAbort, { once: true })
})

export interface RetryOptions { attempts?: number; baseDelayMs?: number; signal?: AbortSignal }

/**
 * Run `fn`, retrying transient and unreachable errors with exponential
 * backoff (base, 2×base, …). Quota, auth, policy and bad requests are not
 * retried: trying again would not help and would spend the free allowance.
 */
export async function withRetry<T>(fn: () => Promise<T>, o: RetryOptions = {}): Promise<T> {
  const attempts = o.attempts ?? 3
  const base = o.baseDelayMs ?? 800
  let last: unknown
  for (let i = 0; i < attempts; i++) {
    if (o.signal?.aborted) throw new ImageGenError('cancelled', 'Cancelled.')
    try { return await fn() } catch (e) {
      last = e
      const kind = e instanceof ImageGenError ? e.kind : 'transient'
      if (kind !== 'transient' && kind !== 'unreachable') throw e
      if (i < attempts - 1) await sleep(base * 2 ** i, o.signal)
    }
  }
  throw last
}

/**
 * fetch with a timeout that also follows the caller's signal. A network
 * failure becomes 'unreachable', the timeout 'transient', the caller's
 * cancel 'cancelled'.
 */
export async function fetchWithTimeout(doFetch: typeof fetch, url: string, init: RequestInit, timeoutMs: number, signal?: AbortSignal, name = 'The image service'): Promise<Response> {
  const ctrl = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; ctrl.abort() }, timeoutMs)
  const onAbort = () => ctrl.abort()
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    return await doFetch(url, { ...init, signal: ctrl.signal })
  } catch (e: any) {
    if (signal?.aborted) throw new ImageGenError('cancelled', 'Cancelled.')
    if (timedOut) throw new ImageGenError('transient', `${name} did not answer within ${Math.round(timeoutMs / 1000)} seconds.`)
    throw new ImageGenError('unreachable', `${name} could not be reached (${e?.cause?.code ?? e?.message ?? 'network error'}).`)
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

/** The provider's own error text, short, for the message. */
export async function errorDetail(res: Response): Promise<string> {
  try {
    const text = await res.text()
    try {
      const j = JSON.parse(text)
      const msg = j?.errors?.[0]?.message ?? j?.error?.message ?? j?.error ?? j?.message
      if (msg) return String(msg).slice(0, 200)
    } catch { /* not JSON */ }
    return text.replace(/\s+/g, ' ').trim().slice(0, 200)
  } catch { return '' }
}

/** A seed when none is given, so an image can be made again. */
export const randomSeed = (): number => Math.floor(Math.random() * 2_147_483_647)
