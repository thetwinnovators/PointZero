// The five candidate explanations for an observational movement, and which of
// them the data leaves open. Composition is the one the report has been
// missing: provider_activation ships two cohorts and the analysis read only
// how many there were.

import { describe, it, expect } from 'vitest'
import {
  cohortComparisonOf, DISCRIMINATOR_KEYS, standardErrorOfDifference, noiseCheck,
  baseExplanations, EXPLANATION_ORDER,
} from '../explanations.js'
import { METRIC } from './fixtures.js'

describe('cohort comparison detection', () => {
  it('recognises a comparison between two different cohorts', () => {
    const cc = cohortComparisonOf(METRIC())
    expect(cc).not.toBeNull()
    expect(cc!.key).toBe('cohort')
    expect(cc!.currentLabel).toBe('last_30_days')
    expect(cc!.previousLabel).toBe('previous_30_days')
    expect(cc!.currentN).toBe(318)
    expect(cc!.previousN).toBe(294)
  })

  it('returns null when there are no segments', () => {
    expect(cohortComparisonOf(METRIC({ segments: [] }))).toBeNull()
  })

  // Guessing at an unrecognised key risks reading a same-population comparison
  // as a cross-cohort one, which would put a false default explanation at the
  // top of the section.
  it('returns null for a discriminator key outside the closed list', () => {
    const m = METRIC({
      segments: [
        { region: 'uk', rate: 0.42, n: 318 },
        { region: 'ie', rate: 0.61, n: 294 },
      ],
    })
    expect(cohortComparisonOf(m)).toBeNull()
    expect(DISCRIMINATOR_KEYS).not.toContain('region')
  })

  it('returns null when the segment values do not match overall and comparison', () => {
    const m = METRIC({
      segments: [
        { cohort: 'last_30_days', rate: 0.11, n: 318 },
        { cohort: 'previous_30_days', rate: 0.12, n: 294 },
      ],
    })
    expect(cohortComparisonOf(m)).toBeNull()
  })

  it('reads a sample size of null when a segment does not state one', () => {
    const m = METRIC({
      segments: [
        { cohort: 'last_30_days', rate: 0.42 },
        { cohort: 'previous_30_days', rate: 0.61, n: 294 },
      ],
    })
    expect(cohortComparisonOf(m)!.currentN).toBeNull()
    expect(cohortComparisonOf(m)!.previousN).toBe(294)
  })
})

describe('the noise check', () => {
  it('computes the standard error of a difference of two proportions', () => {
    // sqrt(0.42*0.58/318 + 0.61*0.39/294) = 0.03969...
    expect(standardErrorOfDifference(0.42, 318, 0.61, 294)).toBeCloseTo(0.03969, 4)
  })

  it('returns null when a sample size is missing or zero', () => {
    expect(standardErrorOfDifference(0.42, 0, 0.61, 294)).toBeNull()
    expect(standardErrorOfDifference(0.42, null, 0.61, 294)).toBeNull()
  })

  it('returns null for a value that is not a proportion', () => {
    expect(standardErrorOfDifference(42, 318, 61, 294)).toBeNull()
  })

  it('handles the p=0 and p=1 edges without dividing by zero', () => {
    expect(standardErrorOfDifference(0, 100, 1, 100)).toBe(0)
  })

  // 0.19 against se 0.0397 is about 4.8x. Not ordinary variation.
  it('rules noise out for a movement large relative to the sample', () => {
    const r = noiseCheck(METRIC())
    expect(r.liveness).toBe('ruled_out')
    expect(r.multiple).toBeCloseTo(4.79, 1)
  })

  it('leaves noise live for a movement within ordinary variation', () => {
    const m = METRIC({
      overall: { rate: 0.42 }, comparison: { rate: 0.44 },
      segments: [
        { cohort: 'last_30_days', rate: 0.42, n: 318 },
        { cohort: 'previous_30_days', rate: 0.44, n: 294 },
      ],
    })
    expect(noiseCheck(m).liveness).toBe('live')
  })

  it('cannot assess a metric that is not a rate', () => {
    const m = METRIC({ overall: { count: 1240 }, comparison: { count: 1100 }, segments: [] })
    const r = noiseCheck(m)
    expect(r.liveness).toBe('undetermined')
    expect(r.multiple).toBeNull()
    expect(r.reason).toContain('not a rate')
  })

  it('cannot assess a metric with no comparable figure', () => {
    const m = METRIC({ comparison: {}, segments: [] })
    expect(noiseCheck(m).liveness).toBe('undetermined')
  })

  it('falls back to the metric sample size when segments carry none', () => {
    const m = METRIC({ segments: [], sampleSize: 318 })
    expect(noiseCheck(m).liveness).toBe('ruled_out')
  })
})

describe('assembling the five explanations', () => {
  it('always returns all five, in a fixed order', () => {
    const e = baseExplanations(METRIC())
    expect(e.map((x) => x.kind)).toEqual([...EXPLANATION_ORDER])
  })

  it('makes composition the default when the comparison is cross-cohort', () => {
    const composition = baseExplanations(METRIC()).find((e) => e.kind === 'composition')!
    expect(composition.liveness).toBe('live')
    expect(composition.isDefault).toBe(true)
    expect(composition.reason).toContain('last_30_days')
  })

  it('leaves composition undetermined rather than absent when segments say nothing', () => {
    const composition = baseExplanations(METRIC({ segments: [] })).find((e) => e.kind === 'composition')!
    expect(composition.liveness).toBe('undetermined')
    expect(composition.isDefault).toBe(false)
  })

  it('keeps mechanism and external live always', () => {
    for (const m of [METRIC(), METRIC({ segments: [], comparison: {} })]) {
      const e = baseExplanations(m)
      expect(e.find((x) => x.kind === 'mechanism')!.liveness).toBe('live')
      expect(e.find((x) => x.kind === 'external')!.liveness).toBe('live')
    }
  })

  it('makes measurement live when the sender reported a tracking change', () => {
    const m = METRIC({
      dataQuality: { missingDataNotes: [], trackingNotes: ['Event renamed mid-period.'], privacyLevel: 'aggregate_only' },
    })
    expect(baseExplanations(m).find((e) => e.kind === 'measurement')!.liveness).toBe('live')
  })

  // Absence of a note is not evidence the instrumentation held still.
  it('leaves measurement undetermined when no tracking change was reported', () => {
    const measurement = baseExplanations(METRIC()).find((e) => e.kind === 'measurement')!
    expect(measurement.liveness).toBe('undetermined')
    expect(measurement.reason).toContain('not the same as none having happened')
  })

  // The property that keeps the report honest: a reader must be able to tell a
  // branch that was checked and excluded from one that was never checkable.
  it('rules out nothing but noise, ever', () => {
    const metrics = [
      METRIC(),
      METRIC({ segments: [] }),
      METRIC({ comparison: {} }),
      METRIC({ overall: { count: 5 }, comparison: { count: 9 }, segments: [] }),
      METRIC({ dataQuality: { missingDataNotes: ['x'], trackingNotes: ['y'], privacyLevel: 'aggregate_only' } }),
    ]
    for (const m of metrics) {
      for (const e of baseExplanations(m)) {
        if (e.liveness === 'ruled_out') expect(e.kind).toBe('noise')
      }
    }
  })

  it('gives every explanation a reason a reader can argue with', () => {
    for (const e of baseExplanations(METRIC())) {
      expect(e.reason.length).toBeGreaterThan(20)
    }
  })
})
