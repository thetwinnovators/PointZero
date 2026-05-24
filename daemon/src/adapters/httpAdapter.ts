// Generic authenticated HTTP client adapter.
// Supports http.get / http.post / http.put / http.delete.
// Named credential injection: looks up credentials from ~/.flowagent/connections.json
// under the 'http_named' key so the agent never sees secrets.

// Domain security: block private/loopback IPs and localhost to prevent SSRF.
// Allow everything else (external URLs).

import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const MAX_BODY_BYTES = 2 * 1024 * 1024 // 2MB
const DEFAULT_TIMEOUT_MS = 30_000
const MAX_TIMEOUT_MS = 120_000

// ---------------------------------------------------------------------------
// SSRF guard
// ---------------------------------------------------------------------------

const BLOCKED_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '0.0.0.0'])

/** Returns true if the hostname falls in a private/loopback IP range. */
function isPrivateHostname(hostname: string): boolean {
  if (BLOCKED_HOSTNAMES.has(hostname.toLowerCase())) return true

  // IPv4 private ranges: 10.x, 172.16-31.x, 192.168.x
  const v4 = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (v4) {
    const a = Number(v4[1])
    const b = Number(v4[2])
    if (a === 10) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 127) return true
    if (a === 0) return true
    if (a === 169 && b === 254) return true // link-local
  }

  return false
}

function assertSafeUrl(rawUrl: string): URL {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error(`http_blocked: invalid URL: ${rawUrl}`)
  }

  const scheme = parsed.protocol.replace(/:$/, '')
  if (scheme !== 'http' && scheme !== 'https') {
    throw new Error(`http_blocked: cannot request private or loopback addresses`)
  }

  if (isPrivateHostname(parsed.hostname)) {
    throw new Error(`http_blocked: cannot request private or loopback addresses`)
  }

  return parsed
}

// ---------------------------------------------------------------------------
// Credential injection
// ---------------------------------------------------------------------------

interface NamedCredential {
  header: string
  value: string
}

interface ConnectionsFile {
  http_named?: Record<string, NamedCredential>
  [key: string]: unknown
}

function loadNamedCredential(name: string): NamedCredential {
  const credPath = join(homedir(), '.flowagent', 'connections.json')
  if (!existsSync(credPath)) {
    throw new Error(`adapter_failure: named credential '${name}' not found`)
  }
  let parsed: ConnectionsFile
  try {
    parsed = JSON.parse(readFileSync(credPath, 'utf8')) as ConnectionsFile
  } catch {
    throw new Error(`adapter_failure: named credential '${name}' not found`)
  }
  const cred = parsed?.http_named?.[name]
  if (!cred || typeof cred.header !== 'string' || typeof cred.value !== 'string') {
    throw new Error(`adapter_failure: named credential '${name}' not found`)
  }
  return cred
}

// ---------------------------------------------------------------------------
// Core request helper
// ---------------------------------------------------------------------------

interface HttpResponse {
  status: number
  headers: Record<string, string>
  body: string
}

async function doRequest(
  method: string,
  params: {
    url: string
    headers?: Record<string, string>
    body?: unknown
    credentialName?: string
    timeoutMs?: number
  },
): Promise<HttpResponse> {
  assertSafeUrl(params.url)

  const timeoutMs = Math.min(params.timeoutMs ?? DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS)

  // Build headers
  const headers: Record<string, string> = { ...(params.headers ?? {}) }

  // Inject named credential if requested
  if (params.credentialName) {
    const cred = loadNamedCredential(params.credentialName)
    headers[cred.header] = cred.value
  }

  // Serialize body for POST/PUT
  let bodyPayload: string | undefined
  if (params.body !== undefined) {
    if (typeof params.body === 'object' && params.body !== null) {
      bodyPayload = JSON.stringify(params.body)
      if (!Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
        headers['Content-Type'] = 'application/json'
      }
    } else {
      bodyPayload = String(params.body)
    }
  }

  // Timeout via AbortController
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  let response: Response
  try {
    response = await fetch(params.url, {
      method,
      headers,
      body: bodyPayload,
      signal: controller.signal,
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    if (msg.includes('aborted') || (err instanceof Error && err.name === 'AbortError')) {
      throw new Error(`adapter_failure: request timed out after ${timeoutMs}ms`)
    }
    throw new Error(`adapter_failure: fetch failed — ${msg}`)
  } finally {
    clearTimeout(timer)
  }

  // Collect response headers
  const respHeaders: Record<string, string> = {}
  response.headers.forEach((val, key) => {
    respHeaders[key] = val
  })

  // Read body with size cap
  const arrayBuffer = await response.arrayBuffer()
  if (arrayBuffer.byteLength > MAX_BODY_BYTES) {
    throw new Error(`adapter_failure: response body exceeds 2MB`)
  }
  const body = new TextDecoder('utf-8').decode(arrayBuffer)

  return { status: response.status, headers: respHeaders, body }
}

// ---------------------------------------------------------------------------
// Public factory
// ---------------------------------------------------------------------------

export function createHttpAdapter() {
  return {
    async get(p: {
      url: string
      headers?: Record<string, string>
      credentialName?: string
      timeoutMs?: number
    }): Promise<HttpResponse> {
      return doRequest('GET', p)
    },

    async post(p: {
      url: string
      headers?: Record<string, string>
      body?: unknown
      credentialName?: string
      timeoutMs?: number
    }): Promise<HttpResponse> {
      return doRequest('POST', p)
    },

    async put(p: {
      url: string
      headers?: Record<string, string>
      body?: unknown
      credentialName?: string
      timeoutMs?: number
    }): Promise<HttpResponse> {
      return doRequest('PUT', p)
    },

    async delete(p: {
      url: string
      headers?: Record<string, string>
      credentialName?: string
      timeoutMs?: number
    }): Promise<HttpResponse> {
      return doRequest('DELETE', p)
    },
  }
}
