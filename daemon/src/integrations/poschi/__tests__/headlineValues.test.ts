// Finding the figure a metric is about, when the exporter names its keys.
//
// The bug this pins shipped in every report FlowAgent had ever produced. Value
// lookup matched key names EXACTLY against a list of ten plain words — `rate`,
// `value`, `count` — and fell back to "a lone number" when none hit. A real
// export names its keys `activation_rate`, `providers_created`,
// `providers_activated`, and five more. Nothing matched, seven numbers is not
// one number, and the answer was null.
//
// Null is not a small wrong answer here. Four separate things open by demanding
// those two figures:
//
//   the headline               -> "not stated, with nothing to compare it to"
//   cohortComparisonOf         -> returns null, so a cross-cohort comparison is
//                                 never detected and composition reads
//                                 "cannot be assessed" beside segments that
//                                 plainly say `cohort: previous_30_days`
//   noiseCheck                 -> "no variation estimate is available"
//   trendOf                    -> "unknown"
//
// One null, four symptoms, no error logged anywhere, and a report that looked
// like a considered refusal to conclude rather than a parser that found nothing.
//
// The fix reads the correspondence the sender already wrote: a comparison key
// named `previous_period_no_show_rate` says which `overall` figure it is the
// baseline of. That matters most where `overall` holds two rates — picking by
// substring would take `cancellation_rate` half the time, which is a different
// measurement under the same headline.

import { describe, it, expect } from 'vitest'
import { headlineValues, baselineStem, numericValue, formatValue, trendOf } from '../analysis.js'
import { cohortComparisonOf, noiseCheck } from '../decisions/explanations.js'

/** The five metric shapes as they actually arrive, keys verbatim. */
const REAL = {
  provider_activation: {
    overall: {
      activation_rate: 0.4686, providers_created: 1432, providers_activated: 671,
      first_booking_rate: 0.2381, providers_with_first_booking: 341,
      median_hours_to_activation: 22.4, median_days_to_first_booking: 8.1,
    },
    comparison: { change_percentage_points: -12.61, previous_period_activation_rate: 0.5947 },
    segments: [
      { cohort: 'last_30_days', rate: 0.4686, n: 1432 },
      { cohort: 'previous_30_days', rate: 0.5947, n: 1368 },
    ],
    expect: { current: 0.4686, previous: 0.5947, key: 'activation_rate' },
  },
  booking_funnel: {
    overall: {
      provider_profile_viewed: 52840, booking_completed: 7402,
      payment_completed: 5110, view_to_booking_rate: 0.1401,
    },
    comparison: { change_percentage_points: -0.12, previous_period_view_to_booking_rate: 0.1413 },
    segments: [],
    expect: { current: 0.1401, previous: 0.1413, key: 'view_to_booking_rate' },
  },
  // Two rates in `overall`. The comparison names which one is the headline.
  cancellations_and_no_shows: {
    overall: {
      scheduled_appointments: 10892, completed_appointments: 9221,
      cancelled_appointments: 985, no_show_appointments: 686,
      cancellation_rate: 0.0904, no_show_rate: 0.063,
    },
    comparison: { change_percentage_points: 0.71, previous_period_no_show_rate: 0.0559 },
    segments: [],
    expect: { current: 0.063, previous: 0.0559, key: 'no_show_rate' },
  },
  // Three retention windows. Same problem, same answer.
  provider_retention: {
    overall: {
      providers_started: 12174, active_after_30_days: 7538, retention_30_day: 0.6192,
      active_after_60_days: 6402, retention_60_day: 0.5259,
      active_after_90_days: 5688, retention_90_day: 0.4672,
    },
    comparison: { change_percentage_points: -1.44, previous_period_retention_30_day: 0.6336 },
    segments: [],
    expect: { current: 0.6192, previous: 0.6336, key: 'retention_30_day' },
  },
  // Two valid pairs: an error rate and a latency. The explicit `previous_period_`
  // form is the one the sender committed to.
  product_health: {
    overall: {
      sessions: 41260, total_errors: 1372, affected_sessions: 902,
      error_rate: 0.0333, median_api_latency_ms: 241, p95_api_latency_ms: 884,
    },
    comparison: {
      change_percentage_points: 0.58, previous_period_error_rate: 0.0275,
      previous_p95_api_latency_ms: 812, p95_api_latency_change_ms: 72,
    },
    segments: [],
    expect: { current: 0.0333, previous: 0.0275, key: 'error_rate' },
  },
} as const

const metricOf = (k: keyof typeof REAL) => {
  const m = REAL[k]
  return {
    resource: k, metricDefinition: 'x', sampleSize: 1000, validity: 'strong' as const,
    overall: m.overall as Record<string, unknown>,
    comparison: m.comparison as Record<string, unknown>,
    segments: m.segments as unknown as Array<Record<string, unknown>>,
    stages: [], pages: [], stallDefinition: null,
    dataQuality: { missingDataNotes: [], trackingNotes: [], privacyLevel: 'aggregate_only' },
  }
}

describe('headlineValues, on the payloads that actually arrive', () => {
  for (const key of Object.keys(REAL) as Array<keyof typeof REAL>) {
    it(`reads ${key} rather than reporting it as absent`, () => {
      const got = headlineValues(metricOf(key))
      expect(got.current, 'current').toBe(REAL[key].expect.current)
      expect(got.previous, 'previous').toBe(REAL[key].expect.previous)
      expect(got.key).toBe(REAL[key].expect.key)
      expect(got.basis).toBe('paired')
    })
  }

  // The regression in one line: this is what every report said.
  it('renders a value rather than "not stated" for every one of them', () => {
    for (const key of Object.keys(REAL) as Array<keyof typeof REAL>) {
      const { current, previous } = headlineValues(metricOf(key))
      expect(formatValue(current), `${key} current`).not.toBe('not stated')
      expect(formatValue(previous), `${key} baseline`).not.toBe('not stated')
      expect(trendOf(current, previous), `${key} trend`).not.toBe('unknown')
    }
  })

  // The case a substring rule gets wrong half the time.
  it('takes the rate the comparison named, not the other rate beside it', () => {
    const got = headlineValues(metricOf('cancellations_and_no_shows'))
    expect(got.current).toBe(0.063)
    expect(got.current).not.toBe(0.0904) // cancellation_rate
  })
})

describe('what it refuses to do', () => {
  it('never mistakes a delta for a baseline', () => {
    // `change_percentage_points` is in every comparison bag and is not a level.
    for (const key of Object.keys(REAL) as Array<keyof typeof REAL>) {
      const got = headlineValues(metricOf(key))
      const delta = (REAL[key].comparison as Record<string, number>).change_percentage_points
      expect(got.previous, key).not.toBe(delta)
    }
  })

  it('returns nothing when two pairs are equally good', () => {
    const got = headlineValues({
      overall: { alpha_rate: 0.4, beta_rate: 0.9 },
      comparison: { previous_period_alpha_rate: 0.5, previous_period_beta_rate: 0.8 },
    })
    expect(got.basis).toBe('ambiguous')
    expect(got.current).toBeNull()
    expect(got.previous).toBeNull()
  })

  it('still says nothing when the sender said nothing', () => {
    const got = headlineValues({ overall: { a: 1, b: 2 }, comparison: { c: 3, d: 4 } })
    expect(got.current).toBeNull()
    expect(got.previous).toBeNull()
    expect(got.basis).toBe('none')
  })

  it('leaves the plain-named case exactly as it was', () => {
    const got = headlineValues({ overall: { rate: 0.4 }, comparison: { rate: 0.3 } })
    expect(got).toEqual({ current: 0.4, previous: 0.3, key: null, basis: 'named' })
  })

  it('keeps reading a lone number when there is only one', () => {
    const got = headlineValues({ overall: { whatever: 0.4 }, comparison: { whatever: 0.3 } })
    expect(got.current).toBe(0.4)
    expect(got.basis).toBe('lone')
  })
})

describe('baselineStem', () => {
  it('recognises the forms an exporter uses', () => {
    expect(baselineStem('previous_period_activation_rate')).toBe('activation_rate')
    expect(baselineStem('prior_period_x')).toBe('x')
    expect(baselineStem('previous_error_rate')).toBe('error_rate')
    expect(baselineStem('rate_baseline')).toBe('rate')
  })
  it('does not treat an ordinary key as a baseline', () => {
    expect(baselineStem('activation_rate')).toBeNull()
    expect(baselineStem('change_percentage_points')).toBeNull()
    expect(baselineStem('previous_')).toBeNull()
  })
})

// ── The three that went dark with it ─────────────────────────────────────────

describe('what the fix switches back on', () => {
  it('detects the cross-cohort comparison the segments were describing all along', () => {
    const cc = cohortComparisonOf(metricOf('provider_activation'))
    expect(cc).not.toBeNull()
    expect(cc!.key).toBe('cohort')
    expect(cc!.currentLabel).toBe('last_30_days')
    expect(cc!.previousLabel).toBe('previous_30_days')
    // The sizes matter: this is what makes the variation estimate possible.
    expect(cc!.currentN).toBe(1432)
    expect(cc!.previousN).toBe(1368)
  })

  it('can estimate ordinary variation instead of declining to', () => {
    const n = noiseCheck(metricOf('provider_activation'))
    expect(n.reason).not.toMatch(/no variation estimate is available/i)
    expect(n.multiple).not.toBeNull()
    // A 12.6 point move on ~1400 per side is far outside ordinary variation.
    expect(n.liveness).toBe('ruled_out')
  })

  it('states a trend rather than unknown', () => {
    const { current, previous } = headlineValues(metricOf('provider_activation'))
    expect(trendOf(current, previous)).toBe('down')
  })
})

describe('numericValue is left alone, because segments still need it', () => {
  it('reads a segment written the plain way', () => {
    expect(numericValue({ cohort: 'last_30_days', rate: 0.4686, n: 1432 })).toBe(0.4686)
  })
})
