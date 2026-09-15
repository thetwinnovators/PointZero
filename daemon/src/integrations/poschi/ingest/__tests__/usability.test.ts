// Funnel stages and page engagement, at the door.
//
// Two rules do all the work here, and both exist because the wrong value is not
// rejected by anything downstream — it renders perfectly and means the opposite
// of what happened.
//
//   A stage nobody instrumented must arrive as `reached: null`, never `0`.
//   Zero says everybody dropped out here. Null says nobody looked. On a chart
//   they are the same short bar.
//
//   A page path must be a route PATTERN. `/client/stylist/:id` is a surface;
//   `/client/stylist/7f3a91` is one provider's page, and a list of those is a
//   record list with a different column heading — aggregate-only stops being a
//   property of the pipeline and becomes a request it made politely.

import { describe, it, expect } from 'vitest'
import {
  checkReportInput, looksLikeIdentifierSegment,
  MAX_STAGES_PER_METRIC, MAX_PAGES_PER_METRIC,
} from '../schema.js'

// Stages and pages are additive on schema 1.0: a sender that has no funnel
// instrumentation yet omits them and is still a valid report, which is what
// lets POSCHI ship the exporter before it ships the events.
const REPORT = (metric: Record<string, unknown> = {}) => ({
  schema_version: '1.0',
  report_type: 'weekly_poschi_intelligence_input',
  report_id: 'rep_2026_09_13',
  generated_at: '2026-09-13T02:00:00.000Z',
  period: { from: '2026-09-06', to: '2026-09-13', timezone: 'Europe/London' },
  privacy_level: 'aggregate_only',
  source_system: 'poschi',
  metrics: [{
    resource: 'provider_signup_funnel',
    metric_definition: 'Stylists who began signup in the window and how far each got.',
    sample_size: 1432,
    validity: 'usable',
    overall: { signup_completion_rate: 0.42 },
    comparison: { previous_period_signup_completion_rate: 0.51 },
    data_quality: { missing_data_notes: [], tracking_notes: [], privacy_level: 'aggregate_only' },
    ...metric,
  }],
})

const stage = (over: Record<string, unknown> = {}) => ({
  id: 'signup_started', name: 'Signup started', reached: 1432, instrumented: true,
  event: 'provider_signup_started', ...over,
})

const page = (over: Record<string, unknown> = {}) => ({
  path: '/client/stylist/:id', name: 'Stylist profile', visits: 52840,
  exits: 12904, median_dwell_ms: 41000, click_through_rate: 0.17, ...over,
})

const check = (metric: Record<string, unknown>) => checkReportInput(REPORT(metric))
const rejectionsOf = (c: ReturnType<typeof checkReportInput>) => (c.ok ? [] : c.rejections)
const metricOf = (c: ReturnType<typeof checkReportInput>) => (c.ok ? c.report.metrics[0]! : null)

// ── Stages ───────────────────────────────────────────────────────────────────

describe('funnel stages', () => {
  it('accepts an ordered funnel and keeps it in order', () => {
    const c = check({
      stages: [
        stage({ id: 'signup_started', reached: 1432 }),
        stage({ id: 'email_submitted', name: 'Email submitted', reached: 1100 }),
        stage({ id: 'account_created', name: 'Account created', reached: 604 }),
      ],
    })
    expect(c.ok, JSON.stringify(rejectionsOf(c))).toBe(true)
    expect(metricOf(c)!.stages.map((s) => s.id))
      .toEqual(['signup_started', 'email_submitted', 'account_created'])
  })

  // The substitution the whole structure exists to refuse.
  it('refuses a count on a stage nobody instrumented', () => {
    const c = check({ stages: [stage(), stage({ id: 'profile_basics', instrumented: false, reached: 0 })] })
    expect(c.ok).toBe(false)
    const r = rejectionsOf(c).find((x) => x.path.endsWith('.reached'))!
    expect(r).toBeTruthy()
    expect(r.detail).toMatch(/nobody looking/)
  })

  it('refuses it whatever the number is, not only zero', () => {
    const c = check({ stages: [stage({ id: 'x', instrumented: false, reached: 940 })] })
    expect(c.ok).toBe(false)
  })

  // The mirror of the rule above: a stage claiming to emit must produce the
  // number, or "instrumented" is a promise with nothing behind it.
  it('refuses an instrumented stage with no count', () => {
    const c = check({ stages: [stage({ reached: null })] })
    expect(c.ok).toBe(false)
    expect(rejectionsOf(c)[0]!.detail).toMatch(/must report how many reached it/)
  })

  it('keeps an uninstrumented stage rather than dropping it', () => {
    const c = check({
      stages: [
        stage(),
        { id: 'profile_basics', name: 'Name and photo entered', instrumented: false, note: 'No event fires here.' },
      ],
    })
    expect(c.ok, JSON.stringify(rejectionsOf(c))).toBe(true)
    const blind = metricOf(c)!.stages[1]!
    expect(blind.reached).toBeNull()
    expect(blind.instrumented).toBe(false)
    // Omitting it would make it invisible; declaring it blind makes it the
    // report's finding.
    expect(blind.note).toMatch(/No event fires/)
  })

  it('reports no event name for a stage that emits nothing', () => {
    const c = check({
      stages: [stage({ id: 'x', instrumented: false, reached: null, event: 'provider_did_something' })],
    })
    expect(c.ok, JSON.stringify(rejectionsOf(c))).toBe(true)
    expect(metricOf(c)!.stages[0]!.event).toBeNull()
  })

  it('treats a missing `instrumented` as not instrumented', () => {
    const c = check({ stages: [{ id: 'x', name: 'X' }] })
    expect(c.ok, JSON.stringify(rejectionsOf(c))).toBe(true)
    expect(metricOf(c)!.stages[0]!.instrumented).toBe(false)
  })

  it('requires a stage id, since a stage is addressed by it', () => {
    const c = check({ stages: [stage({ id: '' })] })
    expect(c.ok).toBe(false)
    expect(rejectionsOf(c)[0]!.path).toMatch(/stages\[0\]\.id$/)
  })

  it('falls back to the id when a stage has no name', () => {
    const c = check({ stages: [stage({ name: undefined })] })
    expect(metricOf(c)!.stages[0]!.name).toBe('signup_started')
  })

  it('refuses a stage list long enough to be records', () => {
    const many = Array.from({ length: MAX_STAGES_PER_METRIC + 1 }, (_, i) => stage({ id: `s${i}` }))
    const c = check({ stages: many })
    expect(c.ok).toBe(false)
    expect(rejectionsOf(c)[0]!.code).toBe('too_many_records')
  })

  it('reports a metric with no stages as having none, not as broken', () => {
    const c = check({})
    expect(c.ok, JSON.stringify(rejectionsOf(c))).toBe(true)
    expect(metricOf(c)!.stages).toEqual([])
  })
})

// ── Pages ────────────────────────────────────────────────────────────────────

describe('page engagement', () => {
  it('accepts route patterns and normalises the counts', () => {
    const c = check({
      resource: 'page_engagement',
      stall_definition: 'Over 90 seconds on the route with no click, keypress or navigation.',
      pages: [page({ stalls: 3180 })],
    })
    expect(c.ok, JSON.stringify(rejectionsOf(c))).toBe(true)
    const p = metricOf(c)!.pages[0]!
    expect(p.path).toBe('/client/stylist/:id')
    expect(p.visits).toBe(52840)
    expect(p.medianDwellMs).toBe(41000)
    expect(p.clickThroughRate).toBeCloseTo(0.17)
  })

  it('refuses a path naming one record', () => {
    for (const path of [
      '/client/stylist/7f3a91b2c4d5',
      '/client/stylist/550e8400-e29b-41d4-a716-446655440000',
      '/booking/40381',
    ]) {
      const c = check({ pages: [page({ path })] })
      expect(c.ok, path).toBe(false)
      expect(rejectionsOf(c)[0]!.code, path).toBe('personal_field')
      expect(rejectionsOf(c)[0]!.detail, path).toMatch(/names one record/)
    }
  })

  it('accepts every parameter spelling a router might use', () => {
    for (const path of ['/client/stylist/:id', '/client/stylist/{id}', '/client/stylist/[id]']) {
      const c = check({ pages: [page({ path })] })
      expect(c.ok, path).toBe(true)
    }
  })

  // A stall count with no threshold behind it means whatever the reader
  // assumes — the same failure `metric_definition` already exists to close.
  it('requires a stall definition once any page reports a stall', () => {
    const c = check({ pages: [page({ stalls: 3180 })] })
    expect(c.ok).toBe(false)
    expect(rejectionsOf(c)[0]!.path).toMatch(/stall_definition$/)
  })

  it('does not require one when nobody reports a stall', () => {
    const c = check({ pages: [page()] })
    expect(c.ok, JSON.stringify(rejectionsOf(c))).toBe(true)
    expect(metricOf(c)!.stallDefinition).toBeNull()
  })

  // Same rule as a stage: not measured is not zero.
  it('leaves an unmeasured count null rather than zeroing it', () => {
    const c = check({ pages: [page({ visits: undefined, exits: null, click_through_rate: undefined })] })
    const p = metricOf(c)!.pages[0]!
    expect(p.visits).toBeNull()
    expect(p.exits).toBeNull()
    expect(p.clickThroughRate).toBeNull()
  })

  it('refuses a rate outside 0..1 rather than clamping it into range', () => {
    const c = check({ pages: [page({ click_through_rate: 17 })] })
    expect(metricOf(c)!.pages[0]!.clickThroughRate).toBeNull()
  })

  it('refuses a negative count rather than reading it as a measurement', () => {
    const c = check({ pages: [page({ visits: -4 })] })
    expect(metricOf(c)!.pages[0]!.visits).toBeNull()
  })

  it('requires a path, since the row is about a surface', () => {
    const c = check({ pages: [page({ path: '' })] })
    expect(c.ok).toBe(false)
    expect(rejectionsOf(c)[0]!.path).toMatch(/pages\[0\]\.path$/)
  })

  it('refuses a page list long enough to be records', () => {
    const many = Array.from({ length: MAX_PAGES_PER_METRIC + 1 }, (_, i) => page({ path: `/p${i}/x` }))
    const c = check({ pages: many })
    expect(c.ok).toBe(false)
    expect(rejectionsOf(c)[0]!.code).toBe('too_many_records')
  })
})

// ── The identifier test on its own ───────────────────────────────────────────

describe('looksLikeIdentifierSegment', () => {
  it('passes names through', () => {
    for (const s of ['client', 'stylist', 'booking', 'sign-up', 'my-account', 'v2', 'page2']) {
      expect(looksLikeIdentifierSegment(s), s).toBe(false)
    }
  })

  it('catches the shapes an id actually takes', () => {
    for (const s of [
      '550e8400-e29b-41d4-a716-446655440000',
      '7f3a91b2c4d5',
      '40381',
      '2026091300412',
    ]) {
      expect(looksLikeIdentifierSegment(s), s).toBe(true)
    }
  })

  it('leaves a route parameter alone', () => {
    for (const s of [':id', '{bookingId}', '[slug]']) {
      expect(looksLikeIdentifierSegment(s), s).toBe(false)
    }
  })

  it('says nothing about an empty segment', () => {
    // Leading and trailing slashes split into these; they are not identifiers.
    expect(looksLikeIdentifierSegment('')).toBe(false)
  })
})
