import { useCallback, useEffect, useState } from 'react'

/**
 * The Poschi error checklist, read from the daemon.
 *
 * ── Why none of this is in the browser ───────────────────────────────────────
 *
 * Connection status used to live in localStorage, and a cleared site cache made
 * every working integration look disconnected. The same mistake here is worse:
 * it would silently reopen work somebody had already finished, and cost the
 * time twice.
 *
 * So the daemon holds it, keyed by fingerprint rather than by digest. A bug
 * closed on Monday is not presented as new work when the next digest arrives
 * carrying the same failure.
 */

export type ChecklistState = 'open' | 'doing' | 'done' | 'wont_fix'

export interface ChecklistEntry {
  state: ChecklistState
  note: string
  ref: string
  by: string
  updatedAt: string
  startedAt: string | null
}

export interface ErrorRow {
  fingerprint: string
  name: string
  message: string
  route: string
  role: string
  rank: 'P0' | 'P1' | 'P2'
  kind: string
  because: string
  reading: string
  actionable: boolean
  blockedBy: string | null
  count: number | null
  affectedSessions: number | null
  requests: number | null
  failureRate: number | null
  firstSeen: string | null
  lastSeen: string | null
  frames: Array<{ file: string; line: number | null; symbol: string | null }>
  prompt: { kind: string; title: string; readiness: string; prompt: string } | null
  digestId: string
  firstSeenIn: string
  /** How many digests have carried this. A bug that has survived four weeks is
   *  a different conversation from one that arrived yesterday. */
  digestCount: number
  checklist: ChecklistEntry
}

export interface Counts { open: number; doing: number; done: number; wont_fix: number }

async function daemonInfo(): Promise<{ port: number; token: string } | null> {
  try {
    const r = await fetch('/api/daemon/info')
    if (!r.ok) return null
    return await r.json()
  } catch {
    return null
  }
}

async function call(path: string, init: RequestInit = {}): Promise<Response | null> {
  const info = await daemonInfo()
  if (!info) return null
  try {
    return await fetch(`/api/daemon-proxy${path}`, {
      ...init,
      headers: {
        ...(init.headers as Record<string, string> | undefined ?? {}),
        Authorization: `Bearer ${info.token}`,
        'Content-Type': 'application/json',
      },
    })
  } catch {
    return null
  }
}

export function useErrorChecklist() {
  const [rows, setRows] = useState<ErrorRow[]>([])
  const [counts, setCounts] = useState<Counts>({ open: 0, doing: 0, done: 0, wont_fix: 0 })
  const [digests, setDigests] = useState(0)
  const [loading, setLoading] = useState(true)
  /** Null until a load has been attempted. A daemon that is down is not the
   *  same as a list with nothing in it, and the page says which. */
  const [reachable, setReachable] = useState<boolean | null>(null)

  const reload = useCallback(async () => {
    const r = await call('/os/poschi/errors')
    if (!r || !r.ok) {
      setReachable(false)
      setLoading(false)
      return
    }
    const body = await r.json()
    setRows(body.rows ?? [])
    setCounts(body.counts ?? { open: 0, doing: 0, done: 0, wont_fix: 0 })
    setDigests(body.digests ?? 0)
    setReachable(true)
    setLoading(false)
  }, [])

  useEffect(() => { void reload() }, [reload])

  const setState = useCallback(async (
    fingerprint: string,
    state: ChecklistState,
    extra: { note?: string; ref?: string; by?: string } = {},
  ) => {
    // Optimistic, then reconciled. Ticking a box should feel immediate, but the
    // daemon's answer is what the list ends up showing — if the write failed,
    // the row must go back rather than looking done.
    setRows((prev) => prev.map((row) => (row.fingerprint === fingerprint
      ? { ...row, checklist: { ...row.checklist, state, ...extra } }
      : row)))
    const r = await call(`/os/poschi/errors/checklist/${encodeURIComponent(fingerprint)}`, {
      method: 'POST',
      body: JSON.stringify({ state, ...extra }),
    })
    await reload()
    return !!r?.ok
  }, [reload])

  return { rows, counts, digests, loading, reachable, reload, setState }
}
