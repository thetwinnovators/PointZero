// daemon/src/core/connectionStatus.ts
//
// Whether a connection actually works, asked rather than remembered.
//
// ── The bug this exists to end ───────────────────────────────────────────────
//
// Integration status lived in the browser: a string in localStorage, seeded to
// "disconnected" for Gmail, Drive, Docker and Telegram. Nothing about it was
// tied to whether the credential worked. So a new port, cleared site data or a
// quota eviction reset every card to disconnected while the credentials sat
// untouched in the daemon, and the only available response — click Connect —
// rewrote the same string that had just been thrown away.
//
// The credential lives here. The question "is this connected" is therefore a
// question for this process, and the honest answer is the one you get by using
// the connection.
//
// ── "I could not check" is not "not connected" ───────────────────────────────
//
// This is the distinction the whole file turns on, and the one whose absence
// hid a real fault for weeks. The daemon could not complete a TLS handshake
// with Google — an antivirus was intercepting it and the process did not trust
// the interception certificate — and every surface reported Gmail and Drive as
// disconnected. They were not. The grant was valid the entire time, and every
// reconnect was answering a question nobody had asked.
//
// `unknown` is therefore a first-class state. A check that could not run says
// so, and a reader is told to look at the daemon rather than at their account.
//
// ── And "I have no opinion" is a third thing ─────────────────────────────────
//
// The daemon holds some credentials and not others. For the ones it cannot see
// it returns `unknown` with `authoritative: false`, and the caller keeps
// whatever it had. A daemon that answered "disconnected" for everything it
// merely does not know about would be the same defect wearing a new hat.

import { checkGoogleConnection, type StoredGoogleTokens } from '../adapters/googleConnectionHealth.js'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export type ConnectionState =
  /** Verified by using it, just now. */
  | 'connected'
  /** Verified, and it does not work. Reconnecting is the right response. */
  | 'disconnected'
  /** Nobody has set this up. Reconnecting is not a repair, it is a first step. */
  | 'unconfigured'
  /** The check could not be run, or this process has no view of it. Never
   *  render this the same as `disconnected`: the difference between "your
   *  account is broken" and "this machine could not ask" is the whole
   *  diagnosis. */
  | 'unknown'

export interface ConnectionStatus {
  /** The integration `type` the UI uses, so no mapping table is needed there. */
  type: string
  state: ConnectionState
  /** What to show a person. Never empty, including for `connected`. */
  detail: string
  /** False when this process has no view of the credential, and the caller
   *  should keep whatever it already believed. */
  authoritative: boolean
  checkedAt: string
}

export interface ConnectionStatusResult {
  statuses: ConnectionStatus[]
  checkedAt: string
}

/** The Google check is a network round trip and both Gmail and Drive ask it.
 *  Cached briefly so opening the Connections page does not fire two token
 *  refreshes, and short enough that a reconnect shows up while the person is
 *  still looking at the screen. */
const GOOGLE_TTL_MS = 30_000
let googleCache: { at: number; value: Awaited<ReturnType<typeof checkGoogleConnection>> } | null = null

export function resetConnectionStatusCache(): void {
  googleCache = null
}

function readGoogleTokens(configDir: string): StoredGoogleTokens | null {
  const p = join(configDir, 'connections.json')
  if (!existsSync(p)) return null
  try {
    return JSON.parse(readFileSync(p, 'utf8'))?.google_oauth ?? null
  } catch {
    return null
  }
}

/**
 * Google health, mapped onto the four states.
 *
 * The mapping is the point. `unreachable` becomes `unknown` and not
 * `disconnected`, because the grant may be perfectly good and the fault
 * between this process and Google — which is exactly what it was.
 */
async function googleStatus(configDir: string, now: Date): Promise<Omit<ConnectionStatus, 'type'>> {
  const checkedAt = now.toISOString()
  const fresh = googleCache && now.getTime() - googleCache.at < GOOGLE_TTL_MS
  const health = fresh
    ? googleCache!.value
    : await checkGoogleConnection(readGoogleTokens(configDir), now)
      .catch(() => null)

  if (!health) {
    return {
      state: 'unknown',
      detail: 'The check itself failed. This says nothing about the account — look at the daemon log.',
      authoritative: true,
      checkedAt,
    }
  }
  if (!fresh) googleCache = { at: now.getTime(), value: health }

  switch (health.code) {
    case 'connected':
      return { state: 'connected', detail: health.detail, authoritative: true, checkedAt }
    case 'not_configured':
    case 'never_authorised':
      return { state: 'unconfigured', detail: health.detail, authoritative: true, checkedAt }
    case 'unreachable':
      return {
        state: 'unknown',
        authoritative: true,
        checkedAt,
        // Said in full, because the obvious reading of this is the wrong one.
        detail: `${health.detail} Reconnecting will not help: the grant may be fine and the fault is `
          + 'between this machine and Google. Check for a proxy or antivirus intercepting TLS.',
      }
    default:
      // `grant_expired`, a missing scope, anything else Google refused outright.
      // These are the cases where reconnecting IS the repair.
      return { state: 'disconnected', detail: health.detail, authoritative: true, checkedAt }
  }
}

export interface ManagedServerLike {
  status: 'connected' | 'disconnected' | 'error'
}

export interface ConnectionStatusDeps {
  configDir: string
  /** The Docker MCP servers this daemon manages, or null when that subsystem
   *  is not wired — which is `unknown`, not zero servers. */
  dockerServers?: () => ManagedServerLike[] | null
  now?: Date
}

function dockerStatus(
  servers: ManagedServerLike[] | null,
  checkedAt: string,
): Omit<ConnectionStatus, 'type'> {
  if (servers === null) {
    return {
      state: 'unknown',
      detail: 'The Docker MCP subsystem is not wired into this daemon, so nothing here can say.',
      authoritative: false,
      checkedAt,
    }
  }
  if (servers.length === 0) {
    return {
      state: 'unconfigured',
      detail: 'No Docker MCP servers are registered. Import them from Docker Desktop to begin.',
      authoritative: true,
      checkedAt,
    }
  }
  const live = servers.filter((s) => s.status === 'connected').length
  if (live > 0) {
    return {
      state: 'connected',
      detail: `${live} of ${servers.length} servers are connected.`,
      authoritative: true,
      checkedAt,
    }
  }
  const errored = servers.filter((s) => s.status === 'error').length
  return {
    state: 'disconnected',
    detail: errored > 0
      ? `None of the ${servers.length} registered servers are connected; ${errored} reported an error. `
        + 'Docker Desktop may not be running.'
      : `None of the ${servers.length} registered servers are connected. Docker Desktop may not be `
        + 'running.',
    authoritative: true,
    checkedAt,
  }
}

/**
 * Every connection this process can speak to, checked.
 *
 * Gmail and Drive share one grant and therefore one check — reporting them
 * separately from a single result is honest, running the token refresh twice
 * to say the same thing twice is not.
 */
export async function connectionStatuses(deps: ConnectionStatusDeps): Promise<ConnectionStatusResult> {
  const now = deps.now ?? new Date()
  const checkedAt = now.toISOString()

  const google = await googleStatus(deps.configDir, now)
  const docker = dockerStatus(deps.dockerServers?.() ?? null, checkedAt)

  return {
    checkedAt,
    statuses: [
      { type: 'gmail', ...google },
      { type: 'google-drive', ...google },
      { type: 'docker-mcp', ...docker },
      {
        // This process answered, which is the whole of what this one means.
        type: 'local',
        state: 'connected',
        detail: 'The operator daemon is running and answering.',
        authoritative: true,
        checkedAt,
      },
      {
        type: 'flowagent',
        state: 'connected',
        detail: 'FlowAgent’s own tools. There is no credential to lose.',
        authoritative: true,
        checkedAt,
      },
      {
        // No daemon-side credential exists for this one yet. Saying
        // "disconnected" would be inventing a fact; the caller keeps what it
        // had, and this row exists so the absence is visible rather than
        // looking like an omission.
        type: 'telegram',
        state: 'unknown',
        detail: 'This daemon holds no Telegram credential, so it cannot check. Whatever the app '
          + 'already recorded stands.',
        authoritative: false,
        checkedAt,
      },
    ],
  }
}
