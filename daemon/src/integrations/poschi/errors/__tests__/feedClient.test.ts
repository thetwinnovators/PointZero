// Reading the agent error feed.
//
// The network call is one line and the mapping is where the mistakes live, so
// that is what these cover: what the feed carries, what it does not, and what
// this must therefore refuse to claim.

import { describe, it, expect } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  feedToReport, parseStack, roleFromRoute, readFeedCredential, type FeedResponse,
} from '../feedClient.js'
import { triage } from '../triage.js'
import { buildErrorPrompts } from '../errorPrompts.js'

const issue = (over: Record<string, unknown> = {}) => ({
  fingerprint: 'b86b5181edb89a22',
  route: '/provider/marketing',
  source_file: 'src/pages/provider/ProviderMarketing.tsx',
  error_name: 'TypeError',
  message: "Cannot read 'name' of undefined",
  stack: "TypeError: Cannot read 'name' of undefined\n    at ProviderMarketing (index-a1b2.js:29:40578)\n    at <anonymous> (index-a1b2.js:1:2)",
  occurrences: 147,
  first_seen_at: '2026-09-11T00:00:00.000Z',
  last_seen_at: '2026-09-16T00:00:00.000Z',
  app_versions: ['1.4.2'],
  claimed_by: null,
  claim_expired: false,
  resolved_at: null,
  ...over,
})

const feed = (issues: unknown[]): FeedResponse => ({
  window_days: 7, claim_ttl_seconds: 3600, count: issues.length, issues: issues as any,
})

const mapped = (issues: unknown[]) => feedToReport(feed(issues), {
  reportId: 'poschi_feed_test', generatedAt: '2026-09-17T12:00:00.000Z',
})

describe('the credential', () => {
  const dirWith = (conn: Record<string, unknown> | null) => {
    const dir = mkdtempSync(join(tmpdir(), 'feed-cred-'))
    if (conn) writeFileSync(join(dir, 'connections.json'), JSON.stringify(conn))
    return dir
  }

  it('says how to mint one when none is stored', () => {
    const r = readFeedCredential(dirWith({}))
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.reason).toMatch(/mint-agent-credential/)
    expect(r.reason).toMatch(/read-only/)
  })

  // Writing is a different decision from reading: claim and resolve appear in
  // POSCHI's admin panel under this agent's name.
  it('is read-only unless the stored credential says otherwise', () => {
    const r = readFeedCredential(dirWith({ poschi_agent_feed: { key: 'k' } }))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.credential.allowWrite).toBe(false)
    const w = readFeedCredential(dirWith({ poschi_agent_feed: { key: 'k', allowWrite: true } }))
    expect(w.ok && w.credential.allowWrite).toBe(true)
  })
})

describe('the stack', () => {
  it('reads V8 frames, with and without a function name', () => {
    const frames = parseStack('    at doThing (src/a.ts:12:3)\n    at src/b.ts:4:5')
    expect(frames).toHaveLength(2)
    expect(frames[0]).toMatchObject({ file: 'src/a.ts', line: 12, symbol: 'doThing' })
    expect(frames[1]).toMatchObject({ file: 'src/b.ts', line: 4, symbol: null })
  })

  // "<anonymous>" is not a name, and recording it as one would make a frame
  // look actionable when it identifies nothing.
  it('does not treat <anonymous> as a symbol', () => {
    expect(parseStack('    at <anonymous> (a.js:1:1)')[0]!.symbol).toBeNull()
  })

  it('ignores the message line and anything else that is not a frame', () => {
    expect(parseStack("TypeError: Cannot read 'name' of undefined\nsome noise")).toEqual([])
  })
})

describe('what the feed does not carry', () => {
  // The whole ranking is by reach, and reach is the role. Without one the
  // ordering is weaker, and the report has to say so rather than presenting an
  // occurrence sort as a reach sort.
  it('marks reach as inferred, never as supplied', () => {
    expect(mapped([issue()]).report.roleBasis).toBe('inferred_from_route')
  })

  it('infers only what the route makes unambiguous', () => {
    expect(roleFromRoute('/admin/users')).toBe('admin')
    expect(roleFromRoute('cron:trial-billing-reminders')).toBe('system')
    // Not guessed as public: promoting an unrecognised route above real
    // anonymous failures would be worse than leaving it in the middle.
    expect(roleFromRoute('/provider/marketing')).toBe('unknown')
    expect(roleFromRoute('/')).toBe('unknown')
  })

  it('leaves sessions null rather than zero', () => {
    expect(mapped([issue()]).report.events[0]!.affectedSessions).toBeNull()
  })

  it('supplies no denominators, so no group gets a rate', () => {
    const m = mapped([issue()])
    expect(m.report.traffic).toEqual([])
    expect(triage(m.report)[0]!.failureRate).toBeNull()
  })

  it('supplies no sitemap, so the map says it can only show what broke', () => {
    expect(mapped([issue()]).report.sitemap).toEqual([])
  })
})

describe('what makes a feed issue actionable', () => {
  // The reason pulling the feed is worth doing at all. The router resolved a
  // real file, so an issue arrives pointing at something somebody can open
  // even though its stack is a minified bundle — the exact case an uploaded
  // digest cannot act on.
  it('uses source_file, so a minified stack is still actionable', () => {
    const groups = triage(mapped([issue()]).report)
    expect(groups[0]!.actionable).toBe(true)
    expect(groups[0]!.frames[0]!.file).toBe('src/pages/provider/ProviderMarketing.tsx')
    expect(buildErrorPrompts(groups)[0]!.kind).toBe('diagnose')
  })

  it('is not actionable when the router could not place it', () => {
    const groups = triage(mapped([issue({
      source_file: null, route: 'cron:trial-billing-reminders', stack: '',
    })]).report)
    expect(groups[0]!.actionable).toBe(false)
    // A cron job is not a symbolication problem, whatever its stack looks like.
    expect(buildErrorPrompts(groups)[0]!.kind).toBe('evidence_elsewhere')
  })

  it('carries the app versions as a note rather than losing them', () => {
    expect(mapped([issue()]).report.events[0]!.note).toContain('1.4.2')
  })
})

describe('work the feed already has in hand', () => {
  it('counts claimed and resolved separately from open work', () => {
    const m = mapped([
      issue({ fingerprint: 'a' }),
      issue({ fingerprint: 'b', claimed_by: 'local-gpu-1', claim_expired: false }),
      issue({ fingerprint: 'c', resolved_at: '2026-09-16T00:00:00.000Z' }),
    ])
    expect(m.claimed).toBe(1)
    expect(m.resolved).toBe(1)
  })

  // An expired claim is not a claim: the feed hands the work back after an
  // hour so a crashed run does not park a bug forever.
  it('does not count an expired claim as claimed', () => {
    expect(mapped([issue({ claimed_by: 'gone', claim_expired: true })]).claimed).toBe(0)
  })
})

describe('the window', () => {
  it('derives the period from the feed\'s own window', () => {
    const m = mapped([issue()])
    expect(m.report.period.to).toBe('2026-09-17')
    expect(m.report.period.from).toBe('2026-09-10')
  })
})
