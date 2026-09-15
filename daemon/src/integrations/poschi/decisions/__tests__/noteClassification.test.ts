// What a data-quality note is actually saying.
//
// `tracking_notes` carries four different kinds of statement and the engine read
// all of them as one: "the sender reported a tracking change". That made the
// measurement branch live on every metric of every report, which put "confirm
// the event definition did not change" at the top of all five sections — the
// same sentence five times, as the only thing the report had to say.
//
// It was also untrue. "Profile views are a superset of visitors who intended to
// book" is a standing property of the metric. It was true last quarter and it
// will be true next quarter. It cannot be why a number moved this week, and
// offering it as a candidate explanation invents a cause.
//
// Every note below is real text taken from reports already uploaded to
// FlowAgent, which is the point: these are the strings the classifier has to get
// right, not ones invented to suit it.

import { describe, it, expect } from 'vitest'
import { classifyNote, baseExplanations } from '../explanations.js'
import type { PoschiMetricInput } from '../../ingest/schema.js'

const metric = (over: Partial<PoschiMetricInput> = {}): PoschiMetricInput => ({
  resource: 'provider_activation',
  metricDefinition: 'x',
  sampleSize: 1432,
  validity: 'strong',
  overall: { activation_rate: 0.4686 },
  comparison: { previous_period_activation_rate: 0.5947 },
  segments: [],
  dataQuality: { missingDataNotes: [], trackingNotes: [], privacyLevel: 'aggregate_only' },
  ...over,
} as PoschiMetricInput)

const withNotes = (tracking: string[], missing: string[] = []) =>
  metric({ dataQuality: { trackingNotes: tracking, missingDataNotes: missing, privacyLevel: 'aggregate_only' } } as any)

const branch = (m: PoschiMetricInput, kind: string) =>
  baseExplanations(m).find((e) => e.kind === kind)!

describe('an asserted instrumentation change', () => {
  // The only kind that may make the measurement branch live.
  for (const note of [
    'Activation event added 2026-07-01.',
    'Availability publish events were standardized on 2026-08-15.',
    'The signup event was renamed during the window.',
    'Client-side error tracking was deployed on 2026-08-02.',
  ]) {
    it(`recognises: ${note}`, () => {
      expect(classifyNote(note)).toBe('instrumentation_changed')
    })
  }

  it('makes the measurement branch live, and says which note did it', () => {
    const e = branch(withNotes(['Activation event added 2026-07-01.']), 'measurement')
    expect(e.liveness).toBe('live')
    expect(e.reason).toContain('reported an instrumentation change')
    expect(e.reason).toContain('Activation event added 2026-07-01.')
  })
})

describe('a hedged note is a caution, not a report of something that happened', () => {
  for (const note of [
    'A change in client-side instrumentation can affect error-rate comparisons.',
    'Error increase may reflect traffic increase, instrumentation changes, or a product regression.',
    'Errors are client-side reports only. Changes in tracking coverage can affect rate comparisons.',
  ]) {
    it(`does not call it a change: ${note.slice(0, 52)}…`, () => {
      expect(classifyNote(note)).not.toBe('instrumentation_changed')
    })
  }

  it('leaves the measurement branch undetermined', () => {
    const e = branch(withNotes(['A change in client-side instrumentation can affect error-rate comparisons.']), 'measurement')
    expect(e.liveness).toBe('undetermined')
  })
})

describe('a comparison-design note belongs to composition, not measurement', () => {
  // The exact note that was being rendered as "the instrumentation changed".
  const note = 'The two rates compare separate signup cohorts rather than repeated measurement of the same providers.'

  it('classifies it as comparison design', () => {
    expect(classifyNote(note)).toBe('comparison_design')
  })

  it('makes composition live and names the sender as the source', () => {
    const e = branch(withNotes([note]), 'composition')
    expect(e.liveness).toBe('live')
    expect(e.reason).toContain('The sender described the comparison itself')
    expect(e.reason).toContain('not in what they did')
  })

  it('does not also make measurement live off the same sentence', () => {
    expect(branch(withNotes([note]), 'measurement').liveness).toBe('undetermined')
  })
})

describe('a standing limitation is recorded, not offered as a cause', () => {
  for (const note of [
    'Profile views are a superset of visitors who intended to book.',
    'A no-show must be marked by the provider, so this undercounts by however many go unrecorded.',
    'Retention uses measurable Poschi activity and may not capture provider work completed outside the platform.',
    'Payment completion is reported only for bookings requiring online payment.',
    'Errors are grouped and redacted before reporting.',
  ]) {
    it(`does not treat it as a change: ${note.slice(0, 48)}…`, () => {
      expect(classifyNote(note)).not.toBe('instrumentation_changed')
      expect(branch(withNotes([note]), 'measurement').liveness).toBe('undetermined')
    })
  }

  it('says what the note actually was, rather than reporting silence', () => {
    const note = 'A no-show must be marked by the provider, so this undercounts by however many go unrecorded.'
    const e = branch(withNotes([note]), 'measurement')
    expect(e.reason).toContain('standing limitation')
    expect(e.reason).toContain(note)
    expect(e.reason).toContain('rather than something that happened during this window')
  })
})

describe('an absent measurement', () => {
  for (const note of [
    'Availability viewed and booking started are absent because neither stage emits an event.',
    'availability_viewed and booking_started are absent, not zero: neither step emits an event.',
    'Acquisition channel is unavailable for 8 percent of new provider accounts.',
    'affected_sessions is unavailable: error_log carries no session identifier.',
  ]) {
    it(`is data unavailable, not a change: ${note.slice(0, 46)}…`, () => {
      expect(classifyNote(note)).toBe('data_unavailable')
    })
  }
})

describe('the regression, stated directly', () => {
  // Every metric in every uploaded report carried at least one tracking note,
  // so measurement was live on all of them, so every section led with the same
  // diagnostic.
  it('does not make measurement live merely because notes exist', () => {
    const m = withNotes(
      [
        'The two rates compare separate signup cohorts rather than repeated measurement of the same providers.',
        'Activation data is observational and cannot establish why a provider did or did not activate.',
      ],
      ['Bookings arranged outside the app are not counted.'],
    )
    expect(branch(m, 'measurement').liveness).toBe('undetermined')
  })

  it('still makes it live when a real change is among several notes', () => {
    const m = withNotes([
      'Profile views are a superset of visitors who intended to book.',
      'Activation event added 2026-07-01.',
    ])
    const e = branch(m, 'measurement')
    expect(e.liveness).toBe('live')
    expect(e.reason).toContain('Activation event added 2026-07-01.')
  })

  it('reads every note, not just the first one', () => {
    const m = withNotes([
      'Errors are grouped and redacted before reporting.',
      'Payment completion is reported only for bookings requiring online payment.',
      'Availability publish events were standardized on 2026-08-15.',
    ])
    expect(branch(m, 'measurement').reason).toContain('standardized on 2026-08-15')
  })
})
