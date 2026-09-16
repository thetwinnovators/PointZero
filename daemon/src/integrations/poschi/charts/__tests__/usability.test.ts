// The usability reading: what it says, and what it refuses to say.
//
// Every test here is about the same rule from a different angle. A step nobody
// instrumented and a step nobody reached render identically once either becomes
// a zero, and they mean opposite things — one says the product is broken there,
// the other says nobody is watching. The reading has to keep them apart all the
// way to the page.

import { describe, it, expect } from 'vitest'
import { usabilityFor } from '../usability.js'
import type { PoschiMetricInput, PoschiReportInput } from '../../ingest/schema.js'

const stage = (over: Partial<PoschiMetricInput['stages'][number]> = {}) => ({
  id: 'x', name: 'X', reached: 100, instrumented: true, event: 'x', note: '', ...over,
})

const page = (over: Partial<PoschiMetricInput['pages'][number]> = {}) => ({
  path: '/x', name: 'X', visits: 1000, exits: 100, stalls: 50,
  medianDwellMs: 4000, clickThroughRate: 0.2, note: '', ...over,
})

const metric = (over: Partial<PoschiMetricInput> = {}): PoschiMetricInput => ({
  resource: 'booking_funnel', metricDefinition: 'Booking funnel', sampleSize: 1000,
  validity: 'usable', overall: {}, comparison: {}, segments: [],
  stages: [], pages: [], stallDefinition: null,
  dataQuality: { missingDataNotes: [], trackingNotes: [], privacyLevel: 'aggregate_only' },
  ...over,
})

const report = (metrics: PoschiMetricInput[]): PoschiReportInput => ({
  schemaVersion: '1', reportType: 'weekly', reportId: 'r1', generatedAt: '2026-09-14T00:00:00.000Z',
  period: { from: '2026-09-07', to: '2026-09-13', timezone: 'Europe/London' },
  metrics,
} as PoschiReportInput)

describe('a step nobody instrumented', () => {
  it('stays null, and never becomes a zero', () => {
    const [u] = usabilityFor(report([metric({
      stages: [
        stage({ id: 'a', reached: 500 }),
        stage({ id: 'b', reached: null, instrumented: false, event: null }),
        stage({ id: 'c', reached: 300 }),
      ],
    })]))
    expect(u!.steps[1]!.reached).toBeNull()
    expect(u!.steps[1]!.instrumented).toBe(false)
    expect(u!.steps[1]!.shareOfEntry).toBeNull()
  })

  it('stops a drop being computed across it', () => {
    const [u] = usabilityFor(report([metric({
      stages: [
        stage({ id: 'a', reached: 500 }),
        stage({ id: 'b', reached: null, instrumented: false, event: null }),
        stage({ id: 'c', reached: 300 }),
      ],
    })]))
    // 500 to 300 is a 40% drop, and it is not offered: what happened in
    // between is unobserved, so attributing the loss to either side is a claim
    // about the instrumentation dressed as one about the users.
    expect(u!.steps[2]!.dropFromPrevious).toBeNull()
    expect(u!.steps[2]!.afterBlind).toBe(true)
    expect(u!.reading.drops).toHaveLength(0)
    expect(u!.hasBlindSpot).toBe(true)
  })

  it('still yields drops for the parts either side of it', () => {
    const [u] = usabilityFor(report([metric({
      stages: [
        stage({ id: 'a', reached: 1000 }),
        stage({ id: 'b', reached: 800 }),
        stage({ id: 'c', reached: null, instrumented: false, event: null }),
        stage({ id: 'd', reached: 400 }),
        stage({ id: 'e', reached: 300 }),
      ],
    })]))
    expect(u!.reading.drops.map((d) => d.fromId)).toEqual(['a', 'd'])
    expect(u!.steps[1]!.dropFromPrevious).toEqual({ lost: 200, rate: 0.2 })
  })

  it('shares against the first step anyone can see, not the first step', () => {
    const [u] = usabilityFor(report([metric({
      stages: [
        stage({ id: 'a', reached: null, instrumented: false, event: null }),
        stage({ id: 'b', reached: 400 }),
        stage({ id: 'c', reached: 200 }),
      ],
    })]))
    expect(u!.steps[1]!.shareOfEntry).toBe(1)
    expect(u!.steps[2]!.shareOfEntry).toBe(0.5)
  })
})

describe('surfaces', () => {
  it('derives the exit rate rather than trusting one', () => {
    const [u] = usabilityFor(report([metric({ pages: [page({ visits: 1000, exits: 250 })] })]))
    expect(u!.surfaces[0]!.exitRate).toBe(0.25)
  })

  it('leaves a rate null when its denominator is missing', () => {
    const [u] = usabilityFor(report([metric({ pages: [page({ visits: null, exits: 250 })] })]))
    expect(u!.surfaces[0]!.exitRate).toBeNull()
  })

  // "Stalled" against no threshold means whatever the reader assumes, so the
  // count is withheld rather than shown under a number nobody stated.
  it('withholds stalls entirely when no threshold was supplied', () => {
    const [u] = usabilityFor(report([metric({ stallDefinition: null, pages: [page({ stalls: 90 })] })]))
    expect(u!.surfaces[0]!.stalls).toBeNull()
    expect(u!.surfaces[0]!.stallRate).toBeNull()
  })

  it('reports stalls once a threshold exists', () => {
    const [u] = usabilityFor(report([metric({
      stallDefinition: 'over 90 seconds without acting', pages: [page({ visits: 1000, stalls: 90 })],
    })]))
    expect(u!.surfaces[0]!.stallRate).toBe(0.09)
  })
})

describe('what gets a section at all', () => {
  it('skips a metric with neither stages nor pages', () => {
    expect(usabilityFor(report([metric()]))).toHaveLength(0)
  })

  it('includes one with only surfaces', () => {
    expect(usabilityFor(report([metric({ pages: [page()] })]))).toHaveLength(1)
  })
})
