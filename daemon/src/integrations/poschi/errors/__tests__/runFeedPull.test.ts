// Keeping the worklist and the feed in agreement.
//
// The bug these cover was found in production: a pull recorded before the
// rolling-task marker existed sat in the store forever, holding a cron failure
// on the checklist that the feed had stopped returning hours earlier. Nothing
// was broken enough to notice — the list simply disagreed with the service it
// claims to mirror, which is the one thing it must never do.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FlowOsStore } from '../../../../core/store/flowOsStore.js'
import { runFeedPull, FEED_TASK_MARKER } from '../runFeedPull.js'
import type { FeedIssue, FeedResponse } from '../feedClient.js'

const issue = (over: Partial<FeedIssue> = {}): FeedIssue => ({
  fingerprint: 'aaa',
  route: '/provider/marketing',
  source_file: 'src/pages/provider/ProviderMarketing.tsx',
  error_name: 'TypeError',
  message: "Cannot read properties of undefined (reading 'ProviderLayout')",
  stack: '    at ProviderMarketing (index-a1b2.js:29:40578)',
  occurrences: 1,
  first_seen_at: '2026-09-17T00:00:00.000Z',
  last_seen_at: '2026-09-17T00:00:00.000Z',
  app_versions: [],
  claimed_by: null,
  claim_expired: false,
  resolved_at: null,
  ...over,
})

let dir: string
let store: FlowOsStore

/** Answer the next fetch with this open set. */
function feedReturns(issues: FeedIssue[]) {
  const body: FeedResponse = {
    window_days: 7, claim_ttl_seconds: 3600, count: issues.length, issues,
  }
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })))
}

const pull = (at: string) => runFeedPull({ store, configDir: dir, now: new Date(at) })

const digests = () => store.listTasks({ limit: 500 }).filter((t) => t.type === 'poschi_error_digest')
const rowsOf = (t: any) => ((t.outputs as any)?.poschiErrorGroups ?? []).map((g: any) => g.route)
const closedOf = (t: any) => ((t.outputs as any)?.poschiErrorClosed ?? [])

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'feed-pull-'))
  writeFileSync(join(dir, 'connections.json'), JSON.stringify({ poschi_agent_feed: { key: 'k' } }))
  store = new FlowOsStore(join(dir, 'flow-os.db'))
})

afterEach(() => {
  vi.unstubAllGlobals()
  // Closed before the directory goes: Windows refuses to unlink a file that
  // still has an open handle, and the failure surfaces as a teardown error
  // that hides whatever the test itself found.
  store.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('one rolling view', () => {
  it('replaces the last pull rather than stacking beside it', async () => {
    feedReturns([issue()])
    const first = await pull('2026-09-17T10:00:00.000Z')
    feedReturns([issue()])
    const second = await pull('2026-09-17T10:30:00.000Z')

    expect(first.ok && second.ok).toBe(true)
    expect(second.ok && second.created).toBe(false)
    expect(second.ok && second.taskId).toBe(first.ok && first.taskId)
    expect(digests()).toHaveLength(1)
  })

  // The production bug. A pull recorded before the marker shipped is still a
  // view of the same set, and leaving it beside the live one pins issues into
  // the worklist that the feed has stopped returning.
  it('adopts a feed task that predates the marker instead of walking past it', async () => {
    const stray = store.createTask({
      title: 'Poschi errors, live from the agent feed',
      objective: 'triage the poschi agent error feed',
      type: 'poschi_error_digest',
      requestedBy: 'user',
      status: 'completed',
      inputs: {
        poschiErrorDigest: { source_system: 'poschi-agent-error-feed', report_id: 'poschi_feed_old', events: [] },
      },
      outputs: { poschiErrorGroups: [{ fingerprint: 'ccc', route: 'cron:trial-billing-reminders' }] },
    })

    feedReturns([issue()])
    const r = await pull('2026-09-17T10:00:00.000Z')

    expect(r.ok && r.taskId).toBe(stray.id)
    expect(digests()).toHaveLength(1)
    expect((store.getTask(stray.id)!.inputs as any).feedTask).toBe(FEED_TASK_MARKER)
  })

  // An uploaded digest is a document somebody sent for a window. A pull is a
  // view. Collapsing the first into the second would destroy a record.
  it('never adopts an uploaded digest', async () => {
    const upload = store.createTask({
      title: 'Poschi error digest', objective: 'triage', type: 'poschi_error_digest',
      requestedBy: 'user', status: 'completed',
      inputs: { poschiErrorDigest: { source_system: 'poschi', report_id: 'poschi_errors_2026w38', events: [] } },
      outputs: { poschiErrorGroups: [{ fingerprint: 'zzz', route: '/search' }] },
    })

    feedReturns([issue()])
    const r = await pull('2026-09-17T10:00:00.000Z')

    expect(r.ok && r.taskId).not.toBe(upload.id)
    expect(rowsOf(store.getTask(upload.id))).toEqual(['/search'])
    expect(digests()).toHaveLength(2)
  })
})

describe('what leaves the open set', () => {
  it('records a departure instead of letting the row vanish', async () => {
    feedReturns([issue({ fingerprint: 'aaa' }), issue({ fingerprint: 'bbb', route: '/portal/access' })])
    await pull('2026-09-17T10:00:00.000Z')

    feedReturns([issue({ fingerprint: 'aaa' })])
    const r = await pull('2026-09-17T10:30:00.000Z')

    expect(r.ok && r.closed).toBe(1)
    const closed = closedOf(digests()[0])
    expect(closed).toHaveLength(1)
    expect(closed[0].group.fingerprint).toBe('bbb')
  })

  // The date is when we noticed, and it must not drift. Re-stamping on every
  // pull would make everything look like it closed today, and a half-hourly
  // schedule would do that forty-eight times a day.
  it('keeps the date it first went missing across later pulls', async () => {
    feedReturns([issue({ fingerprint: 'aaa' }), issue({ fingerprint: 'bbb', route: '/portal/access' })])
    await pull('2026-09-17T10:00:00.000Z')
    feedReturns([issue({ fingerprint: 'aaa' })])
    await pull('2026-09-17T10:30:00.000Z')
    feedReturns([issue({ fingerprint: 'aaa' })])
    await pull('2026-09-18T09:00:00.000Z')

    expect(closedOf(digests()[0])[0].closedAt).toBe('2026-09-17T10:30:00.000Z')
  })

  // A fingerprint the feed serves again is live work, not history. Leaving it
  // in both places would show the same bug twice, once greyed out.
  it('drops a departure when the issue comes back', async () => {
    feedReturns([issue({ fingerprint: 'aaa' }), issue({ fingerprint: 'bbb', route: '/portal/access' })])
    await pull('2026-09-17T10:00:00.000Z')
    feedReturns([issue({ fingerprint: 'aaa' })])
    await pull('2026-09-17T10:30:00.000Z')
    feedReturns([issue({ fingerprint: 'aaa' }), issue({ fingerprint: 'bbb', route: '/portal/access' })])
    const r = await pull('2026-09-17T11:00:00.000Z')

    expect(r.ok && r.closed).toBe(0)
    expect(closedOf(digests()[0])).toHaveLength(0)
  })

  it('carries a stray task’s issues into the closed set rather than losing them', async () => {
    store.createTask({
      title: 'Poschi errors, live from the agent feed', objective: 'triage',
      type: 'poschi_error_digest', requestedBy: 'user', status: 'completed',
      inputs: { poschiErrorDigest: { source_system: 'poschi-agent-error-feed', report_id: 'poschi_feed_old', events: [] } },
      outputs: { poschiErrorGroups: [{ fingerprint: 'ccc', route: 'cron:trial-billing-reminders' }] },
    })

    feedReturns([issue({ fingerprint: 'aaa' })])
    const r = await pull('2026-09-17T10:00:00.000Z')

    expect(r.ok && r.closed).toBe(1)
    expect(closedOf(digests()[0])[0].group.route).toBe('cron:trial-billing-reminders')
  })
})

describe('what the feed does not tell us', () => {
  // The whole reason the field is called `closedAt` and not `resolvedAt`. An
  // issue leaving the open set could be a fix, a deploy that deleted the code,
  // or the window aging out, and the feed says which: nothing.
  it('does not claim a departure was resolved', async () => {
    feedReturns([issue({ fingerprint: 'bbb' })])
    await pull('2026-09-17T10:00:00.000Z')
    feedReturns([])
    const r = await pull('2026-09-17T10:30:00.000Z')

    expect(r.ok && r.resolvedOnFeed).toBe(0)
    const entry = closedOf(digests()[0])[0]
    expect(entry.closedAt).toBe('2026-09-17T10:30:00.000Z')
    expect(entry).not.toHaveProperty('resolvedAt')
  })
})
