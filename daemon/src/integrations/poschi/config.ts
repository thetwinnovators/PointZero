// daemon/src/integrations/poschi/config.ts
//
// Where the Poschi connection is described, and what it is allowed to be.
//
// ── Why the endpoints live in config ────────────────────────────────────────
//
// Nothing here guesses a URL. An agent asks for a resource by name —
// "providers", "bookings" — and only names declared in this file resolve to a
// path. An undeclared name is an error that says what is declared, never a
// constructed URL that might hit something real.
//
// That is the whole SSRF story for this tool: agents do not supply URLs, so
// there is no URL for them to point somewhere else. It also means a wrong guess
// about Poschi's API shape fails loudly at configuration time rather than
// quietly returning a 404 that reads like "no providers".

import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

export const POSCHI_CONFIG_PATH = join(homedir(), '.flowagent', 'poschi.json')

export interface PoschiResource {
  /** Path appended to baseUrl. Must be absolute-from-root and carry no host. */
  path: string
  /** What this resource holds, shown to the user in the tool drawer. */
  description?: string
  /** Query parameters an agent may set, by name. Anything else is dropped —
   *  an agent cannot invent a filter that changes what the endpoint returns. */
  allowedParams?: string[]
}

export interface PoschiConfig {
  baseUrl: string
  /** Key under `http_named` in connections.json. The secret itself never
   *  appears here, and never reaches an agent. */
  credentialName: string
  resources: Record<string, PoschiResource>
  /**
   * Permit a loopback or private-network baseUrl.
   *
   * Off by default. The general HTTP adapter blocks private addresses because
   * agents can choose its URLs; here the base URL comes only from this file, so
   * a self-hosted Poschi on localhost is a legitimate setup rather than an
   * agent redirecting a request. It still has to be asked for explicitly.
   */
  allowLocalBaseUrl?: boolean
  /** Field names to strip in addition to the built-in list. */
  redactFields?: string[]
  /**
   * Hosts this connector may reach, beyond the baseUrl's own.
   *
   * Almost always empty, and that is the point: the allowlist is derived from
   * baseUrl by default, so a resource path cannot send a request anywhere else
   * even if the config is edited carelessly. Listed here only when a backend
   * genuinely splits analytics onto a second host.
   */
  allowedHosts?: string[]
}

/** Every host a configured connector may contact — the baseUrl's, plus any the
 *  operator named. Computed rather than stored, so the two cannot disagree. */
export function allowedHostsFor(config: PoschiConfig): string[] {
  const hosts = new Set<string>()
  try { hosts.add(new URL(config.baseUrl).host.toLowerCase()) } catch { /* validated already */ }
  for (const h of config.allowedHosts ?? []) hosts.add(String(h).toLowerCase())
  return [...hosts]
}

export class PoschiConfigError extends Error {}

const PLACEHOLDER = /(^|\W)(your|example|changeme|todo|xxx)(\W|$)/i

function assertPath(name: string, path: string): void {
  if (!path.startsWith('/')) {
    throw new PoschiConfigError(`resource "${name}" path must start with "/" — got "${path}"`)
  }
  // A path carrying its own scheme or host would reach past baseUrl, which is
  // the one thing the resource map exists to prevent.
  if (/^\/\//.test(path) || /https?:/i.test(path)) {
    throw new PoschiConfigError(`resource "${name}" path must be a path, not a URL — got "${path}"`)
  }
}

/** Parse and validate, or explain exactly what is wrong. A half-valid Poschi
 *  connection must not start: a tool that is half-configured reports errors
 *  that look like Poschi having no data. */
export function parsePoschiConfig(raw: unknown): PoschiConfig {
  const c = raw as Partial<PoschiConfig>
  if (!c || typeof c !== 'object') throw new PoschiConfigError('poschi.json is not an object')

  const baseUrl = String(c.baseUrl ?? '').trim().replace(/\/+$/, '')
  if (!baseUrl) throw new PoschiConfigError('baseUrl is required')

  let url: URL
  try { url = new URL(baseUrl) } catch { throw new PoschiConfigError(`baseUrl is not a URL: "${baseUrl}"`) }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new PoschiConfigError(`baseUrl must be http or https — got "${url.protocol}"`)
  }
  if (PLACEHOLDER.test(baseUrl)) {
    throw new PoschiConfigError(`baseUrl still looks like a placeholder: "${baseUrl}"`)
  }

  const isLocal = isPrivateHost(url.hostname)
  if (isLocal && !c.allowLocalBaseUrl) {
    throw new PoschiConfigError(
      `baseUrl "${url.hostname}" is a private or loopback address. Set "allowLocalBaseUrl": true `
      + 'if that is deliberate — it is, for a Poschi backend you run yourself.',
    )
  }
  // http is fine to a machine you own; over the public internet it puts the
  // credential on the wire in clear text.
  if (url.protocol === 'http:' && !isLocal) {
    throw new PoschiConfigError(`baseUrl uses http over a public host — the credential would be sent in clear text`)
  }

  const credentialName = String(c.credentialName ?? '').trim()
  if (!credentialName) {
    throw new PoschiConfigError('credentialName is required — it names an entry under http_named in connections.json')
  }

  const resources = c.resources ?? {}
  const names = Object.keys(resources)
  if (names.length === 0) {
    throw new PoschiConfigError('no resources declared — an agent can only read resources named here')
  }
  for (const name of names) {
    const r = resources[name]
    if (!r || typeof r.path !== 'string') {
      throw new PoschiConfigError(`resource "${name}" needs a path`)
    }
    assertPath(name, r.path)
  }

  return {
    baseUrl,
    credentialName,
    resources,
    allowLocalBaseUrl: Boolean(c.allowLocalBaseUrl),
    redactFields: Array.isArray(c.redactFields) ? c.redactFields.map(String) : [],
    allowedHosts: Array.isArray(c.allowedHosts) ? c.allowedHosts.map((h) => String(h).toLowerCase()) : [],
  }
}

export function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase()
  if (h === 'localhost' || h === '::1' || h.endsWith('.localhost')) return true
  const v4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!v4) return false
  const a = Number(v4[1]), b = Number(v4[2])
  return a === 10
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || a === 127
    || a === 0
    || (a === 169 && b === 254)
}

/** The configuration on disk, or null when Poschi has not been set up. Null is
 *  a normal state — the tool then reports `not_configured` rather than error. */
export function loadPoschiConfig(path: string = POSCHI_CONFIG_PATH): PoschiConfig | null {
  if (!existsSync(path)) return null
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'))
  } catch (e: any) {
    throw new PoschiConfigError(`${path} is not valid JSON: ${String(e?.message ?? e)}`)
  }
  return parsePoschiConfig(raw)
}
