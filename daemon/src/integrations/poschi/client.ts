// daemon/src/integrations/poschi/client.ts
//
// Read-only access to a Poschi backend.
//
// ── Read-only by construction ───────────────────────────────────────────────
//
// There is no method parameter and no POST, PUT, PATCH or DELETE anywhere in
// this file. An agent cannot write to Poschi because the verb does not exist
// here to be reached — not because a policy check says no. A check can be
// mis-wired, skipped on a new path, or bypassed by a caller that constructs its
// own request; an absent capability cannot.
//
// The same reasoning shapes the resource map. Agents name a resource
// ("providers"), never a URL, so there is no URL for them to point somewhere
// else, and no reachable endpoint the operator has not written down.
//
// ── What the agent never sees ───────────────────────────────────────────────
//
// The credential is read from connections.json at call time, attached to the
// outbound request, and never returned, logged or included in an error. Errors
// carry the status and the resource name, which is what a person debugging one
// actually needs.

import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { loadPoschiConfig, POSCHI_CONFIG_PATH, type PoschiConfig } from './config.js'
import { redact, type RedactionReport } from './redact.js'

const DEFAULT_TIMEOUT_MS = 20_000
/** Poschi is the user's own backend, so a large page is plausible. This is a
 *  guard against a runaway response, not a filter on legitimate data. */
const MAX_BODY_BYTES = 4 * 1024 * 1024

export class PoschiError extends Error {
  constructor(message: string, readonly status?: number) { super(message) }
}

export interface PoschiReadResult<T = unknown> {
  resource: string
  data: T
  /** What was withheld on the way through. Reported so an agent's "no email
   *  addresses in this data" can never be mistaken for a finding. */
  redaction: RedactionReport
  /** The path that was read, for the audit trail. Never includes the
   *  credential. */
  path: string
}

export interface PoschiClient {
  /** Resource names the operator declared. */
  resources(): Array<{ name: string; description?: string }>
  read<T = unknown>(resource: string, params?: Record<string, string | number>): Promise<PoschiReadResult<T>>
  /** A real call, not a ping — see the health check in bootstrap. */
  health(): Promise<{ ok: boolean; detail: string }>
}

interface NamedCredential { header: string; value: string }

function loadCredential(name: string, path: string): NamedCredential {
  // Deliberately vague on failure. The detail a person needs is which named
  // credential is missing; anything more risks echoing part of the file.
  const missing = new PoschiError(`named credential "${name}" not found in connections.json`)
  if (!existsSync(path)) throw missing
  let parsed: any
  try { parsed = JSON.parse(readFileSync(path, 'utf8')) } catch { throw missing }
  const cred = parsed?.http_named?.[name]
  if (!cred || typeof cred.header !== 'string' || typeof cred.value !== 'string') throw missing
  return cred
}

export interface PoschiClientOptions {
  config?: PoschiConfig | null
  /** Injected for tests. Defaults to the real connections.json. */
  connectionsPath?: string
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

/**
 * Build a client, or return null when Poschi is not configured.
 *
 * Null is a normal state and is reported as `not_configured`. It is not an
 * error, and it must not look like one: a Poschi backend nobody has set up yet
 * and a Poschi backend that is down are different facts.
 */
export function createPoschiClient(opts: PoschiClientOptions = {}): PoschiClient | null {
  const config = opts.config !== undefined ? opts.config : loadPoschiConfig()
  if (!config) return null

  const connectionsPath = opts.connectionsPath ?? join(homedir(), '.flowagent', 'connections.json')
  const doFetch = opts.fetchImpl ?? fetch
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS

  async function read<T>(resource: string, params: Record<string, string | number> = {}): Promise<PoschiReadResult<T>> {
    const declared = config!.resources[resource]
    if (!declared) {
      throw new PoschiError(
        `no Poschi resource named "${resource}". Declared: ${Object.keys(config!.resources).join(', ') || 'none'}`,
      )
    }

    // Only parameters the operator allowed for this resource. An agent cannot
    // introduce a filter that changes what the endpoint returns, so a result
    // set always means what the declaration says it means.
    const allowed = new Set(declared.allowedParams ?? [])
    const query = new URLSearchParams()
    const dropped: string[] = []
    for (const [k, v] of Object.entries(params)) {
      if (allowed.has(k)) query.set(k, String(v))
      else dropped.push(k)
    }

    const path = declared.path + (query.toString() ? `?${query}` : '')
    const url = `${config!.baseUrl}${path}`
    const cred = loadCredential(config!.credentialName, connectionsPath)

    let res: Response
    try {
      res = await doFetch(url, {
        method: 'GET',
        headers: { [cred.header]: cred.value, accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (e: any) {
      const why = e?.name === 'TimeoutError' ? `did not answer within ${timeoutMs}ms` : String(e?.message ?? e)
      throw new PoschiError(`Poschi "${resource}" (${path}) could not be reached: ${why}`)
    }

    if (!res.ok) {
      // 401/403 is the common real failure and deserves to say so plainly,
      // rather than arriving as "no providers found".
      const hint = res.status === 401 || res.status === 403
        ? ' — the credential was rejected'
        : res.status === 404
          ? ' — the declared path does not exist on this backend'
          : ''
      throw new PoschiError(`Poschi "${resource}" returned HTTP ${res.status}${hint}`, res.status)
    }

    const text = await res.text()
    if (text.length > MAX_BODY_BYTES) {
      throw new PoschiError(`Poschi "${resource}" returned ${text.length} bytes, over the ${MAX_BODY_BYTES} limit`)
    }

    let body: unknown
    try { body = JSON.parse(text) } catch {
      throw new PoschiError(`Poschi "${resource}" did not return JSON — got: ${text.slice(0, 60)}`)
    }

    const { data, redaction } = redact<T>(body as T, config!.redactFields)
    if (dropped.length) {
      // Not an error — but silently ignoring a filter an agent asked for would
      // let it believe it had narrowed a result set that it had not.
      redaction.removed[`(unallowed param) ${dropped.join(', ')}`] = dropped.length
    }
    return { resource, data, redaction, path }
  }

  return {
    resources: () => Object.entries(config.resources).map(([name, r]) => ({ name, description: r.description })),
    read,
    async health() {
      const first = Object.keys(config.resources)[0]
      if (!first) return { ok: false, detail: 'no resources declared' }
      try {
        const r = await read(first)
        const count = Array.isArray(r.data)
          ? r.data.length
          : Array.isArray((r.data as any)?.data) ? (r.data as any).data.length : null
        return {
          ok: true,
          detail: count === null
            ? `"${first}" answered`
            : `"${first}" answered with ${count} record(s)`,
        }
      } catch (e: any) {
        return { ok: false, detail: String(e?.message ?? e) }
      }
    },
  }
}

export { POSCHI_CONFIG_PATH }
