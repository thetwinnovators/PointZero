// daemon/src/integrations/poschi/errors/runFeedPull.ts
//
// One pull of the agent error feed, shared by the button and the schedule.
//
// ── A feed pull is a view, not a document ────────────────────────────────────
//
// This is the decision the whole file turns on. An uploaded digest is a
// document: somebody produced it for a window, and two of them are two things.
// A feed pull is not — it is the currently-open set, read at a moment. Two
// pulls half an hour apart are the same set seen twice, and the second
// supersedes the first.
//
// So feed pulls UPSERT a single rolling task rather than appending one each
// time. At every thirty minutes, appending would be forty-eight tasks a day,
// and it would quietly corrupt the one number on the checklist that says how
// long a bug has been around: "seen in N digests" would stop meaning "survived
// N weeks" and start meaning "number of times we polled" — noise wearing the
// clothes of a signal.
//
// How long a bug has really been around comes from the feed's own
// `first_seen_at`, which travels on every row and does not care how often we
// ask.

import type { FlowOsStore } from '../../../core/store/flowOsStore.js'
import type { AgentTask } from '../../../core/contracts/index.js'
import { readFeedCredential, fetchFeed, feedToReport } from './feedClient.js'
import { triage, type ErrorGroup } from './triage.js'
import { POSCHI_SCOPE } from '../reports/types.js'

/** The one task every feed pull writes to. Stable, so a pull replaces the last
 *  view rather than stacking beside it. */
export const FEED_TASK_MARKER = 'poschi_agent_error_feed_live'

export type FeedPullResult =
  | {
    ok: true
    taskId: string
    created: boolean
    groups: number
    p0: number
    notActionable: number
    claimedOnFeed: number
    resolvedOnFeed: number
    pulledAt: string
  }
  | { ok: false; code: 'unconfigured' | 'unreachable'; status: number | null; detail: string }

export interface RunFeedPullDeps {
  store: FlowOsStore
  configDir: string
  /** 'schedule' shows in the task's requester, so a reader can tell a pull
   *  somebody asked for from one that simply happened. */
  requestedBy?: AgentTask['requestedBy']
  status?: string
  limit?: number
  now?: Date
}

/**
 * Pull, triage, and record.
 *
 * Read only. Nothing here claims or resolves: those write to POSCHI's database
 * and show in their admin panel, and a job that runs on a timer must not be
 * able to do that on its own.
 */
export async function runFeedPull(deps: RunFeedPullDeps): Promise<FeedPullResult> {
  const cred = readFeedCredential(deps.configDir)
  if (!cred.ok) return { ok: false, code: 'unconfigured', status: null, detail: cred.reason }

  const fetched = await fetchFeed(cred.credential, {
    status: deps.status ?? 'open',
    limit: Math.min(200, Math.max(1, deps.limit ?? 50)),
  })
  if (!fetched.ok) {
    return { ok: false, code: 'unreachable', status: fetched.status, detail: fetched.reason }
  }

  const now = deps.now ?? new Date()
  const mapped = feedToReport(fetched.feed, {
    reportId: `poschi_feed_${now.toISOString().slice(0, 16).replace(/[-:T]/g, '')}`,
    generatedAt: now.toISOString(),
  })

  const groups: ErrorGroup[] = triage(mapped.report)
  const notActionable = groups.filter((g) => !g.actionable).length
  const p0 = groups.filter((g) => g.rank === 'P0').length

  const inputs = {
    poschiErrorDigest: {
      schema_version: mapped.report.schemaVersion,
      report_type: mapped.report.reportType,
      report_id: mapped.report.reportId,
      generated_at: mapped.report.generatedAt,
      period: mapped.report.period,
      privacy_level: mapped.report.privacyLevel,
      source_system: mapped.report.sourceSystem,
      role_basis: mapped.report.roleBasis,
      traffic: [],
      sitemap: [],
      events: mapped.report.events.map((e) => ({
        fingerprint: e.fingerprint, name: e.name, message: e.message, route: e.route,
        role: e.role, surface: e.surface, platform: e.platform, count: e.count,
        affected_sessions: e.affectedSessions, first_seen: e.firstSeen, last_seen: e.lastSeen,
        symbolicated: e.symbolicated, note: e.note,
        stack: e.stack.map((f) => ({ file: f.file, line: f.line, column: f.column, symbol: f.symbol })),
      })),
    },
    domainScope: POSCHI_SCOPE,
    // What marks this as the rolling view rather than an uploaded document.
    feedTask: FEED_TASK_MARKER,
  }

  const outputs = {
    poschiErrorGroups: groups,
    poschiErrorSummary: {
      reportId: mapped.report.reportId,
      events: mapped.report.events.length,
      groups: groups.length,
      p0,
      notActionable,
      hasDenominators: false,
      roleBasis: mapped.report.roleBasis,
      claimedOnFeed: mapped.claimed,
      resolvedOnFeed: mapped.resolved,
      pulledAt: now.toISOString(),
      pulledBy: deps.requestedBy ?? 'user',
    },
  }

  const statusMessage = groups.length === 0
    ? `Nothing open on the feed as of ${now.toISOString().slice(0, 16).replace('T', ' ')}.`
    : `${groups.length} open${p0 ? `, ${p0} at P0` : ''}`
      + `${notActionable ? `, ${notActionable} not actionable` : ''}`
      + ` · pulled ${now.toISOString().slice(0, 16).replace('T', ' ')}`

  // Upsert. The marker is on the inputs so an uploaded digest, which has no
  // marker, can never be overwritten by a pull.
  const existing = deps.store.listTasks({ limit: 500 })
    .find((t) => t.type === 'poschi_error_digest'
      && (t.inputs as any)?.feedTask === FEED_TASK_MARKER)

  if (existing) {
    deps.store.patchTask(existing.id, { inputs, outputs, statusMessage })
    return {
      ok: true, taskId: existing.id, created: false,
      groups: groups.length, p0, notActionable,
      claimedOnFeed: mapped.claimed, resolvedOnFeed: mapped.resolved,
      pulledAt: now.toISOString(),
    }
  }

  const task = deps.store.createTask({
    title: 'Poschi errors, live from the agent feed',
    objective: 'triage the poschi agent error feed',
    type: 'poschi_error_digest',
    requestedBy: deps.requestedBy ?? 'user',
    // Complete on arrival: triage is arithmetic over what came back, and there
    // is no later step that changes the answer.
    status: 'completed',
    inputs,
    outputs,
    statusMessage,
  })

  return {
    ok: true, taskId: task.id, created: true,
    groups: groups.length, p0, notActionable,
    claimedOnFeed: mapped.claimed, resolvedOnFeed: mapped.resolved,
    pulledAt: now.toISOString(),
  }
}

/**
 * Whether the schedule should run at all.
 *
 * Off unless a credential exists, and off if somebody explicitly turned it off.
 * A timer that reaches out to somebody else's service is a standing
 * commitment, so it stays switchable from the same place the key is.
 */
export function scheduledPullEnabled(configDir: string): boolean {
  const cred = readFeedCredential(configDir)
  if (!cred.ok) return false
  return cred.credential.scheduledPull
}
