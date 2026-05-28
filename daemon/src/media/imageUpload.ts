// daemon/src/media/imageUpload.ts
//
// Converts a data URL (data:image/png;base64,...) into a publicly fetchable HTTPS URL
// by uploading the raw bytes to a free anonymous host.
// Used by the Img->Video flow because Higgsfield's API rejects URLs >2083 chars
// and won't accept inline base64.

interface ParsedDataUrl {
  mime:  string
  ext:   string
  bytes: Buffer
}

function parseDataUrl(dataUrl: string): ParsedDataUrl | null {
  const m = /^data:([^;,]+)(?:;base64)?,(.+)$/.exec(dataUrl)
  if (!m) return null
  const mime    = m[1] ?? 'application/octet-stream'
  const isB64   = /;base64,/.test(dataUrl.slice(0, 50))
  const payload = m[2] ?? ''
  const bytes   = isB64
    ? Buffer.from(payload, 'base64')
    : Buffer.from(decodeURIComponent(payload), 'binary')
  const extMap: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg':  'jpg',
    'image/png':  'png',
    'image/webp': 'webp',
    'image/gif':  'gif',
  }
  const ext = extMap[mime.toLowerCase()] ?? 'bin'
  return { mime, ext, bytes }
}

function isHttpUrl(s: string): boolean {
  return /^https?:\/\//i.test(s)
}

/**
 * Upload bytes to tmpfiles.org and return a direct-download HTTPS URL.
 * tmpfiles.org returns a viewer URL; rewrite to /dl/ so providers get raw bytes.
 * Retention is ~60 minutes — more than enough for a video job that fetches once.
 */
async function uploadToTmpfiles(parsed: ParsedDataUrl): Promise<string> {
  const form = new FormData()
  // Uint8Array.from(Buffer) produces a plain Uint8Array with a real ArrayBuffer,
  // satisfying the strict BlobPart type constraint.
  const blob = new Blob([Uint8Array.from(parsed.bytes)], { type: parsed.mime })
  form.append('file', blob, `upload.${parsed.ext}`)

  const res = await fetch('https://tmpfiles.org/api/v1/upload', {
    method: 'POST',
    body:   form,
  })
  if (!res.ok) {
    throw new Error(`tmpfiles.org upload failed (HTTP ${res.status})`)
  }
  const data = await res.json() as { status?: string; data?: { url?: string } }
  const viewerUrl = data?.data?.url
  if (!viewerUrl) throw new Error('tmpfiles.org returned no URL')

  // Viewer URL: https://tmpfiles.org/12345/file.jpg
  // Direct URL: https://tmpfiles.org/dl/12345/file.jpg
  const direct = viewerUrl.replace(/^https?:\/\/tmpfiles\.org\//, 'https://tmpfiles.org/dl/')
  return direct
}

/**
 * Fallback uploader using 0x0.st.
 * Requires a User-Agent header — 0x0.st rejects requests with empty UA.
 * Returns a direct HTTPS URL.
 */
async function uploadToZeroXZeroSt(parsed: ParsedDataUrl): Promise<string> {
  const fd = new FormData()
  fd.append('file', new Blob([Uint8Array.from(parsed.bytes)], { type: parsed.mime }), `up.${parsed.ext}`)
  const res = await fetch('https://0x0.st', {
    method: 'POST',
    headers: { 'User-Agent': 'FlowAgent/1.0 (https://flowagent.app)' },
    body: fd,
  })
  if (!res.ok) throw new Error(`0x0.st upload failed (HTTP ${res.status})`)
  return (await res.text()).trim()
}

/**
 * Ensure the given image reference is a real HTTPS URL a video provider can fetch.
 * - http(s) URLs pass through unchanged.
 * - data: URLs are uploaded; the resulting CDN URL is returned.
 * - Anything else throws.
 */
export async function ensurePublicImageUrl(input: string): Promise<string> {
  if (!input) throw new Error('No source image provided.')
  if (isHttpUrl(input)) return input

  if (input.startsWith('data:')) {
    const parsed = parseDataUrl(input)
    if (!parsed) throw new Error('Could not parse source image data URL.')

    // Defensive cap: 12MB. Higgsfield typically expects 10MB max.
    if (parsed.bytes.length > 12 * 1024 * 1024) {
      throw new Error('Source image is over 12MB. Please pick a smaller image.')
    }

    try {
      const url = await uploadToTmpfiles(parsed)
      console.log('[media] uploaded source image to tmpfiles', url, `(${parsed.bytes.length} bytes)`)
      return url
    } catch (e1: any) {
      console.warn('[imageUpload] tmpfiles failed, trying 0x0.st', e1?.message ?? e1)
      try {
        const url = await uploadToZeroXZeroSt(parsed)
        console.log('[media] uploaded source image to 0x0.st', url, `(${parsed.bytes.length} bytes)`)
        return url
      } catch (e2: any) {
        throw new Error(`Could not host the source image for the video provider: tmpfiles failed (${e1?.message ?? e1}), 0x0.st failed (${e2?.message ?? e2})`)
      }
    }
  }

  throw new Error('Unsupported image reference — expected http(s) or data: URL.')
}
