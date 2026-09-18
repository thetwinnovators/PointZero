import type { IntegrationStatus } from '../types.js'

/**
 * The daemon's live view of which connections work.
 *
 * ── Why the browser is not the source of truth ───────────────────────────────
 *
 * It used to be. Integration status was a string in localStorage, seeded to
 * "disconnected", and nothing about it was tied to whether the credential
 * worked. A different port, cleared site data, or a quota eviction reset every
 * card while the credentials sat untouched in the daemon — and the only
 * response the screen offered was Connect, which rewrote the string that had
 * just been discarded. That is the loop this ends.
 */
export interface DaemonConnectionStatus {
  type: string
  state: IntegrationStatus
  detail: string
  /** False when the daemon has no view of this credential. The caller keeps
   *  whatever it already believed rather than being told a fact the daemon
   *  does not have. */
  authoritative: boolean
  checkedAt: string
  /** How many repositories the credential can reach. GitHub only — a working
   *  token that reaches nothing is not a working connection, and the count is
   *  the only thing that separates the two. Undefined where the idea does not
   *  apply; null where it applies and could not be established. */
  reachable?: number | null
}

async function daemonInfo(): Promise<{ port: number; token: string } | null> {
  try {
    const r = await fetch('/api/daemon/info')
    if (!r.ok) return null
    return await r.json()
  } catch {
    return null
  }
}

/**
 * Null when the daemon could not be reached.
 *
 * Null, specifically, and not an empty list. An empty list would merge as "the
 * daemon has an opinion about nothing", which is indistinguishable from a
 * healthy daemon that manages nothing — and callers would have no way to know
 * to leave their stored values alone. A daemon that is down must not be able to
 * mark every connection as broken.
 *
 * `fresh` drops the daemon's cached checks first. Used straight after a
 * credential is saved, where a verdict computed from the old one would be read
 * as a verdict on the new one.
 */
export async function fetchConnectionStatuses(
  opts: { fresh?: boolean } = {},
): Promise<DaemonConnectionStatus[] | null> {
  try {
    const info = await daemonInfo()
    if (!info) return null
    const r = await fetch(`/api/daemon-proxy/os/connections/status${opts.fresh ? '?fresh=1' : ''}`, {
      headers: { Authorization: `Bearer ${info.token}` },
    })
    if (!r.ok) return null
    const body = await r.json()
    return Array.isArray(body?.statuses) ? (body.statuses as DaemonConnectionStatus[]) : null
  } catch {
    return null
  }
}
