// The five candidate explanations for an observational movement, and which of
// them the data leaves open. Composition is the one the report has been
// missing: provider_activation ships two cohorts and the analysis read only
// how many there were.

import { describe, it, expect } from 'vitest'
import { cohortComparisonOf, DISCRIMINATOR_KEYS } from '../explanations.js'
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
