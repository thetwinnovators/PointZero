// daemon/src/integrations/poschi/errors/feedClient.ts
//
// Reading Poschi's agent error feed.
//
// ── Why this one is fetched, when nothing else here is ──────────────────────
//
// Everything else in this integration arrives as a file the sender chose to
// send, because the aggregate-only rule is only enforceable if POSCHI decides
// what leaves. This endpoint is the exception, and it earns it: it exists to be
// pulled by an agent, `user_id` and `user_agent` are never selected, and
// messages and stacks are scrubbed of emails, tokens and keys before they
// leave. The grouping is already done. Fetching is the intended path, not a
// shortcut around a gate.
//
// ── Read-only unless somebody says otherwise ─────────────────────────────────
//
// The feed mints credentials per agent, and a credential without `--write` gets
// a 403 on claim, release and resolve. That is the one this reads with by
// default, and `allowWrite` has to be set deliberately. Claiming work writes to
// POSCHI's database and shows in their admin panel under this agent's name; a
// report generator should not be able to do that by accident.
//
// ── What the feed does not carry, and why it matters ─────────────────────────
//
// There is no `role`. The triage here ranks by REACH — an anonymous route above
// a signed-in one above an admin-only one — because an admin error firing a
// thousand times reaches four people who all work here. Without a role that
// ordering is not available, so this maps what the route makes unambiguous
// (`/admin/…` is internal, `cron:` is scheduled) and leaves the rest `unknown`.
// Every report built from the feed says the ranking was degraded, rather than
// presenting an occurrence sort as a reach sort.

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type {
  PoschiErrorReportInput, PoschiErrorEventInput, PoschiStackFrameInput,
} from '../ingest/errorSchema.js'

export const DEFAULT_FEED_URL =
  'https://lnqkfdrykuhgfgcjahbm.supabase.co/functions/v1/agent-error-feed'

export interface FeedCredential {
  url: string
  key: string
  /** Only true when the stored credential says so. Claim, release and resolve
   *  are refused locally as well as by the feed, so a read-only key never
   *  produces a confusing 403 from a call this code should not have made. */
  allowWrite: boolean
  /** Shown in the admin panel. Set when the key was minted, not by us. */
  agent: string | null
  /** Whether the timer may pull. A job that reaches out to somebody else's
   *  service on a schedule is a standing commitment, so it is switchable from
   *  the same place the key is. Absent means on, because storing a key is the
   *  deliberate act. */
  scheduledPull: boolean
}

export type CredentialRead =
  | { ok: true; credential: FeedCredential }
  | { ok: false; reason: string }

/**
 * The credential, from `connections.json`.
 *
 * Never from the repository and never from a literal. The feed prints a key
 * once and stores only its sha256, so a key committed anywhere is a key to
 * rotate rather than a key to find again.
 */
export function readFeedCredential(configDir: string): CredentialRead {
  const p = join(configDir, 'connections.json')
  if (!existsSync(p)) {
    return { ok: false, reason: 'No connections.json exists yet.' }
  }
  try {
    const entry = JSON.parse(readFileSync(p, 'utf8'))?.poschi_agent_feed
    if (!entry?.key) {
      return {
        ok: false,
        reason: 'No Poschi agent feed key is stored. Mint one in the Poschi repo with '
          + '`node scripts/mint-agent-credential.mjs <name>` — without `--write` for a read-only '
          + 'credential — and save it under `poschi_agent_feed.key` in connections.json.',
      }
    }
    return {
      ok: true,
      credential: {
        url: String(entry.url ?? DEFAULT_FEED_URL),
        key: String(entry.key),
        allowWrite: entry.allowWrite === true,
        agent: entry.agent ? String(entry.agent) : null,
        scheduledPull: entry.scheduledPull !== false,
      },
    }
  } catch {
    return { ok: false, reason: 'connections.json could not be read.' }
  }
}

export interface FeedIssue {
  fingerprint: string
  route: string
  source_file: string | null
  error_name: string
  message: string
  stack: string
  occurrences: number
  first_seen_at: string | null
  last_seen_at: string | null
  app_versions: string[]
  claimed_by: string | null
  claim_expired: boolean
  resolved_at: string | null
}

export interface FeedResponse {
  window_days: number
  claim_ttl_seconds: number
  count: number
  issues: FeedIssue[]
}

export type FeedFetch =
  | { ok: true; feed: FeedResponse }
  | { ok: false; status: number | null; reason: string }

/**
 * One page of the feed.
 *
 * A curl exit of 000 is not a rejection — it is the request never completing,
 * which is egress rather than the endpoint. The two are reported differently
 * because they call for different fixes, and confusing them sends somebody to
 * re-mint a key that was fine.
 */
export async function fetchFeed(
  credential: FeedCredential,
  opts: { status?: string; limit?: number; signal?: AbortSignal } = {},
): Promise<FeedFetch> {
  const url = new URL(credential.url)
  url.searchParams.set('status', opts.status ?? 'open')
  url.searchParams.set('limit', String(opts.limit ?? 50))

  let res: Response
  try {
    res = await fetch(url, {
      headers: { Authorization: `Bearer ${credential.key}` },
      signal: opts.signal,
    })
  } catch (e: any) {
    return {
      ok: false,
      status: null,
      reason: `The request never completed (${e?.message ?? e}). That is this machine's network, not `
        + 'the feed: the feed answers 401 to an unauthenticated request, so a failure with no status '
        + 'at all is egress, DNS, or a proxy.',
    }
  }

  if (res.status === 401 || res.status === 403) {
    return {
      ok: false,
      status: res.status,
      reason: res.status === 401
        ? 'The feed refused the key (401). Mint a new one; re-minting for the same agent name rotates '
          + 'it and kills the old one immediately.'
        : 'The key is read-only (403). That is the right key for reading the feed and the wrong one '
          + 'for claiming work.',
    }
  }
  if (!res.ok) {
    return { ok: false, status: res.status, reason: `The feed answered ${res.status}.` }
  }

  const feed = await res.json() as FeedResponse
  return { ok: true, feed }
}

// ── Mapping the feed onto the shape the report already understands ───────────

/** V8 stack lines: "    at fn (file:line:col)" or "    at file:line:col". */
const FRAME = /^\s*at\s+(?:(.+?)\s+\()?(.+?):(\d+):(\d+)\)?\s*$/

export function parseStack(stack: string): PoschiStackFrameInput[] {
  const out: PoschiStackFrameInput[] = []
  for (const line of String(stack ?? '').split('\n')) {
    const m = FRAME.exec(line)
    if (!m) continue
    const symbol = (m[1] ?? '').trim()
    out.push({
      file: m[2]!,
      line: Number(m[3]),
      column: Number(m[4]),
      // "<anonymous>" is not a name. Recording it as one would make a frame
      // look actionable when it names nothing.
      symbol: symbol && !/^<?anonymous>?$/i.test(symbol) ? symbol : null,
    })
  }
  return out
}

/**
 * What the route says about who can reach it, where it says anything at all.
 *
 * Only the two prefixes this product makes unambiguous. Everything else is
 * `unknown`, which ranks in the middle — guessing that an unrecognised route is
 * public would promote it above real anonymous failures, and guessing it is
 * internal would bury them.
 */
export function roleFromRoute(route: string): string {
  if (/^cron:/i.test(route)) return 'system'
  if (/^\/admin(\/|$)/i.test(route)) return 'admin'
  return 'unknown'
}

export interface MappedFeed {
  report: PoschiErrorReportInput
  /** True when no issue carried a role, which is the normal case — the feed has
   *  no such field. Printed on the report, because the ranking is weaker for
   *  it and a reader has to know that. */
  roleWasInferred: boolean
  /** Issues the feed already considers claimed or resolved, which are not work
   *  to hand out again. */
  claimed: number
  resolved: number
}

/**
 * The feed as a digest the rest of this integration already knows how to read.
 *
 * `source_file` is the reason this is worth doing. The feed resolves it from
 * the router, so an issue arrives naming a file somebody can open even when its
 * stack is a minified bundle — which is exactly the case the uploaded digests
 * cannot act on. It is carried as a frame so the triage counts it as
 * actionable, and it is the first frame because it is the most useful one.
 */
export function feedToReport(
  feed: FeedResponse,
  opts: { reportId: string; generatedAt: string; timezone?: string },
): MappedFeed {
  const days = Number.isFinite(feed.window_days) ? feed.window_days : 7
  const to = new Date(opts.generatedAt)
  const from = new Date(to.getTime() - days * 86_400_000)
  const day = (d: Date) => d.toISOString().slice(0, 10)

  const events: PoschiErrorEventInput[] = feed.issues.map((i) => {
    const parsed = parseStack(i.stack)
    const frames: PoschiStackFrameInput[] = i.source_file
      ? [{ file: i.source_file, line: null, column: null, symbol: null }, ...parsed]
      : parsed

    return {
      fingerprint: i.fingerprint,
      name: i.error_name || 'Error',
      message: i.message || '(no message)',
      route: i.route,
      role: roleFromRoute(i.route),
      surface: /^cron:/i.test(i.route) ? 'scheduled' : 'client',
      // The feed carries no device split, and inventing one would be a segment
      // nobody measured.
      platform: 'unknown',
      count: Number.isFinite(i.occurrences) ? i.occurrences : null,
      // Not in the feed. Null, never zero: "nobody counted" and "nobody was
      // affected" are opposite facts.
      affectedSessions: null,
      firstSeen: i.first_seen_at,
      lastSeen: i.last_seen_at,
      stack: frames,
      // The router resolved a real file, which is a stronger guarantee than a
      // sourcemap and is what makes these actionable.
      symbolicated: !!i.source_file,
      note: i.app_versions?.length ? `Seen on ${i.app_versions.join(', ')}.` : '',
    }
  })

  return {
    report: {
      schemaVersion: '1.0',
      reportType: 'poschi_error_digest',
      reportId: opts.reportId,
      generatedAt: opts.generatedAt,
      period: { from: day(from), to: day(to), timezone: opts.timezone ?? 'UTC' },
      privacyLevel: 'aggregate_only',
      sourceSystem: 'poschi-agent-error-feed',
      events,
      // The feed has neither. Both stay empty rather than being invented, and
      // the report says what that costs: no failure rates, and a map that can
      // only show the routes that broke.
      traffic: [],
      sitemap: [],
      // Stated, not implied. Every sentence the report derives from reach is
      // weaker for this, and a reader cannot tell unless the page says so.
      roleBasis: 'inferred_from_route',
    },
    roleWasInferred: true,
    claimed: feed.issues.filter((i) => i.claimed_by && !i.claim_expired).length,
    resolved: feed.issues.filter((i) => i.resolved_at).length,
  }
}
