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
  /** When we noticed the feed had stopped returning this, or null while it is
   *  still open there. Not "when POSCHI resolved it" — the feed does not say,
   *  it simply stops serving the issue. */
  closedOnFeed: string | null
  checklist: ChecklistEntry
}

export interface Counts { open: number; doing: number; done: number; wont_fix: number }

export interface FeedState {
  configured: boolean
  /** When the live feed was last read. Null when it never has been. */
  pulledAt: string | null
  pulledBy: string | null
  open: number | null
}

/** What a pull did, or why it could not. The two failures need different
 *  responses — a missing key and an unreachable service are not the same
 *  problem — so they are not collapsed into one message. */
export type PullOutcome =
  | { ok: true; groups: number; p0: number; notActionable: number; closed: number }
  | { ok: false; kind: 'unconfigured' | 'unreachable' | 'no_daemon'; detail: string }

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
  /** Uploaded digests only. A feed pull is stored as one but nobody sent it,
   *  and counting it as a digest would misstate where the rows came from. */
  const [uploads, setUploads] = useState(0)
  /** Rows the feed has stopped returning. Kept visible but out of the counts:
   *  they are not outstanding work, and they are not nothing either. */
  const [closed, setClosed] = useState(0)
  const [feed, setFeed] = useState<FeedState>({ configured: false, pulledAt: null, pulledBy: null, open: null })
  const [pulling, setPulling] = useState(false)
  const [pullError, setPullError] = useState<string | null>(null)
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
    setUploads(body.uploads ?? 0)
    setClosed(body.closed ?? 0)
    setFeed(body.feed ?? { configured: false, pulledAt: null, pulledBy: null, open: null })
    setReachable(true)
    setLoading(false)
  }, [])

  useEffect(() => { void reload() }, [reload])

  /**
   * Re-read on a minute tick and whenever the tab comes back.
   *
   * Not a background sync — the daemon already pulls on its own schedule, and
   * this only re-reads what it has. It exists because the page shows how long
   * ago the feed was last pulled, and a page that never re-reads would keep
   * counting up from a stale number while the schedule quietly pulled behind
   * it. A freshness label that drifts is worse than none: it is confidently
   * wrong about the one thing it is there to answer.
   *
   * The read is local and costs nothing over the wire to Poschi.
   */
  useEffect(() => {
    const onFocus = () => { void reload() }
    const timer = setInterval(onFocus, 60_000)
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [reload])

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

  /**
   * Read the live feed now, then re-read the list.
   *
   * The daemon does the pulling: it holds the credential and the browser never
   * calls Poschi. This only asks it to, which is why a failure here has to say
   * WHICH failure — a key that is missing and a service that cannot be reached
   * call for completely different things, and "refresh failed" sends somebody
   * to check the wrong one.
   */
  const pull = useCallback(async (): Promise<PullOutcome> => {
    setPulling(true)
    setPullError(null)
    try {
      const r = await call('/os/poschi/errors/pull', { method: 'POST', body: '{}' })
      if (!r) {
        const detail = 'The daemon is not answering, so nothing could be pulled.'
        setPullError(detail)
        return { ok: false, kind: 'no_daemon', detail }
      }
      const body = await r.json().catch(() => ({}))
      if (!r.ok) {
        const detail = String(body?.detail ?? body?.error ?? `The pull failed (${r.status}).`)
        setPullError(detail)
        return { ok: false, kind: r.status === 400 ? 'unconfigured' : 'unreachable', detail }
      }
      await reload()
      return {
        ok: true,
        groups: body.groups ?? 0,
        p0: body.p0 ?? 0,
        notActionable: body.notActionable ?? 0,
        closed: body.closed ?? 0,
      }
    } finally {
      setPulling(false)
    }
  }, [reload])

  return { rows, counts, uploads, closed, feed, loading, reachable, reload, setState, pull, pulling, pullError }
}
