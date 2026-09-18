// The error digest, end to end: the gate, the triage, and the document.
//
// The failures worth testing here are the ones that read correctly. A count
// ranked as if it were a rate, an admin-only defect at the top of the page, a
// minified group presented as a task — none of those look wrong, and all three
// send somebody to spend a week on the wrong thing.

import { describe, it, expect } from 'vitest'
import { checkErrorReportInput } from '../../ingest/errorSchema.js'
import { triage } from '../triage.js'
import { buildErrorPrompts } from '../errorPrompts.js'
import { buildErrorReportHtml } from '../errorReportHtml.js'

const event = (over: Record<string, unknown> = {}) => ({
  fingerprint: null,
  name: 'TypeError',
  message: 'Cannot read properties of undefined (reading "x")',
  route: '/dashboard',
  role: 'member',
  surface: 'client',
  platform: 'web_desktop',
  count: 10,
  affected_sessions: 5,
  first_seen: '2026-09-11T00:00:00.000Z',
  last_seen: '2026-09-16T00:00:00.000Z',
  symbolicated: false,
  note: '',
  stack: [],
  ...over,
})

const digest = (events: Array<Record<string, unknown>>, traffic: unknown[] = []) => ({
  schema_version: '1.0',
  report_type: 'poschi_error_digest',
  report_id: 'errs_1',
  generated_at: '2026-09-17T06:00:00.000Z',
  period: { from: '2026-09-10', to: '2026-09-17', timezone: 'Europe/London' },
  privacy_level: 'aggregate_only',
  source_system: 'poschi',
  traffic,
  events,
})

const parsed = (d: unknown) => {
  const c = checkErrorReportInput(d)
  if (!c.ok) throw new Error(`fixture refused: ${JSON.stringify(c.rejections)}`)
  return c.report
}

describe('the gate', () => {
  // The route is where an error report leaks a person, and it is the field a
  // reporter is most likely to capture verbatim.
  it('refuses a route naming one record', () => {
    const c = checkErrorReportInput(digest([
      event({ route: '/admin/users/6a07e444-5433-4565-85a4-46194bd4c8e0' }),
    ]))
    expect(c.ok).toBe(false)
    if (c.ok) return
    expect(c.rejections[0]!.code).toBe('personal_field')
    expect(c.rejections[0]!.detail).toMatch(/route pattern/)
  })

  it('accepts the same route as a pattern', () => {
    expect(checkErrorReportInput(digest([event({ route: '/admin/users/:id' })])).ok).toBe(true)
  })

  // A UA plus a viewport identifies a handset, and over a week the person
  // holding it. There is no field for it, and a sender that puts one anywhere
  // is told rather than having it silently dropped into a report.
  it('refuses a user agent wherever it appears', () => {
    const c = checkErrorReportInput(digest([
      event({ ua: 'Mozilla/5.0 (Linux; Android 16; SM-S918U) AppleWebKit/537.36' }),
    ]))
    expect(c.ok).toBe(false)
    if (c.ok) return
    expect(c.rejections.some((r) => /user-agent/i.test(r.detail))).toBe(true)
  })

  it('refuses personal data captured into the message', () => {
    const c = checkErrorReportInput(digest([
      event({ message: 'Validation failed for aisha@salon.example' }),
    ]))
    expect(c.ok).toBe(false)
  })

  // One bad event refuses the upload. Importing the rest would produce a
  // digest that looked complete and was not.
  it('refuses the whole digest for one bad event', () => {
    const c = checkErrorReportInput(digest([event(), event({ route: '/users/7f3a91b2c4d5' })]))
    expect(c.ok).toBe(false)
  })
})

describe('what gets ranked first', () => {
  // The defect this ordering exists to prevent: an admin-only error with a
  // thousand hits sitting above an anonymous one with ten.
  it('puts an anonymous route above an admin one with more hits', () => {
    const groups = triage(parsed(digest([
      event({ route: '/admin/panel', role: 'super_admin', count: 5000, affected_sessions: 4 }),
      event({ route: '/search', role: 'anonymous', count: 10, affected_sessions: 10,
        name: 'SupabaseHttp400', message: 'column profiles_public.suspended does not exist' }),
    ])))
    expect(groups[0]!.route).toBe('/search')
    expect(groups[0]!.rank).toBe('P0')
    expect(groups.at(-1)!.rank).toBe('P2')
    expect(groups.at(-1)!.because).toMatch(/smallest audience/i)
  })

  // Nobody sees a scheduled job fail. Every run it misses is work the business
  // believes was done.
  it('puts a failing scheduled job at P0 even with a tiny count', () => {
    const groups = triage(parsed(digest([
      event({ route: 'cron:abandoned-booking-recovery', name: 'CronHttpFailure',
        message: 'abandoned-booking-recovery returned HTTP 500', surface: 'scheduled',
        platform: 'server', count: 7, affected_sessions: null }),
    ])))
    expect(groups[0]!.rank).toBe('P0')
    expect(groups[0]!.kind).toBe('scheduled_job_failure')
    expect(groups[0]!.because).toMatch(/produces silence/i)
  })

  // A count with no denominator cannot be compared with one that has it.
  it('computes a rate only where the digest supplied a denominator', () => {
    const groups = triage(parsed(digest(
      [event({ route: '/search', count: 100 }), event({ route: '/other', count: 100 })],
      [{ route: '/search', requests: 1000 }],
    )))
    const search = groups.find((g) => g.route === '/search')!
    const other = groups.find((g) => g.route === '/other')!
    expect(search.failureRate).toBeCloseTo(0.1)
    expect(other.failureRate).toBeNull()
    expect(other.requests).toBeNull()
  })

  it('ranks a high rate above a larger raw count', () => {
    const groups = triage(parsed(digest(
      [
        event({ route: '/a', role: 'member', count: 50 }),
        event({ route: '/b', role: 'member', count: 5000 }),
      ],
      [{ route: '/a', requests: 100 }],
    )))
    // 50% of /a outranks 5,000 on a route whose traffic nobody stated.
    expect(groups[0]!.route).toBe('/a')
  })
})

describe('what it refuses to call actionable', () => {
  it('marks a minified group as not actionable and says why', () => {
    const groups = triage(parsed(digest([
      event({ symbolicated: false, stack: [{ file: 'https://x/assets/index-fD.js', line: 29, column: 40578 }] }),
    ])))
    expect(groups[0]!.actionable).toBe(false)
    expect(groups[0]!.blockedBy).toMatch(/sourcemaps/i)
  })

  it('gives it a prompt about sourcemaps rather than about the defect', () => {
    const groups = triage(parsed(digest([event({ symbolicated: false, stack: [] })])))
    const [p] = buildErrorPrompts(groups)
    expect(p!.kind).toBe('needs_symbolication')
    expect(p!.prompt).toMatch(/Do not go looking for this defect in the source/i)
  })

  it('treats a surviving component name as enough to act on', () => {
    const groups = triage(parsed(digest([
      event({ symbolicated: false, stack: [{ file: 'a.js', line: 1, symbol: 'AdminLayout' }] }),
    ])))
    expect(groups[0]!.actionable).toBe(true)
  })

  // The message names what went wrong where it went wrong, which is almost
  // never where the defect is. A guard at that frame silences the report and
  // leaves the cause in place.
  it('forbids a speculative patch for an unexplained client exception', () => {
    const groups = triage(parsed(digest([
      event({ symbolicated: true, stack: [{ file: 'src/a.ts', line: 3, symbol: 'useThing' }] }),
    ])))
    const [p] = buildErrorPrompts(groups)
    expect(p!.kind).toBe('diagnose')
    expect(p!.prompt).toMatch(/NOT a request to fix the symptom/i)
    expect(p!.prompt).toMatch(/work BACKWARDS/i)
  })

  it('lets a schema drift be repaired directly, because the database named it', () => {
    const groups = triage(parsed(digest([
      event({ name: 'SupabaseHttp400', message: 'column profiles_public.suspended does not exist' }),
    ])))
    const [p] = buildErrorPrompts(groups)
    expect(p!.kind).toBe('repair')
    expect(groups[0]!.reading).toContain('profiles_public.suspended')
  })
})

describe('the document', () => {
  const html = (events = [event()], traffic: unknown[] = []) =>
    buildErrorReportHtml(parsed(digest(events, traffic))).html

  it('is its own document, not a section of the weekly report', () => {
    const h = html()
    expect(h).toContain('Error digest')
    expect(h).toContain('What the product is breaking on')
    expect(h).not.toContain('Weekly Intelligence')
  })

  it('says outright when it has no denominators', () => {
    expect(html()).toMatch(/No denominators/i)
    expect(html([event()], [{ route: '/dashboard', requests: 100 }])).not.toMatch(/No denominators/i)
  })

  it('states an absence rather than printing an empty frame', () => {
    const h = buildErrorReportHtml(parsed(digest([]))).html
    expect(h).toMatch(/No errors were reported/i)
    expect(h).toMatch(/not that nothing failed/i)
  })

  it('carries the handling marking on every sheet', () => {
    const h = html()
    const sheets = h.split('<section class="sheet').length - 1
    const marks = h.split('aggregate only').length - 1
    expect(sheets).toBeGreaterThan(3)
    expect(marks).toBeGreaterThanOrEqual(sheets - 1)
  })

  it('says whether a group was grouped by us or by the sender', () => {
    expect(html()).toMatch(/Grouped by FlowAgent/)
    // `esc` turns the apostrophe into an entity, so match what reaches the page.
    expect(html([event({ fingerprint: 'sender-key' })])).toMatch(/own fingerprint/)
  })
})

// ── The map ──────────────────────────────────────────────────────────────────
//
// A map of where failures are has one dangerous misreading, and it is the
// obvious one: an empty box looks like a healthy screen. It is not. It may have
// no traffic, no reporting, or errors that never reach the reporter. Everything
// below is about keeping those two apart, and about never dropping a failure
// for being on a route the sitemap forgot.
describe('the site map', () => {
  const route = (r: string, name = r) => ({ route: r, name, section: null })

  // Prose in this document is written across several source lines, so the
  // rendered HTML carries the indentation between them. A reader sees one
  // sentence; the test should match the same thing.
  const flat = (h: string) => h.replace(/\s+/g, ' ')

  const withMap = (events: Array<Record<string, unknown>>, sitemap: unknown[]) =>
    flat(buildErrorReportHtml(parsed({ ...digest(events), sitemap })).html)

  it('counts the screens that reported nothing, not only the ones that broke', () => {
    const h = withMap(
      [event({ route: '/client/dashboard' })],
      [route('/client/dashboard'), route('/client/profile'), route('/login'), route('/signup')],
    )
    expect(h).toContain('1 of 4 screens reported an error')
  })

  // The whole reason the sitemap is worth sending.
  it('says it can only show the failures when no sitemap was sent', () => {
    const h = flat(buildErrorReportHtml(parsed(digest([event()]))).html)
    expect(h).toMatch(/No sitemap supplied/i)
    expect(h).toMatch(/shows the failures and not the proportion/i)
  })

  // The misreading this chart exists to prevent.
  it('never lets an empty box read as a working screen', () => {
    const h = withMap([event({ route: '/a' })], [route('/a'), route('/b')])
    expect(h).toContain('nothing reported')
    expect(h).toMatch(/does not mean the screen works/i)
    expect(h).toMatch(/cannot show where there are none/i)
  })

  // An out-of-date sitemap must not be able to hide a failure.
  it('draws a failing route the sitemap does not list, and marks it', () => {
    const h = withMap([event({ route: '/forgotten' })], [route('/login')])
    expect(h).toContain('/forgotten')
    expect(h).toMatch(/the sitemap does not list/i)
  })

  it('groups by area and names the one carrying most of the failures', () => {
    const h = withMap(
      [
        event({ route: '/client/a', role: 'client' }),
        event({ route: '/client/b', role: 'client' }),
        event({ route: '/admin/c', role: 'super_admin' }),
      ],
      [route('/client/a'), route('/client/b'), route('/admin/c'), route('/login')],
    )
    expect(h).toContain('Most of it is in client.')
    expect(h).toMatch(/A cluster in one area usually points at one cause/i)
  })

  it('folds one-screen quiet areas into a count rather than a heading each', () => {
    const quiet = ['/login', '/signup', '/verify-email', '/forgot-password', '/setup-admin']
    const h = withMap([event({ route: '/client/x', role: 'client' })],
      [route('/client/x'), ...quiet.map((r) => route(r))])
    expect(h).toMatch(/Nothing was reported on 5 more screens/)
    // The folded areas keep their contribution to the denominator.
    expect(h).toContain('1 of 6 screens reported an error')
  })
})

// A cron job has no browser and no bundle, so it never has frames. The
// "unreadable stack" branch used to catch it first and hand it the sourcemaps
// prompt — advice about a JavaScript build for something that has none, which
// is worse than no prompt because it is confident, specific and impossible.
describe('a scheduled job is not a symbolication problem', () => {
  it('sends it to the runtime logs, not to the build config', () => {
    const groups = triage(parsed(digest([
      event({ route: 'cron:trial-billing-reminders', name: 'CronHttpFailure',
        message: 'trial-billing-reminders returned HTTP 500', surface: 'scheduled',
        platform: 'server', stack: [], symbolicated: false }),
    ])))
    expect(groups[0]!.actionable).toBe(false)
    const [p] = buildErrorPrompts(groups)
    expect(p!.kind).toBe('evidence_elsewhere')
    expect(p!.prompt).not.toMatch(/sourcemap/i)
    expect(p!.prompt).toMatch(/runtime logs/i)
    expect(p!.prompt).toMatch(/no browser to report from/i)
  })

  // The same wrong advice reached the page through a second door: the text
  // shown where a reader looks for the fix.
  it('says the same thing in the blocked-by line', () => {
    const groups = triage(parsed(digest([
      event({ route: 'cron:trial-billing-reminders', name: 'CronHttpFailure',
        message: 'returned HTTP 500', surface: 'scheduled', platform: 'server', stack: [] }),
    ])))
    // It names sourcemaps only to rule them out. A reader who saw the other
    // rows would otherwise wonder whether this one needs them too, and the
    // answer is worth a clause.
    expect(groups[0]!.blockedBy).toMatch(/sourcemaps would not help/i)
    expect(groups[0]!.blockedBy).toMatch(/runtime logs/i)
    expect(groups[0]!.blockedBy).not.toMatch(/uploads sourcemaps|until this build/i)
  })

  it('still names sourcemaps for a minified browser stack', () => {
    const groups = triage(parsed(digest([
      event({ symbolicated: false, stack: [{ file: 'https://x/assets/index-fD.js', line: 29 }] }),
    ])))
    expect(groups[0]!.blockedBy).toMatch(/sourcemaps/i)
  })
})
