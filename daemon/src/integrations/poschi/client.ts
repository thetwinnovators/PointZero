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
import { loadPoschiConfig, allowedHostsFor, POSCHI_CONFIG_PATH, type PoschiConfig } from './config.js'
import { redact, type RedactionReport } from './redact.js'

const DEFAULT_TIMEOUT_MS = 20_000
/** Poschi is the user's own backend, so a large page is plausible. This is a
 *  guard against a runaway response, not a filter on legitimate data. */
const MAX_BODY_BYTES = 4 * 1024 * 1024

/**
 * What went wrong, in a form something other than a human can act on.
 *
 * A message is for the person reading Agent Watch. The code is for the agent
 * deciding whether to report a blocked run, and for the audit trail: "the
 * credential was rejected" and "the declared path does not exist" both surface
 * as an empty result set otherwise, and an agent cannot tell an unconfigured
 * backend from an empty one without being told which it is.
 */
export type PoschiErrorCode =
  | 'unknown_resource'
  | 'host_not_allowed'
  | 'credential_missing'
  | 'credential_rejected'
  | 'not_found'
  | 'unreachable'
  | 'timeout'
  | 'bad_response'
  | 'too_large'
  | 'upstream_error'

export class PoschiError extends Error {
  constructor(
    message: string,
    readonly code: PoschiErrorCode,
    readonly status?: number,
  ) { super(message) }
}

/** One read, as it goes into the audit trail. Never carries the credential, and
 *  never the rows — only what was asked for and what came back. */
export interface PoschiAuditEntry {
  resource: string
  path: string
  host: string
  ok: boolean
  status?: number
  errorCode?: PoschiErrorCode
  /** How many records came back, where that is countable. */
  records?: number
  /** How many values redaction withheld. */
  redactedValues?: number
  durationMs: number
  at: string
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
  const missing = new PoschiError(`named credential "${name}" not found in connections.json`, 'credential_missing')
  if (!existsSync(path)) throw missing
  let parsed: any
  try { parsed = JSON.parse(readFileSync(path, 'utf8')) } catch { throw missing }
  const cred = parsed?.http_named?.[name]
  if (!cred || typeof cred.header !== 'string' || typeof cred.value !== 'string') throw missing
  return cred
}

/** How many records a response carries, where that is countable. Both common
 *  shapes — a bare array, and an array under `data` — and null when neither,
 *  because guessing a count is worse than admitting there isn't one. */
function countRecords(body: unknown): number | undefined {
  if (Array.isArray(body)) return body.length
  const inner = (body as any)?.data
  if (Array.isArray(inner)) return inner.length
  return undefined
}

export interface PoschiClientOptions {
  config?: PoschiConfig | null
  /** Injected for tests. Defaults to the real connections.json. */
  connectionsPath?: string
  fetchImpl?: typeof fetch
  timeoutMs?: number
  /** Called after every read, successful or not. The daemon wires this to the
   *  event log so a read of business data is never invisible. */
  onRead?: (entry: PoschiAuditEntry) => void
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

  const allowedHosts = new Set(allowedHostsFor(config))

  async function read<T>(resource: string, params: Record<string, string | number> = {}): Promise<PoschiReadResult<T>> {
    const startedAt = Date.now()
    const audit = (entry: Omit<PoschiAuditEntry, 'durationMs' | 'at'>) => {
      try {
        opts.onRead?.({ ...entry, durationMs: Date.now() - startedAt, at: new Date().toISOString() })
      } catch { /* an audit sink that throws must not fail the read it describes */ }
    }

    const declared = config!.resources[resource]
    if (!declared) {
      audit({ resource, path: '', host: '', ok: false, errorCode: 'unknown_resource' })
      throw new PoschiError(
        `no Poschi resource named "${resource}". Declared: ${Object.keys(config!.resources).join(', ') || 'none'}`,
        'unknown_resource',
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

    // The last line of defence on where a request can go. The resource map
    // already prevents an agent choosing a host, so this catches the other
    // way one could change: a carelessly edited config. Checked against the
    // assembled URL rather than against baseUrl, so a path that somehow
    // escaped validation still cannot reach a host nobody declared.
    const host = (() => { try { return new URL(url).host.toLowerCase() } catch { return '' } })()
    if (!host || !allowedHosts.has(host)) {
      audit({ resource, path, host, ok: false, errorCode: 'host_not_allowed' })
      throw new PoschiError(
        `Poschi "${resource}" resolves to ${host || 'an unparseable host'}, which is not in the allow-list `
        + `(${[...allowedHosts].join(', ')})`,
        'host_not_allowed',
      )
    }

    let cred: NamedCredential
    try {
      cred = loadCredential(config!.credentialName, connectionsPath)
    } catch (e) {
      audit({ resource, path, host, ok: false, errorCode: 'credential_missing' })
      throw e
    }

    let res: Response
    try {
      res = await doFetch(url, {
        method: 'GET',
        headers: { [cred.header]: cred.value, accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (e: any) {
      const timedOut = e?.name === 'TimeoutError'
      const code = timedOut ? 'timeout' : 'unreachable'
      audit({ resource, path, host, ok: false, errorCode: code })
      const why = timedOut ? `did not answer within ${timeoutMs}ms` : String(e?.message ?? e)
      throw new PoschiError(`Poschi "${resource}" (${path}) could not be reached: ${why}`, code)
    }

    if (!res.ok) {
      // 401/403 is the common real failure and deserves to say so plainly,
      // rather than arriving as "no providers found".
      const code: PoschiErrorCode = res.status === 401 || res.status === 403
        ? 'credential_rejected'
        : res.status === 404 ? 'not_found' : 'upstream_error'
      const hint = code === 'credential_rejected'
        ? ' — the credential was rejected'
        : code === 'not_found'
          ? ' — the declared path does not exist on this backend'
          : ''
      audit({ resource, path, host, ok: false, status: res.status, errorCode: code })
      throw new PoschiError(`Poschi "${resource}" returned HTTP ${res.status}${hint}`, code, res.status)
    }

    const text = await res.text()
    if (text.length > MAX_BODY_BYTES) {
      audit({ resource, path, host, ok: false, status: res.status, errorCode: 'too_large' })
      throw new PoschiError(
        `Poschi "${resource}" returned ${text.length} bytes, over the ${MAX_BODY_BYTES} limit`, 'too_large',
      )
    }

    let body: unknown
    try { body = JSON.parse(text) } catch {
      audit({ resource, path, host, ok: false, status: res.status, errorCode: 'bad_response' })
      throw new PoschiError(
        `Poschi "${resource}" did not return JSON — got: ${text.slice(0, 60)}`, 'bad_response',
      )
    }

    const { data, redaction } = redact<T>(body as T, config!.redactFields)
    if (dropped.length) {
      // Not an error — but silently ignoring a filter an agent asked for would
      // let it believe it had narrowed a result set that it had not.
      redaction.removed[`(unallowed param) ${dropped.join(', ')}`] = dropped.length
    }
    audit({
      resource, path, host, ok: true, status: res.status,
      records: countRecords(data),
      redactedValues: redaction.total,
    })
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
