# Poschi Next-Best-Action Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn a Poschi metric movement into the decision it puts in front of the owner — the explanations that fit, the cheapest thing that separates them, and the actions under each — replacing two generic recommendation templates.

**Architecture:** Base liveness of five candidate explanations is computed from the report alone (`explanations.ts`). An owner-supplied context file (`context.ts`) may then sharpen or add liveness, never remove it. `decide.ts` assembles forks and ranks actions; `render.ts` produces section text shared by the markdown and PDF renderers. Decisions are computed once at draft time and carried on the report record, so both renderers stay pure.

**Tech Stack:** TypeScript (ESM, `.js` import specifiers), Vitest, pdf-lib. No new dependencies.

**Spec:** [`docs/superpowers/specs/2026-09-14-poschi-next-best-action-design.md`](../specs/2026-09-14-poschi-next-best-action-design.md)

**Context file schema:** 1.1, exactly as specified by
[`docs/poschi/poschi-context-prompt.md`](../../poschi/poschi-context-prompt.md).
The spec was written against a 1.0 draft that never shipped; §5 of it describes
the smaller shape. Where the two differ, the prompt wins — it is what Poschi's
Claude project actually produces.

---

## One correction to the spec

The spec's §7 example renders measurement as *"Not applicable: measurement — no tracking changes reported."* That contradicts invariant §9.3 (undetermined is not absent) and the codebase's existing stance that absence of a data-quality note is not evidence the data has none.

**This plan implements measurement-with-no-notes as `undetermined`, not `ruled_out`.** Only `noise` can ever be `ruled_out`, because only noise has an arithmetic basis for exclusion. Task 3 asserts that property directly.

---

## File structure

| File | Responsibility | Depends on |
|---|---|---|
| `src/integrations/poschi/decisions/explanations.ts` | The five explanations; base liveness from the report alone | `ingest/schema.js`, `analysis.js` (`numericValue`) |
| `src/integrations/poschi/decisions/context.ts` | Context file types, shape check, PII gate, load, change merge | `pii.js` |
| `src/integrations/poschi/decisions/decide.ts` | Context sharpening, forks, actions, ranking, causal upgrade | both above |
| `src/integrations/poschi/decisions/render.ts` | Section lines + the strings the PII scan must see | `decide.js` |

Modified: `analysis.ts` (draft wiring, `recommendationsFrom` removed), `reports/types.ts` (`decisions` field), `reports/markdown.ts`, `reports/pdf.ts`, `reports/handoff.ts`, `core/agents/poschiIntelligenceAgent.ts`.

---

## Task 1: Cohort comparison detection

Composition is the explanation the current report misses entirely. It is live when the comparison is between two different cohorts, which is detectable from the segment structure.

**Files:**
- Create: `daemon/src/integrations/poschi/decisions/explanations.ts`
- Test: `daemon/src/integrations/poschi/decisions/__tests__/explanations.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// daemon/src/integrations/poschi/decisions/__tests__/explanations.test.ts
//
// The five candidate explanations for an observational movement, and which of
// them the data leaves open. Composition is the one the report has been
// missing: provider_activation ships two cohorts and the analysis read only
// how many there were.

import { describe, it, expect } from 'vitest'
import { cohortComparisonOf, DISCRIMINATOR_KEYS } from '../explanations.js'
import type { PoschiMetricInput } from '../../ingest/schema.js'

const METRIC = (over: Partial<PoschiMetricInput> = {}): PoschiMetricInput => ({
  resource: 'provider_activation',
  metricDefinition: 'Share of registering providers reaching a first booking.',
  sampleSize: 318,
  validity: 'usable',
  overall: { rate: 0.42 },
  comparison: { rate: 0.61 },
  segments: [
    { cohort: 'last_30_days', rate: 0.42, n: 318 },
    { cohort: 'previous_30_days', rate: 0.61, n: 294 },
  ],
  dataQuality: { missingDataNotes: [], trackingNotes: [], privacyLevel: 'aggregate_only' },
  ...over,
})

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
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
cd daemon && npx vitest run src/integrations/poschi/decisions/__tests__/explanations.test.ts
```

Expected: FAIL — `Failed to resolve import "../explanations.js"`.

- [ ] **Step 3: Write the minimal implementation**

```ts
// daemon/src/integrations/poschi/decisions/explanations.ts
//
// What could explain a movement, and which of those the data leaves open.
//
// ── Why these five and not a list of business causes ────────────────────────
//
// For any observational movement the candidate explanations are structural:
// the population changed, the thing changed, the measurement changed, nothing
// changed and this is ordinary variation, or something outside the system
// changed. Which are live follows from how the figures were gathered, so it is
// computable here without knowing anything about the business.
//
// ── Only noise can be ruled out ─────────────────────────────────────────────
//
// Noise has an arithmetic basis for exclusion: a movement large relative to
// what the sample could produce is not ordinary variation. Nothing else here
// has one. An explanation nobody can assess is `undetermined` and says so — it
// is never dropped, because a reader must be able to tell a branch that was
// checked and excluded from one that was never checkable.

import { numericValue } from '../analysis.js'
import type { PoschiMetricInput } from '../ingest/schema.js'

/** Closed list. An unrecognised key yields no comparison rather than a guess:
 *  reading a same-population comparison as cross-cohort would put a false
 *  default explanation at the top of the section. */
export const DISCRIMINATOR_KEYS: readonly string[] = ['cohort', 'period', 'window', 'segment'] as const

export interface CohortComparison {
  key: string
  currentLabel: string
  previousLabel: string
  /** Null when the segment states no size. Not zero. */
  currentN: number | null
  previousN: number | null
}

function segmentN(seg: Record<string, unknown>): number | null {
  const n = seg.n ?? seg.sampleSize ?? seg.sample_size
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}

/**
 * Whether this metric's comparison is between two different cohorts.
 *
 * The pattern: two segments carry different values under a recognised
 * discriminator key, and the metric's `overall` and `comparison` figures each
 * equal one of them. That means the "previous" figure describes a different
 * population, not the same one earlier.
 */
export function cohortComparisonOf(metric: PoschiMetricInput): CohortComparison | null {
  const segments = metric.segments ?? []
  if (segments.length < 2) return null

  const current = numericValue(metric.overall)
  const previous = numericValue(metric.comparison)
  if (current === null || previous === null) return null

  for (const key of DISCRIMINATOR_KEYS) {
    const labelled = segments.filter((s) => typeof s[key] === 'string')
    if (labelled.length < 2) continue

    const here = labelled.find((s) => numericValue(s) === current)
    const there = labelled.find((s) => numericValue(s) === previous)
    if (!here || !there || here === there) continue
    if (String(here[key]) === String(there[key])) continue

    return {
      key,
      currentLabel: String(here[key]),
      previousLabel: String(there[key]),
      currentN: segmentN(here),
      previousN: segmentN(there),
    }
  }
  return null
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
cd daemon && npx vitest run src/integrations/poschi/decisions/__tests__/explanations.test.ts
```

Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
git add daemon/src/integrations/poschi/decisions/
git commit -m "feat(poschi): detect when a comparison is between two different cohorts"
```

---

## Task 2: The noise check

The only explanation that can be ruled out, because it is the only one with an arithmetic basis.

**Files:**
- Modify: `daemon/src/integrations/poschi/decisions/explanations.ts`
- Test: `daemon/src/integrations/poschi/decisions/__tests__/explanations.test.ts`

- [ ] **Step 1: Write the failing test**

Append to the test file:

```ts
import { standardErrorOfDifference, noiseCheck } from '../explanations.js'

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
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
cd daemon && npx vitest run src/integrations/poschi/decisions/__tests__/explanations.test.ts
```

Expected: FAIL — `standardErrorOfDifference is not a function`.

- [ ] **Step 3: Write the minimal implementation**

Append to `explanations.ts`:

```ts
export type Liveness = 'live' | 'ruled_out' | 'undetermined'

/** Standard error of the difference of two proportions. Null when either side
 *  is not a proportion or carries no usable sample size — an answer that does
 *  not apply is worse than no answer. */
export function standardErrorOfDifference(
  p1: number | null, n1: number | null, p2: number | null, n2: number | null,
): number | null {
  if (p1 === null || p2 === null || n1 === null || n2 === null) return null
  if (!Number.isFinite(p1) || !Number.isFinite(p2)) return null
  if (p1 < 0 || p1 > 1 || p2 < 0 || p2 > 1) return null
  if (!(n1 > 0) || !(n2 > 0)) return null
  return Math.sqrt((p1 * (1 - p1)) / n1 + (p2 * (1 - p2)) / n2)
}

/** How many multiples of ordinary variation a move has to be before noise stops
 *  being a live explanation. A magnitude threshold, deliberately not a
 *  significance test — see the reporting note in `render.ts`. */
export const NOISE_MULTIPLE = 2

export interface NoiseCheck {
  liveness: Liveness
  /** The movement as a multiple of ordinary variation. Null when unassessable. */
  multiple: number | null
  reason: string
}

export function noiseCheck(metric: PoschiMetricInput): NoiseCheck {
  const current = numericValue(metric.overall)
  const previous = numericValue(metric.comparison)

  if (current === null || previous === null) {
    return {
      liveness: 'undetermined',
      multiple: null,
      reason: 'No comparable previous figure was supplied, so no variation estimate is available.',
    }
  }
  if (current < 0 || current > 1 || previous < 0 || previous > 1) {
    return {
      liveness: 'undetermined',
      multiple: null,
      reason: 'This is not a rate, so no variation estimate is available from the figures supplied.',
    }
  }

  const cc = cohortComparisonOf(metric)
  const n1 = cc?.currentN ?? (typeof metric.sampleSize === 'number' ? metric.sampleSize : null)
  const n2 = cc?.previousN ?? (typeof metric.sampleSize === 'number' ? metric.sampleSize : null)

  const se = standardErrorOfDifference(current, n1, previous, n2)
  if (se === null) {
    return {
      liveness: 'undetermined',
      multiple: null,
      reason: 'No sample size was supplied, so no variation estimate is available.',
    }
  }
  if (se === 0) {
    return {
      liveness: 'undetermined',
      multiple: null,
      reason: 'The figures leave no variation to estimate.',
    }
  }

  const multiple = Math.abs(current - previous) / se
  return multiple < NOISE_MULTIPLE
    ? {
        liveness: 'live',
        multiple,
        reason: `The movement is about ${multiple.toFixed(1)}x the variation ordinarily seen at this sample `
          + 'size, which is within what chance alone produces.',
      }
    : {
        liveness: 'ruled_out',
        multiple,
        reason: `The movement is about ${multiple.toFixed(1)}x the variation ordinarily seen at this sample size.`,
      }
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
cd daemon && npx vitest run src/integrations/poschi/decisions/__tests__/explanations.test.ts
```

Expected: PASS, 14 tests.

- [ ] **Step 5: Commit**

```bash
git add daemon/src/integrations/poschi/decisions/
git commit -m "feat(poschi): rule out noise on magnitude, and say when it cannot be assessed"
```

---

## Task 3: Assemble all five explanations

**Files:**
- Modify: `daemon/src/integrations/poschi/decisions/explanations.ts`
- Test: `daemon/src/integrations/poschi/decisions/__tests__/explanations.test.ts`

- [ ] **Step 1: Write the failing test**

Append to the test file:

```ts
import { baseExplanations, EXPLANATION_ORDER } from '../explanations.js'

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
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
cd daemon && npx vitest run src/integrations/poschi/decisions/__tests__/explanations.test.ts
```

Expected: FAIL — `baseExplanations is not a function`.

- [ ] **Step 3: Write the minimal implementation**

Append to `explanations.ts`:

```ts
export type ExplanationKind = 'composition' | 'mechanism' | 'measurement' | 'noise' | 'external'

/** Fixed order, so the section reads the same way every week. */
export const EXPLANATION_ORDER: readonly ExplanationKind[] = [
  'composition', 'mechanism', 'measurement', 'noise', 'external',
] as const

export const EXPLANATION_LABEL: Record<ExplanationKind, string> = {
  composition: 'The population changed, not the thing',
  mechanism: 'The thing genuinely got better or worse',
  measurement: 'The instrumentation changed',
  noise: 'Ordinary variation',
  external: 'Something outside Poschi changed',
}

export interface Explanation {
  kind: ExplanationKind
  liveness: Liveness
  /** Why it landed there, in a sentence somebody can argue with. */
  reason: string
  /** True only for an explanation the measurement design makes the leading one. */
  isDefault: boolean
}

/**
 * Base liveness, from the report alone.
 *
 * The context file may later sharpen one of these or add liveness to one. It
 * may never remove it — see `sharpen` in decide.ts and the superset test.
 */
export function baseExplanations(metric: PoschiMetricInput): Explanation[] {
  const cc = cohortComparisonOf(metric)
  const noise = noiseCheck(metric)
  const tracking = metric.dataQuality?.trackingNotes ?? []

  return [
    cc
      ? {
          kind: 'composition' as const,
          liveness: 'live' as const,
          reason: `The comparison is between "${cc.currentLabel}" and "${cc.previousLabel}" — two different `
            + 'groups, not the same one measured twice. A change in who arrived is on its own enough to '
            + 'produce this difference.',
          isDefault: true,
        }
      : {
          kind: 'composition' as const,
          liveness: 'undetermined' as const,
          reason: 'The report does not say whether the comparison is against the same population, so a change '
            + 'in who was measured cannot be ruled out.',
          isDefault: false,
        },
    {
      kind: 'mechanism',
      liveness: 'live',
      reason: 'Something about the product or the process may have changed.',
      isDefault: false,
    },
    tracking.length > 0
      ? {
          kind: 'measurement' as const,
          liveness: 'live' as const,
          reason: `The sender reported a tracking change: ${tracking[0]}`,
          isDefault: false,
        }
      : {
          kind: 'measurement' as const,
          liveness: 'undetermined' as const,
          reason: 'No instrumentation change was reported, which is not the same as none having happened.',
          isDefault: false,
        },
    { kind: 'noise', liveness: noise.liveness, reason: noise.reason, isDefault: false },
    {
      kind: 'external',
      liveness: 'live',
      reason: 'Seasonality, a competitor or a channel could produce this, and product data cannot see outside '
        + 'itself to check.',
      isDefault: false,
    },
  ]
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
cd daemon && npx vitest run src/integrations/poschi/decisions/__tests__/explanations.test.ts
```

Expected: PASS, 22 tests.

- [ ] **Step 5: Commit**

```bash
git add daemon/src/integrations/poschi/decisions/
git commit -m "feat(poschi): the five candidate explanations, with only noise ever excluded"
```

---

## Task 4: Context file types and shape check

The file is produced by Poschi's Claude project from
[`docs/poschi/poschi-context-prompt.md`](../../poschi/poschi-context-prompt.md),
which specifies **schema 1.1**. Several of its fields change what the engine is
allowed to conclude, and the ones that matter most are the ones that say how
sure the author was.

**Files:**
- Create: `daemon/src/integrations/poschi/decisions/context.ts`
- Test: `daemon/src/integrations/poschi/decisions/__tests__/context.test.ts`

- [ ] **Step 1: Write the shared fixtures**

Every test across `explanations`, `context`, `decide` and `render` needs the
same two shapes. One module, so a schema change breaks in one place instead of
four — and so no test can quietly keep asserting against a shape the loader no
longer reads.

```ts
// daemon/src/integrations/poschi/decisions/__tests__/fixtures.ts
//
// Shared test shapes for the decision engine.
//
// The context fixture is schema 1.1 and mirrors docs/poschi/poschi-context-prompt.md
// exactly. If the prompt changes shape, this file is where the tests find out.

import type { PoschiMetricInput, PoschiReportInput } from '../../ingest/schema.js'
import type { ContextLoad } from '../context.js'
import { checkPoschiContext } from '../context.js'

export const PERIOD = { from: '2026-09-06', to: '2026-09-13', timezone: 'Europe/London' }

/** The real shape from docs/poschi/poschi-intelligence-report.example.json:
 *  two cohorts, 0.42 against 0.61, 318 against 294. */
export const METRIC = (over: Partial<PoschiMetricInput> = {}): PoschiMetricInput => ({
  resource: 'provider_activation',
  metricDefinition: 'Share of registering providers reaching a first booking.',
  sampleSize: 318,
  validity: 'usable',
  overall: { rate: 0.42 },
  comparison: { rate: 0.61 },
  segments: [
    { cohort: 'last_30_days', rate: 0.42, n: 318 },
    { cohort: 'previous_30_days', rate: 0.61, n: 294 },
  ],
  dataQuality: { missingDataNotes: [], trackingNotes: [], privacyLevel: 'aggregate_only' },
  ...over,
})

export const REPORT = (metrics: PoschiMetricInput[] = [METRIC()]): PoschiReportInput => ({
  schemaVersion: '1.0', reportType: 'weekly_intelligence', reportId: 'w37',
  generatedAt: '2026-09-14T00:00:00.000Z', period: PERIOD,
  privacyLevel: 'aggregate_only', sourceSystem: 'poschi', metrics,
})

export const LEVER = (over: Record<string, unknown> = {}) => ({
  id: 'provider_onboarding_flow', name: 'Provider onboarding flow', status: 'active',
  what: 'Change the steps a provider goes through before listing services.',
  kind: 'code', affects: ['provider_activation'], surfaces: ['provider_signup'],
  repoPaths: ['apps/web/src/onboarding/**'],
  effort: 'days', reversible: true, canStageRollout: true,
  featureFlagOrConfig: 'provider_onboarding_v2', verification: 'verified', note: '',
  ...over,
})

export const CHANGE = (over: Record<string, unknown> = {}) => ({
  changeId: 'release_2026_09_02_provider_verification',
  date: '2026-09-02', what: 'Provider signup now requires ID verification.',
  levers: ['provider_onboarding_flow'], surfaces: ['provider_signup'],
  scope: 'all_new_providers', rolloutMechanism: 'direct_release',
  source: { type: 'release_tag', reference: 'git:v2.4.0' },
  intended: 'Reduce no-show providers.', outcome: null,
  verification: 'verified', correctsChangeId: null, note: '',
  ...over,
})

export const SURFACE = (over: Record<string, unknown> = {}) => ({
  id: 'provider_signup', name: 'Provider signup and onboarding', side: 'providers',
  status: 'active', description: 'Registration through to first service listed.',
  steps: [{
    id: 'provider_account_created', name: 'Account created', instrumented: true,
    event: 'provider_registered', eventLocation: 'apps/web/src/onboarding/register.ts',
    platformCoverage: ['web'], note: '',
  }],
  repoPaths: ['apps/web/src/onboarding/**'], note: '',
  ...over,
})

export const RAW_CONTEXT = (over: Record<string, unknown> = {}) => ({
  schemaVersion: '1.1',
  contextId: 'poschi_product_context',
  contextVersion: '1.0',
  generatedAt: '2026-09-14T09:00:00.000Z',
  lastVerifiedAt: '2026-09-14T09:00:00.000Z',
  // Spans the fixture period, so "nothing changed" is a usable inference by
  // default. Narrow it in a test to check the opposite.
  coverage: { repoHistoryReviewedFrom: '2026-03-14', repoHistoryReviewedTo: '2026-09-14', notes: [] },
  business: {
    summary: 'A marketplace connecting service providers with clients.',
    sides: [
      { id: 'providers', name: 'Providers', description: 'People selling a service.' },
      { id: 'clients', name: 'Clients', description: 'People booking one.' },
    ],
    healthyWeekDefinition: ['Most registering providers reach a first booking.'],
    note: '',
  },
  metricDefinitions: [{
    id: 'provider_activation', name: 'Provider activation',
    definition: 'Share of registering providers reaching a first booking.',
    numerator: 'Providers with at least one accepted booking',
    denominator: 'Providers who completed registration',
    primarySide: 'providers',
    knownLimitations: ['Offline bookings arranged outside Poschi are not counted.'],
    note: '',
  }],
  surfaces: [SURFACE()],
  levers: [LEVER()],
  changes: [],
  instrumentationGaps: [],
  constraints: [{
    id: 'team_capacity', description: 'One developer is available for Poschi work.',
    source: 'repository documentation', note: '',
  }],
  ...over,
})

/** A loaded context. Overrides are applied to the raw object before checking,
 *  so a test can express a malformed file as easily as a good one. */
export const CTX = (over: Record<string, unknown> = {}): ContextLoad =>
  checkPoschiContext(RAW_RAW_CONTEXT(over))

export const ABSENT: ContextLoad = { state: 'absent', path: '/nowhere/poschi-context.json' }

export const REFUSED: ContextLoad = {
  state: 'refused', path: '/x/poschi-context.json',
  rejections: [{ path: 'constraints[0].description', detail: 'contains what looks like an email address' }],
}
```

- [ ] **Step 2: Write the failing test**

```ts
// daemon/src/integrations/poschi/decisions/__tests__/context.test.ts
//
// The owner-supplied business context, schema 1.1. Produced by Poschi's own
// Claude project against docs/poschi/poschi-context-prompt.md, so it arrives as
// generated text and gets the same gate as anything else that lands in a report.
//
// Three fields carry more weight than the rest, because they say how sure the
// author was rather than what they found: `verification`, `status`, and
// `changes[].scope`. Reading any of them loosely would let the report claim
// more than the file does.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { checkPoschiContext, CONTEXT_SCHEMA_VERSIONS } from '../context.js'
import { RAW_CONTEXT } from './fixtures.js'

describe('checking a context file', () => {
  it('accepts a well-formed 1.1 file', () => {
    const r = checkPoschiContext(RAW_CONTEXT())
    expect(r.state, r.state === 'loaded' ? '' : JSON.stringify(r)).toBe('loaded')
    if (r.state !== 'loaded') return
    expect(r.context.levers).toHaveLength(1)
    expect(r.context.metricDefinitions).toHaveLength(1)
    expect(r.context.changes[0]!.changeId).toBe('release_2026_09_02_provider_verification')
    expect(r.context.coverage.reviewedFrom).toBe('2026-03-14')
  })

  // The nested shapes are the trap. `sides`, `instrumentationGaps` and
  // `constraints` are arrays of strings in no version of this schema, and a
  // loader that filtered to strings would return empty arrays and no error —
  // measurement liveness would silently stop firing and the Claude Code prompt
  // would silently stop carrying the owner's constraints.
  it('reads the nested object shapes rather than dropping them', () => {
    const r = checkPoschiContext(RAW_CONTEXT())
    expect(r.state).toBe('loaded')
    if (r.state !== 'loaded') return
    expect(r.context.business.sides.map((s) => s.id)).toEqual(['providers', 'clients'])
    expect(r.context.instrumentationGaps[0]!.surfaceId).toBe('provider_signup')
    expect(r.context.constraints[0]!.description).toContain('One developer')
  })

  it('refuses a schema version it does not know', () => {
    expect(checkPoschiContext(RAW_CONTEXT({ schemaVersion: '9.9' })).state).toBe('malformed')
    expect(checkPoschiContext(RAW_CONTEXT({ schemaVersion: '1.0' })).state).toBe('malformed')
    expect(CONTEXT_SCHEMA_VERSIONS).toContain('1.1')
  })

  it('refuses something that is not an object', () => {
    expect(checkPoschiContext('[]').state).toBe('malformed')
    expect(checkPoschiContext(null).state).toBe('malformed')
  })

  it('drops a lever with no id rather than keeping a nameless one', () => {
    const r = checkPoschiContext(RAW_CONTEXT({
      levers: [{ id: '', name: 'Nameless', kind: 'code', affects: [], surfaces: [], repoPaths: [], effort: 'days', reversible: true, canStageRollout: false, what: 'x', status: 'active', verification: 'verified', featureFlagOrConfig: null, note: '' }],
    }))
    expect(r.state).toBe('loaded')
    if (r.state !== 'loaded') return
    expect(r.context.levers).toHaveLength(0)
    expect(r.warnings.join(' ')).toContain('lever')
  })

  it('drops a change with no changeId, because the merge is keyed on it', () => {
    const r = checkPoschiContext(RAW_CONTEXT({
      changes: [{ changeId: '', date: '2026-09-02', what: 'Something.', levers: [], surfaces: [], scope: 'all', rolloutMechanism: 'direct_release', source: { type: 'unknown', reference: '' }, intended: null, outcome: null, verification: 'verified', correctsChangeId: null, note: '' }],
    }))
    expect(r.state).toBe('loaded')
    if (r.state !== 'loaded') return
    expect(r.context.changes).toHaveLength(0)
    expect(r.warnings.join(' ')).toContain('changeId')
  })

  // A dangling reference is a fact worth surfacing, not a reason to refuse.
  it('keeps a change that names an unknown lever, and warns', () => {
    const r = checkPoschiContext(RAW_CONTEXT({
      changes: [{ changeId: 'c1', date: '2026-09-02', what: 'Something.', levers: ['ghost'], surfaces: [], scope: 'all', rolloutMechanism: 'direct_release', source: { type: 'unknown', reference: '' }, intended: null, outcome: null, verification: 'verified', correctsChangeId: null, note: '' }],
    }))
    expect(r.state).toBe('loaded')
    if (r.state !== 'loaded') return
    expect(r.context.changes).toHaveLength(1)
    expect(r.warnings.join(' ')).toContain('ghost')
  })

  it('keeps an unknown date rather than discarding the change', () => {
    const r = checkPoschiContext(RAW_CONTEXT({
      changes: [{ changeId: 'c1', date: 'unknown', what: 'Something.', levers: ['provider_onboarding_flow'], surfaces: [], scope: 'unknown', rolloutMechanism: 'unknown', source: { type: 'unknown', reference: '' }, intended: null, outcome: null, verification: 'unknown', correctsChangeId: null, note: '' }],
    }))
    expect(r.state).toBe('loaded')
    if (r.state !== 'loaded') return
    expect(r.context.changes[0]!.date).toBe('unknown')
  })

  // Every enum normalises to its most cautious member rather than its most
  // useful one, because an unreadable value means the author's intent is
  // unknown and unknown must not read as confirmed.
  it('normalises an unrecognised enum to its cautious default', () => {
    const r = checkPoschiContext(RAW_CONTEXT({
      levers: [{ id: 'l', name: 'L', what: 'x', kind: 'sorcery', affects: [], surfaces: [], repoPaths: [], effort: 'a while', reversible: true, canStageRollout: false, status: 'thriving', verification: 'pretty sure', featureFlagOrConfig: null, note: '' }],
      changes: [{ changeId: 'c1', date: '2026-09-02', what: 'x', levers: [], surfaces: [], scope: 'everyone', rolloutMechanism: 'vibes', source: { type: 'unknown', reference: '' }, intended: null, outcome: null, verification: 'trust me', correctsChangeId: null, note: '' }],
    }))
    expect(r.state).toBe('loaded')
    if (r.state !== 'loaded') return
    expect(r.context.levers[0]!.effort).toBe('unknown')
    expect(r.context.levers[0]!.status).toBe('unknown')
    expect(r.context.levers[0]!.verification).toBe('unknown')
    // A lever whose kind cannot be read is the owner's call, never Claude Code's.
    expect(r.context.levers[0]!.kind).toBe('business')
    expect(r.context.changes[0]!.scope).toBe('unknown')
    expect(r.context.changes[0]!.rolloutMechanism).toBe('unknown')
    expect(r.context.changes[0]!.verification).toBe('unknown')
  })
})
```

- [ ] **Step 3: Run the test to verify it fails**

```bash
cd daemon && npx vitest run src/integrations/poschi/decisions/__tests__/context.test.ts
```

Expected: FAIL — `Failed to resolve import "../context.js"`.

- [ ] **Step 4: Write the minimal implementation**

```ts
// daemon/src/integrations/poschi/decisions/context.ts
//
// What FlowAgent is allowed to know about Poschi's business.
//
// ── Why this is a file and not a model ──────────────────────────────────────
//
// A report says provider activation moved. Turning that into a decision needs
// to know what Poschi can change, what was already tried, and what it costs —
// none of which is in the data and none of which a model can derive. It is
// produced by Poschi's own Claude project, which has the repository in front of
// it, using docs/poschi/poschi-context-prompt.md.
//
// ── It can add or sharpen, never remove ─────────────────────────────────────
//
// This file is owner-written, will be incomplete, and will go stale. If it
// could rule explanations out, an out-of-date file would make the report more
// confident than the evidence. So it may only make the report more specific or
// more cautious — see `sharpen` in decide.ts.
//
// ── Every enum fails cautious ───────────────────────────────────────────────
//
// `verification`, `status`, `scope` and `rolloutMechanism` say how sure the
// author was, not what they found. A value this build cannot read means the
// author's intent is unknown, and unknown must never normalise to confirmed —
// so each falls back to its most cautious member, not its most useful one.
//
// ── Same gate as inbound data ───────────────────────────────────────────────
//
// It is generated text that lands in a report which leaves the machine. One PII
// hit refuses the whole file, and the report says so rather than quietly
// rendering without it.

import { readFileSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { scanValue, isForbiddenKey } from '../pii.js'

/** 1.0 was drafted but never shipped; the prompt specifies 1.1. */
export const CONTEXT_SCHEMA_VERSIONS: readonly string[] = ['1.1'] as const

export const POSCHI_CONTEXT_PATH = join(homedir(), '.flowagent', 'poschi-context.json')

/** A context file of levers and prose does not reach this size. */
export const MAX_CONTEXT_BYTES = 512_000

export type LeverKind = 'code' | 'business' | 'ops'
export type Effort = 'hours' | 'days' | 'weeks' | 'months' | 'unknown'
export type LifecycleStatus = 'active' | 'experimental' | 'deprecated' | 'disabled' | 'unknown'
export type Verification = 'verified' | 'inferred' | 'corrected' | 'unknown'
export type RolloutMechanism =
  | 'feature_flag' | 'percentage_rollout' | 'segment_rollout' | 'direct_release'
  | 'configuration_change' | 'database_migration' | 'manual_ops_change' | 'unknown'

export const EFFORTS: readonly Effort[] = ['hours', 'days', 'weeks', 'months', 'unknown'] as const
export const LEVER_KINDS: readonly LeverKind[] = ['code', 'business', 'ops'] as const
export const LIFECYCLE_STATUSES: readonly LifecycleStatus[] =
  ['active', 'experimental', 'deprecated', 'disabled', 'unknown'] as const
export const VERIFICATIONS: readonly Verification[] =
  ['verified', 'inferred', 'corrected', 'unknown'] as const
export const ROLLOUT_MECHANISMS: readonly RolloutMechanism[] = [
  'feature_flag', 'percentage_rollout', 'segment_rollout', 'direct_release',
  'configuration_change', 'database_migration', 'manual_ops_change', 'unknown',
] as const

/** Scopes that never reached a real user, so they cannot explain a production
 *  metric. Treating a staging release as a candidate cause would invent a
 *  reason for a movement it could not have produced. */
export const NON_PRODUCTION_SCOPES: readonly string[] = ['internal_only', 'staging_only', 'unknown'] as const

export interface PoschiSide { id: string; name: string; description: string }

export interface PoschiMetricDefinition {
  id: string
  name: string
  definition: string
  numerator: string
  denominator: string
  primarySide: string
  /** Travels into the report's limitations. What this metric cannot see is a
   *  property of the metric, not of any one week's figures. */
  knownLimitations: string[]
  note: string
}

export interface PoschiSurfaceStep {
  id: string
  name: string
  instrumented: boolean
  event: string | null
  eventLocation: string | null
  platformCoverage: string[]
  note: string
}

export interface PoschiSurface {
  id: string
  name: string
  side: string
  status: LifecycleStatus
  description: string
  steps: PoschiSurfaceStep[]
  repoPaths: string[]
  note: string
}

export interface PoschiLever {
  id: string
  name: string
  status: LifecycleStatus
  what: string
  kind: LeverKind
  affects: string[]
  surfaces: string[]
  repoPaths: string[]
  effort: Effort
  reversible: boolean
  canStageRollout: boolean
  featureFlagOrConfig: string | null
  verification: Verification
  note: string
}

export interface PoschiChange {
  /** Stable and unique. The merge is keyed on it, and corrections reference it. */
  changeId: string
  /** ISO date, or the literal 'unknown'. An undatable change still matters. */
  date: string
  what: string
  levers: string[]
  surfaces: string[]
  scope: string
  rolloutMechanism: RolloutMechanism
  source: { type: string; reference: string }
  intended: string | null
  outcome: string | null
  verification: Verification
  /** Set when this entry corrects an earlier one. History is append-only. */
  correctsChangeId: string | null
  note: string
}

export interface PoschiInstrumentationGap {
  id: string
  /** Links the gap to a surface, and through it to the levers and metrics it
   *  affects. Precise, unlike matching on prose. */
  surfaceId: string
  description: string
  impact: string
  recommendedMeasurement: string
  note: string
}

export interface PoschiConstraint { id: string; description: string; source: string; note: string }

export interface PoschiCoverage {
  /** How far back the repository history was actually reviewed. Absence of a
   *  recorded change is only informative inside this range. */
  reviewedFrom: string
  reviewedTo: string
  notes: string[]
}

export interface PoschiContext {
  schemaVersion: string
  contextId: string
  contextVersion: string
  generatedAt: string
  lastVerifiedAt: string
  coverage: PoschiCoverage
  business: { summary: string; sides: PoschiSide[]; healthyWeekDefinition: string[]; note: string }
  metricDefinitions: PoschiMetricDefinition[]
  surfaces: PoschiSurface[]
  levers: PoschiLever[]
  changes: PoschiChange[]
  instrumentationGaps: PoschiInstrumentationGap[]
  constraints: PoschiConstraint[]
}

export type ContextLoad =
  | { state: 'loaded'; context: PoschiContext; warnings: string[] }
  | { state: 'absent'; path: string }
  | { state: 'malformed'; path: string; detail: string }
  | { state: 'refused'; path: string; rejections: Array<{ path: string; detail: string }> }

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback
}
function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
}
function bool(v: unknown, fallback = false): boolean {
  return typeof v === 'boolean' ? v : fallback
}
function objList(v: unknown): Array<Record<string, unknown>> {
  return Array.isArray(v)
    ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x))
    : []
}
/** Every enum reader falls back to the member that claims least. */
function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  const s = str(v)
  return (allowed as readonly string[]).includes(s) ? (s as T) : fallback
}

/**
 * Validate the shape. Structural problems drop the offending entry and warn;
 * only a file that is not a usable context at all is `malformed`.
 *
 * Dropping beats refusing here because a single bad lever should not cost the
 * owner the whole feature — but a dropped entry is always warned about, so a
 * file that keeps losing levers is visible rather than silently thin.
 */
export function checkPoschiContext(raw: unknown, path = POSCHI_CONTEXT_PATH): ContextLoad {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { state: 'malformed', path, detail: 'the context file is not a JSON object' }
  }
  const o = raw as Record<string, unknown>

  const version = str(o.schemaVersion)
  if (!CONTEXT_SCHEMA_VERSIONS.includes(version)) {
    return {
      state: 'malformed',
      path,
      detail: `schema version "${version || 'missing'}" is not one this build reads `
        + `(${CONTEXT_SCHEMA_VERSIONS.join(', ')})`,
    }
  }

  const warnings: string[] = []

  const metricDefinitions: PoschiMetricDefinition[] = []
  for (const [i, m] of objList(o.metricDefinitions).entries()) {
    const id = str(m.id)
    if (!id) { warnings.push(`metricDefinitions[${i}] has no id and was dropped`); continue }
    metricDefinitions.push({
      id,
      name: str(m.name, id),
      definition: str(m.definition),
      numerator: str(m.numerator),
      denominator: str(m.denominator),
      primarySide: str(m.primarySide),
      knownLimitations: strList(m.knownLimitations),
      note: str(m.note),
    })
  }

  const surfaces: PoschiSurface[] = []
  for (const [i, sv] of objList(o.surfaces).entries()) {
    const id = str(sv.id)
    if (!id) { warnings.push(`surfaces[${i}] has no id and was dropped`); continue }
    surfaces.push({
      id,
      name: str(sv.name, id),
      side: str(sv.side),
      status: oneOf(sv.status, LIFECYCLE_STATUSES, 'unknown'),
      description: str(sv.description),
      steps: objList(sv.steps).map((st, j) => ({
        id: str(st.id, `step_${j}`),
        name: str(st.name),
        // True only when an event is named. A step claiming instrumentation
        // with no event is the blind spot the gaps list exists to surface.
        instrumented: bool(st.instrumented) && typeof st.event === 'string' && st.event.length > 0,
        event: typeof st.event === 'string' && st.event ? st.event : null,
        eventLocation: typeof st.eventLocation === 'string' && st.eventLocation ? st.eventLocation : null,
        platformCoverage: strList(st.platformCoverage),
        note: str(st.note),
      })),
      repoPaths: strList(sv.repoPaths),
      note: str(sv.note),
    })
  }

  const levers: PoschiLever[] = []
  for (const [i, lv] of objList(o.levers).entries()) {
    const id = str(lv.id)
    if (!id) { warnings.push(`levers[${i}] has no id and was dropped`); continue }
    const surfaceIds = strList(lv.surfaces)
    for (const sid of surfaceIds) {
      if (!surfaces.some((s) => s.id === sid)) warnings.push(`lever "${id}" names unknown surface "${sid}"`)
    }
    levers.push({
      id,
      name: str(lv.name, id),
      // An unreadable status is not an active one. Acting on a lever that no
      // longer exists is the failure this field prevents.
      status: oneOf(lv.status, LIFECYCLE_STATUSES, 'unknown'),
      what: str(lv.what),
      // An unreadable kind is the owner's call, never Claude Code's: proposing
      // a code change against something that is not code wastes a run at best.
      kind: oneOf(lv.kind, LEVER_KINDS, 'business'),
      affects: strList(lv.affects),
      surfaces: surfaceIds,
      repoPaths: strList(lv.repoPaths),
      effort: oneOf(lv.effort, EFFORTS, 'unknown'),
      reversible: bool(lv.reversible),
      canStageRollout: bool(lv.canStageRollout),
      featureFlagOrConfig: typeof lv.featureFlagOrConfig === 'string' && lv.featureFlagOrConfig
        ? lv.featureFlagOrConfig
        : null,
      verification: oneOf(lv.verification, VERIFICATIONS, 'unknown'),
      note: str(lv.note),
    })
  }

  const changes: PoschiChange[] = []
  for (const [i, cv] of objList(o.changes).entries()) {
    const changeId = str(cv.changeId)
    const what = str(cv.what)
    if (!changeId) { warnings.push(`changes[${i}] has no changeId and was dropped`); continue }
    if (!what) { warnings.push(`change "${changeId}" says nothing and was dropped`); continue }
    const leverIds = strList(cv.levers)
    for (const lid of leverIds) {
      if (!levers.some((l) => l.id === lid)) warnings.push(`change "${changeId}" names unknown lever "${lid}"`)
    }
    const src = (cv.source ?? {}) as Record<string, unknown>
    changes.push({
      changeId,
      date: str(cv.date, 'unknown'),
      what,
      levers: leverIds,
      surfaces: strList(cv.surfaces),
      // Free text: the schema allows `segment:<name>` and `random_N_percent`,
      // so it is kept verbatim and read by isProductionScope / isRandomisedScope.
      scope: str(cv.scope, 'unknown'),
      rolloutMechanism: oneOf(cv.rolloutMechanism, ROLLOUT_MECHANISMS, 'unknown'),
      source: { type: str(src.type, 'unknown'), reference: str(src.reference) },
      intended: typeof cv.intended === 'string' && cv.intended.trim() ? cv.intended : null,
      outcome: typeof cv.outcome === 'string' && cv.outcome.trim() ? cv.outcome : null,
      verification: oneOf(cv.verification, VERIFICATIONS, 'unknown'),
      correctsChangeId: typeof cv.correctsChangeId === 'string' && cv.correctsChangeId
        ? cv.correctsChangeId
        : null,
      note: str(cv.note),
    })
  }

  const instrumentationGaps: PoschiInstrumentationGap[] = []
  for (const [i, g] of objList(o.instrumentationGaps).entries()) {
    const description = str(g.description)
    if (!description) { warnings.push(`instrumentationGaps[${i}] says nothing and was dropped`); continue }
    const surfaceId = str(g.surfaceId)
    if (surfaceId && !surfaces.some((s) => s.id === surfaceId)) {
      warnings.push(`instrumentation gap "${str(g.id, String(i))}" names unknown surface "${surfaceId}"`)
    }
    instrumentationGaps.push({
      id: str(g.id, `gap_${i}`),
      surfaceId,
      description,
      impact: str(g.impact, 'unknown'),
      recommendedMeasurement: str(g.recommendedMeasurement),
      note: str(g.note),
    })
  }

  const constraints: PoschiConstraint[] = []
  for (const [i, c] of objList(o.constraints).entries()) {
    const description = str(c.description)
    if (!description) { warnings.push(`constraints[${i}] says nothing and was dropped`); continue }
    constraints.push({
      id: str(c.id, `constraint_${i}`),
      description,
      source: str(c.source),
      note: str(c.note),
    })
  }

  const cov = (o.coverage ?? {}) as Record<string, unknown>
  const b = (o.business ?? {}) as Record<string, unknown>

  const context: PoschiContext = {
    schemaVersion: version,
    contextId: str(o.contextId, 'poschi_product_context'),
    contextVersion: str(o.contextVersion),
    generatedAt: str(o.generatedAt),
    lastVerifiedAt: str(o.lastVerifiedAt),
    coverage: {
      reviewedFrom: str(cov.repoHistoryReviewedFrom, 'unknown'),
      reviewedTo: str(cov.repoHistoryReviewedTo, 'unknown'),
      notes: strList(cov.notes),
    },
    business: {
      summary: str(b.summary),
      sides: objList(b.sides).map((s, i) => ({
        id: str(s.id, `side_${i}`), name: str(s.name), description: str(s.description),
      })),
      healthyWeekDefinition: strList(b.healthyWeekDefinition),
      note: str(b.note),
    },
    metricDefinitions,
    surfaces,
    levers,
    changes,
    instrumentationGaps,
    constraints,
  }

  // ── The gate ──
  //
  // Runs last, over the normalised structure, so it sees exactly the strings
  // that will reach a report rather than whatever shape arrived.
  const rejections: Array<{ path: string; detail: string }> = []

  for (const key of Object.keys(o)) {
    if (isForbiddenKey(key, o[key])) {
      rejections.push({ path: key, detail: 'this key may hold personal records' })
    }
  }
  for (const [p, text] of contextStrings(context)) {
    for (const hit of scanValue(text)) {
      rejections.push({ path: p, detail: `contains what looks like ${hit.label}` })
    }
  }
  if (rejections.length > 0) return { state: 'refused', path, rejections }

  return { state: 'loaded', warnings, context }
}

/** Every free-text string in the file, with a path a reader can act on.
 *
 *  One list, used by the gate here and available to anything else that needs to
 *  know what prose the file contributes. A field added to the schema and not
 *  added here is a field that never gets scanned. */
export function contextStrings(c: PoschiContext): Array<[string, string]> {
  return [
    ['business.summary', c.business.summary],
    ['business.note', c.business.note],
    ...c.business.sides.flatMap((s, i) => [
      [`business.sides[${i}].name`, s.name], [`business.sides[${i}].description`, s.description],
    ] as Array<[string, string]>),
    ...c.business.healthyWeekDefinition.map((h, i) => [`business.healthyWeekDefinition[${i}]`, h] as [string, string]),
    ...c.coverage.notes.map((n, i) => [`coverage.notes[${i}]`, n] as [string, string]),
    ...c.metricDefinitions.flatMap((m, i) => [
      [`metricDefinitions[${i}].name`, m.name], [`metricDefinitions[${i}].definition`, m.definition],
      [`metricDefinitions[${i}].numerator`, m.numerator], [`metricDefinitions[${i}].denominator`, m.denominator],
      [`metricDefinitions[${i}].note`, m.note],
      ...m.knownLimitations.map((k, j) => [`metricDefinitions[${i}].knownLimitations[${j}]`, k] as [string, string]),
    ] as Array<[string, string]>),
    ...c.surfaces.flatMap((s, i) => [
      [`surfaces[${i}].name`, s.name], [`surfaces[${i}].description`, s.description], [`surfaces[${i}].note`, s.note],
      ...s.steps.flatMap((st, j) => [
        [`surfaces[${i}].steps[${j}].name`, st.name], [`surfaces[${i}].steps[${j}].note`, st.note],
      ] as Array<[string, string]>),
    ] as Array<[string, string]>),
    ...c.levers.flatMap((l, i) => [
      [`levers[${i}].name`, l.name], [`levers[${i}].what`, l.what], [`levers[${i}].note`, l.note],
    ] as Array<[string, string]>),
    ...c.changes.flatMap((ch, i) => [
      [`changes[${i}].what`, ch.what], [`changes[${i}].intended`, ch.intended ?? ''],
      [`changes[${i}].outcome`, ch.outcome ?? ''], [`changes[${i}].note`, ch.note],
    ] as Array<[string, string]>),
    ...c.instrumentationGaps.flatMap((g, i) => [
      [`instrumentationGaps[${i}].description`, g.description],
      [`instrumentationGaps[${i}].recommendedMeasurement`, g.recommendedMeasurement],
      [`instrumentationGaps[${i}].note`, g.note],
    ] as Array<[string, string]>),
    ...c.constraints.flatMap((k, i) => [
      [`constraints[${i}].description`, k.description], [`constraints[${i}].note`, k.note],
    ] as Array<[string, string]>),
  ]
}
```

- [ ] **Step 5: Run the test to verify it passes**

```bash
cd daemon && npx vitest run src/integrations/poschi/decisions/__tests__/context.test.ts
```

Expected: PASS, 9 tests.

- [ ] **Step 6: Commit**

```bash
git add daemon/src/integrations/poschi/decisions/
git commit -m "feat(poschi): read the schema 1.1 business context file"
```

---

## Task 5: Loading, merging, and the four questions the file answers about certainty

**Files:**
- Modify: `daemon/src/integrations/poschi/decisions/context.ts`
- Test: `daemon/src/integrations/poschi/decisions/__tests__/context.test.ts`

- [ ] **Step 1: Write the failing test**

Append to the test file:

```ts
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  loadPoschiContext, mergeChanges, activeChanges,
  isRandomisedScope, isProductionScope, coversWindow,
} from '../context.js'
import { CHANGE } from './fixtures.js'

describe('the PII gate on the context file', () => {
  it('refuses a file carrying an email address, and keeps nothing', () => {
    const r = checkPoschiContext(RAW_CONTEXT({
      constraints: [{ id: 'c', description: 'Ask aisha@salon.example before touching pricing.', source: '', note: '' }],
    }))
    expect(r.state).toBe('refused')
    if (r.state !== 'refused') return
    expect(r.rejections[0]!.path).toContain('constraints')
  })

  it('refuses a phone number hidden in a nested field', () => {
    const r = checkPoschiContext(RAW_CONTEXT({
      instrumentationGaps: [{
        id: 'g', surfaceId: 'provider_signup', description: 'Call +44 7700 900123 for the spec.',
        impact: 'low', recommendedMeasurement: '', note: '',
      }],
    }))
    expect(r.state).toBe('refused')
  })

  it('refuses personal data in a metric definition', () => {
    const r = checkPoschiContext(RAW_CONTEXT({
      metricDefinitions: [{
        id: 'm', name: 'M', definition: 'Owned by aisha@salon.example.', numerator: '', denominator: '',
        primarySide: 'providers', knownLimitations: [], note: '',
      }],
    }))
    expect(r.state).toBe('refused')
  })

  it('refuses a file with a forbidden key', () => {
    expect(checkPoschiContext(RAW_CONTEXT({ customers: [{ x: 1 }] })).state).toBe('refused')
  })

  // Repo paths and env var names are wanted and must not trip the gate.
  it('accepts repository paths and environment variable names', () => {
    const r = checkPoschiContext(RAW_CONTEXT({
      constraints: [{
        id: 'c', description: 'Do not touch apps/web/src/billing/**. STRIPE_WEBHOOK_SECRET is set in prod.',
        source: '', note: '',
      }],
    }))
    expect(r.state).toBe('loaded')
  })
})

describe('loading from disk', () => {
  let dir: string
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'poschi-ctx-')) })
  afterEach(() => { try { rmSync(dir, { recursive: true, force: true }) } catch { /* windows lock */ } })

  it('reports an absent file as absent, not as an error', () => {
    expect(loadPoschiContext(join(dir, 'nope.json')).state).toBe('absent')
  })

  it('reports unparsable JSON as malformed, naming the problem', () => {
    const p = join(dir, 'ctx.json')
    writeFileSync(p, '{ not json')
    const r = loadPoschiContext(p)
    expect(r.state).toBe('malformed')
    if (r.state !== 'malformed') return
    expect(r.detail.length).toBeGreaterThan(0)
  })

  it('loads a good file', () => {
    const p = join(dir, 'ctx.json')
    writeFileSync(p, JSON.stringify(RAW_CONTEXT()))
    expect(loadPoschiContext(p).state).toBe('loaded')
  })

  it('refuses a file larger than the cap without parsing it', () => {
    const p = join(dir, 'ctx.json')
    writeFileSync(p, JSON.stringify({ schemaVersion: '1.1', pad: 'x'.repeat(600_000) }))
    const r = loadPoschiContext(p)
    expect(r.state).toBe('malformed')
    if (r.state !== 'malformed') return
    expect(r.detail).toContain('larger than')
  })
})

describe('merging changes', () => {
  const A = CHANGE({ changeId: 'c1', levers: [], scope: 'all' })
  const B = CHANGE({ changeId: 'c2', date: '2026-08-01', what: 'New matching.', levers: [], scope: 'random_10_percent' })

  // Re-running the prompt must not erase accumulated history.
  it('keeps existing changes the incoming file does not mention', () => {
    expect(mergeChanges([A, B], [A]).map((c) => c.changeId).sort()).toEqual(['c1', 'c2'])
  })

  it('takes the incoming version when the changeId matches', () => {
    const merged = mergeChanges([A], [CHANGE({ outcome: 'Activation fell 19 points.' })])
    expect(merged).toHaveLength(1)
    expect(merged[0]!.outcome).toBe('Activation fell 19 points.')
  })

  it('orders newest first, with undated changes last', () => {
    const undated = CHANGE({ changeId: 'c3', date: 'unknown' })
    expect(mergeChanges([], [B, undated, A]).map((c) => c.date)).toEqual(['2026-09-02', '2026-08-01', 'unknown'])
  })
})

describe('corrections', () => {
  // History is append-only: a correction is a new record, and the original
  // stays in the file. Reasoning must use the correction and not both.
  it('drops a change that a later entry corrects', () => {
    const original = CHANGE({ changeId: 'c1', what: 'Shipped to everyone.', scope: 'all' })
    const correction = CHANGE({
      changeId: 'c1_correction', what: 'Shipped to a random tenth, not everyone.',
      scope: 'random_10_percent', verification: 'corrected', correctsChangeId: 'c1',
    })
    const live = activeChanges([original, correction])
    expect(live.map((c) => c.changeId)).toEqual(['c1_correction'])
  })

  it('keeps everything when nothing is corrected', () => {
    expect(activeChanges([CHANGE(), CHANGE({ changeId: 'c2' })] as any)).toHaveLength(2)
  })

  it('ignores a correction pointing at a change that is not there', () => {
    const orphan = CHANGE({ changeId: 'c9', correctsChangeId: 'never_existed' })
    expect(activeChanges([orphan]).map((c) => c.changeId)).toEqual(['c9'])
  })
})

describe('reading a rollout scope', () => {
  it('recognises a randomised percentage rollout', () => {
    expect(isRandomisedScope('random_10_percent')).toBe(true)
    expect(isRandomisedScope('random_25_percent')).toBe(true)
  })

  // A named subset is not randomly assigned, and treating it as one would let a
  // finding claim strength it has not got.
  it('does not treat a named segment or a full rollout as randomised', () => {
    for (const s of ['all', 'all_new_providers', 'segment:uk_only', 'internal_only', 'unknown', '']) {
      expect(isRandomisedScope(s), s).toBe(false)
    }
  })

  // A staging release cannot have moved a production metric.
  it('excludes scopes that never reached a real user', () => {
    for (const s of ['internal_only', 'staging_only', 'unknown', '']) {
      expect(isProductionScope(s), s).toBe(false)
    }
    for (const s of ['all', 'all_new_providers', 'all_clients', 'random_10_percent', 'segment:uk_only']) {
      expect(isProductionScope(s), s).toBe(true)
    }
  })
})

describe('history coverage', () => {
  // "No recorded change touches this metric" is only informative when the
  // history was actually read across the window. Without that, absence of a
  // record says nothing about absence of a change.
  it('confirms a window inside the reviewed range', () => {
    const cov = { reviewedFrom: '2026-03-14', reviewedTo: '2026-09-14', notes: [] }
    expect(coversWindow(cov, '2026-09-06', '2026-09-13')).toBe(true)
  })

  it('refuses a window that starts before the review did', () => {
    const cov = { reviewedFrom: '2026-09-10', reviewedTo: '2026-09-14', notes: [] }
    expect(coversWindow(cov, '2026-09-06', '2026-09-13')).toBe(false)
  })

  it('refuses a window that ends after the review did', () => {
    const cov = { reviewedFrom: '2026-03-14', reviewedTo: '2026-09-10', notes: [] }
    expect(coversWindow(cov, '2026-09-06', '2026-09-13')).toBe(false)
  })

  it('refuses an unknown range rather than assuming it covers anything', () => {
    expect(coversWindow({ reviewedFrom: 'unknown', reviewedTo: 'unknown', notes: [] }, '2026-09-06', '2026-09-13'))
      .toBe(false)
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
cd daemon && npx vitest run src/integrations/poschi/decisions/__tests__/context.test.ts
```

Expected: FAIL — `loadPoschiContext is not a function`.

- [ ] **Step 3: Write the implementation**

Append to `context.ts`:

```ts
/**
 * Read the context file from disk.
 *
 * Every failure is a distinct state rather than a null, because "there is no
 * context file" and "the context file was refused" must not render identically
 * — the second is something the owner needs to fix.
 */
export function loadPoschiContext(path = POSCHI_CONTEXT_PATH): ContextLoad {
  if (!existsSync(path)) return { state: 'absent', path }

  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch (e) {
    return { state: 'malformed', path, detail: `could not be read: ${(e as Error).message}` }
  }

  // Checked before parsing, so an oversized file costs a length comparison.
  if (Buffer.byteLength(text, 'utf8') > MAX_CONTEXT_BYTES) {
    return {
      state: 'malformed',
      path,
      detail: `the file is larger than the ${MAX_CONTEXT_BYTES} byte cap for a context file`,
    }
  }

  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (e) {
    return { state: 'malformed', path, detail: `is not valid JSON: ${(e as Error).message}` }
  }
  return checkPoschiContext(raw, path)
}

/**
 * Merge an incoming change list onto the existing one.
 *
 * Keyed on `changeId`, which the schema requires to be stable and unique, so
 * re-running the prompt updates what it re-finds and leaves everything else
 * alone. Regenerating the file must not be able to erase history the owner
 * accumulated — a change from four months ago is what makes a current movement
 * interpretable.
 */
export function mergeChanges(existing: PoschiChange[], incoming: PoschiChange[]): PoschiChange[] {
  const byId = new Map<string, PoschiChange>()
  for (const c of existing) byId.set(c.changeId, c)
  for (const c of incoming) byId.set(c.changeId, c)

  // Newest first; undated last, because a change nobody could date cannot be
  // placed against a window and should not push a dated one down.
  return [...byId.values()].sort((a, b) => {
    const ad = a.date === 'unknown', bd = b.date === 'unknown'
    if (ad !== bd) return ad ? 1 : -1
    if (ad && bd) return a.changeId.localeCompare(b.changeId)
    return b.date.localeCompare(a.date)
  })
}

/**
 * The changes that still describe reality.
 *
 * History is append-only: a correction is a new record and the original stays
 * in the file. Reasoning has to use the correction and not both, or a rollout
 * that was corrected from "everyone" to "a random tenth" would be counted
 * twice, under two different scopes.
 */
export function activeChanges(changes: PoschiChange[]): PoschiChange[] {
  const corrected = new Set(
    changes.map((c) => c.correctsChangeId).filter((x): x is string => typeof x === 'string'),
  )
  return changes.filter((c) => !corrected.has(c.changeId))
}

/** Whether a rollout reached real users at all.
 *
 *  A staging or internal-only release cannot have moved a production metric, so
 *  offering it as a candidate cause would invent a reason for a movement it
 *  could not have produced. An unreadable scope is excluded for the same
 *  reason: it is not known to have reached anyone. */
export function isProductionScope(scope: string): boolean {
  const s = String(scope ?? '').trim()
  if (!s) return false
  return !NON_PRODUCTION_SCOPES.includes(s)
}

/** Whether a rollout assigned people at random.
 *
 *  The only thing in this system that can lift a finding above correlation, so
 *  it matches one explicit shape and nothing else. A named segment is a
 *  self-selected group and treating it as randomised would let a report claim
 *  strength it has not got. */
export function isRandomisedScope(scope: string): boolean {
  return /^random_\d+(?:_percent)?$/.test(String(scope ?? '').trim())
}

/**
 * Whether the repository history was actually read across this window.
 *
 * Gates one specific inference. "No recorded change touches this metric" is
 * informative — it makes composition and external likelier — but only when
 * somebody looked. If the review started after the window began, absence of a
 * record says nothing at all about absence of a change, and the report must not
 * reason from it.
 */
export function coversWindow(coverage: PoschiCoverage, from: string, to: string): boolean {
  const f = Date.parse(coverage.reviewedFrom)
  const t = Date.parse(coverage.reviewedTo)
  const wf = Date.parse(from)
  const wt = Date.parse(to)
  if (![f, t, wf, wt].every(Number.isFinite)) return false
  return f <= wf && t >= wt
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
cd daemon && npx vitest run src/integrations/poschi/decisions/__tests__/context.test.ts
```

Expected: PASS, 27 tests.

- [ ] **Step 5: Commit**

```bash
git add daemon/src/integrations/poschi/decisions/
git commit -m "feat(poschi): load and merge the context file, append-only with corrections"
```

---


## Task 6: Context sharpening, and the superset invariant

The safety property of the whole feature: a context file can make the report more specific or more cautious, never more confident.

**Files:**
- Create: `daemon/src/integrations/poschi/decisions/decide.ts`
- Test: `daemon/src/integrations/poschi/decisions/__tests__/decide.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// daemon/src/integrations/poschi/decisions/__tests__/decide.test.ts
//
// Turning a movement into the decision it puts in front of the owner.
//
// The property that matters most is negative: a context file may sharpen an
// explanation or add one, and may never remove one. The file is owner-written,
// will be incomplete and will go stale, and a stale file that could rule things
// out would make the report more confident than the evidence.

import { describe, it, expect } from 'vitest'
import { sharpen, decideFor } from '../decide.js'
import { baseExplanations } from '../explanations.js'
import { CTX, CHANGE, LEVER, METRIC, REPORT, PERIOD, ABSENT } from './fixtures.js'

describe('context sharpening', () => {
  // The invariant, asserted directly.
  it('never removes a live explanation, whatever the context says', () => {
    const contexts: ContextLoad[] = [
      ABSENT,
      CTX(),
      CTX({ changes: [CHANGE({ date: '2026-09-09', what: 'Reworked signup.' })] }),
      CTX({ changes: [CHANGE({ scope: 'staging_only' })] }),
      CTX({ coverage: { repoHistoryReviewedFrom: 'unknown', repoHistoryReviewedTo: 'unknown', notes: [] } }),
      CTX({ instrumentationGaps: [{ id: 'g', surfaceId: 'provider_signup', description: 'No event between steps.', impact: 'medium', recommendedMeasurement: '', note: '' }] }),
      { state: 'malformed', path: '/x', detail: 'bad' },
      { state: 'refused', path: '/x', rejections: [{ path: 'constraints[0]', detail: 'email' }] },
    ]
    const base = baseExplanations(METRIC())
    const baseLive = new Set(base.filter((e) => e.liveness === 'live').map((e) => e.kind))

    for (const ctx of contexts) {
      const live = new Set(sharpen(base, METRIC(), ctx, PERIOD).filter((e) => e.liveness === 'live').map((e) => e.kind))
      for (const k of baseLive) expect(live.has(k), `${ctx.state} removed ${k}`).toBe(true)
    }
  })

  it('dates the mechanism branch when a change in the window touches the metric', () => {
    const ctx = CTX({ changes: [CHANGE({ date: '2026-09-09' })] })
    const mechanism = sharpen(baseExplanations(METRIC()), METRIC(), ctx, PERIOD)
      .find((e) => e.kind === 'mechanism')!
    expect(mechanism.liveness).toBe('live')
    expect(mechanism.reason).toContain('2026-09-09')
    expect(mechanism.reason).toContain('ID verification')
  })

  // A change seven days before a seven-day window is still visible in it.
  it('counts a change one window-length before the window', () => {
    const ctx = CTX({
      changes: [CHANGE({ date: '2026-09-01', what: 'Reworked signup.', levers: ['provider_onboarding_flow'], scope: 'all', outcome: null })],
    })
    expect(sharpen(baseExplanations(METRIC()), METRIC(), ctx, PERIOD)
      .find((e) => e.kind === 'mechanism')!.reason).toContain('2026-09-01')
  })

  it('ignores a change far outside the window', () => {
    const ctx = CTX({
      changes: [CHANGE({ date: '2026-04-01', what: 'Ancient rework.', levers: ['provider_onboarding_flow'], scope: 'all', outcome: null })],
    })
    expect(sharpen(baseExplanations(METRIC()), METRIC(), ctx, PERIOD)
      .find((e) => e.kind === 'mechanism')!.reason).not.toContain('Ancient')
  })

  // Informative in the other direction: nothing shipped that touches this.
  it('says so when the context is present and nothing relevant changed', () => {
    const mechanism = sharpen(baseExplanations(METRIC()), METRIC(), CTX(), PERIOD)
      .find((e) => e.kind === 'mechanism')!
    expect(mechanism.reason).toContain('No recorded change')
  })

  it('makes measurement live from an instrumentation gap reachable from the metric', () => {
    const ctx = CTX({ instrumentationGaps: ['No event between profile creation and first listing.'] })
    const measurement = sharpen(baseExplanations(METRIC()), METRIC(), ctx, PERIOD)
      .find((e) => e.kind === 'measurement')!
    expect(measurement.liveness).toBe('live')
    expect(measurement.reason).toContain('No event between profile creation')
  })
})

describe('deciding for one metric', () => {
  it('carries the headline and the explanations', () => {
    const d = decideFor(METRIC(), ABSENT, PERIOD)
    expect(d.metric).toBe('provider_activation')
    expect(d.headline).toContain('42')
    expect(d.headline).toContain('61')
    expect(d.explanations).toHaveLength(5)
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
cd daemon && npx vitest run src/integrations/poschi/decisions/__tests__/decide.test.ts
```

Expected: FAIL — `Failed to resolve import "../decide.js"`.

- [ ] **Step 3: Write the minimal implementation**

```ts
// daemon/src/integrations/poschi/decisions/decide.ts
//
// The decision a movement puts in front of the owner.
//
// Base liveness comes from the measurement (explanations.ts). This file applies
// the business context on top, then builds the actions.
//
// ── Sharpening only ever adds ───────────────────────────────────────────────
//
// `sharpen` may change a reason, or move an explanation from `undetermined` to
// `live`. It may never move one to `ruled_out`, and there is a test asserting
// the live set with any context is a superset of the live set with none. The
// context file is owner-written and will go stale; a stale file that could rule
// things out would make the report more confident than the evidence.

import { numericValue, formatValue } from '../analysis.js'
import type { PoschiMetricInput, PoschiReportInput } from '../ingest/schema.js'
import {
  baseExplanations, cohortComparisonOf, EXPLANATION_ORDER,
  type Explanation, type ExplanationKind,
} from './explanations.js'
import {
  activeChanges, coversWindow, isProductionScope,
  type ContextLoad, type PoschiChange, type PoschiLever,
} from './context.js'

export type Period = PoschiReportInput['period']

/** Days between two ISO dates, or null when either is undatable. */
function daysBetween(a: string, b: string): number | null {
  const ta = Date.parse(a), tb = Date.parse(b)
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return null
  return Math.round((tb - ta) / 86_400_000)
}

/** Levers a metric can be reached from. */
export function leversFor(ctx: ContextLoad, metric: string): PoschiLever[] {
  if (ctx.state !== 'loaded') return []
  return ctx.context.levers.filter((l) => l.affects.includes(metric))
}

/**
 * Changes that could show up in this window.
 *
 * Inside the window, or up to one window-length before it: a change seven days
 * before a seven-day window is still visible in that window's figures.
 *
 * Three filters, and each drops something that would otherwise be offered as a
 * cause it cannot be. Corrected records, because the correction supersedes them
 * and counting both would place one rollout under two scopes. Undated records,
 * because they cannot be placed against a window. And non-production scopes —
 * a staging or internal-only release never reached a user, so it cannot have
 * moved a production metric.
 */
export function changesInWindow(ctx: ContextLoad, metric: string, period: Period): PoschiChange[] {
  if (ctx.state !== 'loaded') return []
  const leverIds = new Set(leversFor(ctx, metric).map((l) => l.id))
  if (leverIds.size === 0) return []

  const span = daysBetween(period.from, period.to) ?? 7
  return activeChanges(ctx.context.changes).filter((c) => {
    if (c.date === 'unknown') return false
    if (!isProductionScope(c.scope)) return false
    if (!c.levers.some((id) => leverIds.has(id))) return false
    const fromStart = daysBetween(period.from, c.date)
    const toEnd = daysBetween(c.date, period.to)
    if (fromStart === null || toEnd === null) return false
    // Within the window, or within one window-length before its start.
    return toEnd >= 0 && fromStart >= -Math.max(span, 1)
  })
}

/**
 * Instrumentation gaps reachable from this metric.
 *
 * Linked by id — metric → levers → surfaces → `gap.surfaceId` — rather than by
 * matching prose. A gap naming no surface is kept: the author recorded a blind
 * spot and could not attribute it, which is still worth a reader knowing.
 */
export function gapsFor(ctx: ContextLoad, metric: string): string[] {
  if (ctx.state !== 'loaded') return []
  const surfaces = new Set(leversFor(ctx, metric).flatMap((l) => l.surfaces))
  if (surfaces.size === 0) return []
  return ctx.context.instrumentationGaps
    .filter((g) => !g.surfaceId || surfaces.has(g.surfaceId))
    .map((g) => g.description)
}

/** Uninstrumented steps on the surfaces this metric can be reached from.
 *
 *  A gap the author did not write down but the step list implies. A step that
 *  exists in the UI and emits nothing is a blind spot whether or not anybody
 *  listed it. */
export function uninstrumentedStepsFor(ctx: ContextLoad, metric: string): string[] {
  if (ctx.state !== 'loaded') return []
  const surfaces = new Set(leversFor(ctx, metric).flatMap((l) => l.surfaces))
  return ctx.context.surfaces
    .filter((s) => surfaces.has(s.id))
    .flatMap((s) => s.steps.filter((st) => !st.instrumented).map((st) => `${s.name}: ${st.name}`))
}

/**
 * Apply the business context to base liveness.
 *
 * Adds and sharpens only. Never sets `ruled_out`.
 */
export function sharpen(
  base: Explanation[], metric: PoschiMetricInput, ctx: ContextLoad, period: Period,
): Explanation[] {
  const changes = changesInWindow(ctx, metric.resource, period)
  const gaps = [...gapsFor(ctx, metric.resource), ...uninstrumentedStepsFor(ctx, metric.resource)]

  return base.map((e) => {
    if (e.kind === 'mechanism') {
      if (changes.length > 0) {
        const c = changes[0]!
        const more = changes.length > 1 ? ` (and ${changes.length - 1} other recorded change(s))` : ''
        const hedge = c.verification === 'verified'
          ? ''
          : ` This change is recorded as "${c.verification}" rather than verified.`
        return {
          ...e,
          reason: `${c.date}: ${c.what}${more} This landed close enough to the window to show up in it.${hedge}`,
        }
      }
      // Only say "nothing changed" when somebody actually looked. If the
      // history review started after the window began, absence of a record says
      // nothing about absence of a change, and reasoning from it would invent
      // evidence out of the author having stopped reading.
      if (
        ctx.state === 'loaded'
        && leversFor(ctx, metric.resource).length > 0
        && coversWindow(ctx.context.coverage, period.from, period.to)
      ) {
        return {
          ...e,
          reason: 'No recorded change in this window touches this metric, which makes a change in who was '
            + 'measured, or something outside Poschi, the likelier account.',
        }
      }
      if (ctx.state === 'loaded' && !coversWindow(ctx.context.coverage, period.from, period.to)) {
        return {
          ...e,
          reason: `Something about the product or the process may have changed. The change history was `
            + `reviewed from ${ctx.context.coverage.reviewedFrom} to ${ctx.context.coverage.reviewedTo}, which `
            + 'does not span this window, so nothing here can be read as evidence that nothing changed.',
        }
      }
      return e
    }

    if (e.kind === 'measurement' && e.liveness !== 'live' && gaps.length > 0) {
      return { ...e, liveness: 'live' as const, reason: `${gaps[0]} Movement inside that gap is invisible.` }
    }

    return e
  })
}

export interface MetricDecision {
  metric: string
  /** What moved, in one line. */
  headline: string
  explanations: Explanation[]
}

export function decideFor(metric: PoschiMetricInput, ctx: ContextLoad, period: Period): MetricDecision {
  const current = numericValue(metric.overall)
  const previous = numericValue(metric.comparison)
  const cc = cohortComparisonOf(metric)

  const headline = previous === null
    ? `${metric.resource.replace(/_/g, ' ')}: ${formatValue(current)}, with nothing to compare it to`
    : `${metric.resource.replace(/_/g, ' ')}: ${formatValue(previous)} to ${formatValue(current)}`
      + (cc ? ` (${cc.previousLabel} n=${cc.previousN ?? 'unstated'}, ${cc.currentLabel} n=${cc.currentN ?? 'unstated'})` : '')

  return {
    metric: metric.resource,
    headline,
    explanations: sharpen(baseExplanations(metric), metric, ctx, period),
  }
}

export { EXPLANATION_ORDER }
export type { ExplanationKind }
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
cd daemon && npx vitest run src/integrations/poschi/decisions/__tests__/decide.test.ts
```

Expected: PASS, 7 tests.

- [ ] **Step 5: Commit**

```bash
git add daemon/src/integrations/poschi/decisions/
git commit -m "feat(poschi): let business context sharpen an explanation, never remove one"
```

---

## Task 7: Diagnostics — what would settle the fork

**Files:**
- Modify: `daemon/src/integrations/poschi/decisions/decide.ts`
- Test: `daemon/src/integrations/poschi/decisions/__tests__/decide.test.ts`

- [ ] **Step 1: Write the failing test**

Append to the test file:

```ts
import { diagnosticsFor, EFFORT_RANK } from '../decide.js'

describe('diagnostics', () => {
  it('offers one per live branch, and none for a ruled-out branch', () => {
    const d = decideFor(METRIC(), ABSENT, PERIOD)
    const kinds = diagnosticsFor(d.explanations, METRIC(), ABSENT, PERIOD).map((a) => a.branch)
    expect(kinds).toContain('composition')
    expect(kinds).toContain('mechanism')
    expect(kinds).toContain('external')
    expect(kinds).not.toContain('noise')   // ruled out at 4.8x
  })

  it('names the actual cohorts in the composition diagnostic', () => {
    const a = diagnosticsFor(decideFor(METRIC(), ABSENT, PERIOD).explanations, METRIC(), ABSENT, PERIOD)
      .find((x) => x.branch === 'composition')!
    expect(a.text).toContain('previous_30_days')
    expect(a.executor).toBe('claude_code')
  })

  it('dates the mechanism diagnostic when a change is known', () => {
    const ctx = CTX({
      changes: [CHANGE({ date: '2026-09-09', what: 'Reworked signup.', levers: ['provider_onboarding_flow'], scope: 'all', outcome: null })],
    })
    const d = decideFor(METRIC(), ctx, PERIOD)
    const a = diagnosticsFor(d.explanations, METRIC(), ctx, PERIOD).find((x) => x.branch === 'mechanism')!
    expect(a.text).toContain('2026-09-09')
  })

  // The intervention already happened and the data already exists.
  it('raises measuring an unmeasured change as its own action', () => {
    const ctx = CTX({
      changes: [CHANGE({ date: '2026-09-09', what: 'Reworked signup.', levers: ['provider_onboarding_flow'], scope: 'all', outcome: null })],
    })
    const d = decideFor(METRIC(), ctx, PERIOD)
    const a = diagnosticsFor(d.explanations, METRIC(), ctx, PERIOD).find((x) => x.kind === 'measure_unmeasured')
    expect(a).toBeDefined()
    expect(a!.text).toContain('recorded no outcome')
  })

  it('does not raise it when the change was already measured', () => {
    const ctx = CTX({
      changes: [CHANGE({ date: '2026-09-09', what: 'Reworked signup.', levers: ['provider_onboarding_flow'], scope: 'all', outcome: 'Activation fell 19 points.' })],
    })
    const d = decideFor(METRIC(), ctx, PERIOD)
    expect(diagnosticsFor(d.explanations, METRIC(), ctx, PERIOD)
      .some((x) => x.kind === 'measure_unmeasured')).toBe(false)
  })

  it('ranks cheaper effort first and breaks ties deterministically', () => {
    const d = decideFor(METRIC(), ABSENT, PERIOD)
    const a = diagnosticsFor(d.explanations, METRIC(), ABSENT, PERIOD)
    const b = diagnosticsFor(d.explanations, METRIC(), ABSENT, PERIOD)
    expect(a.map((x) => x.text)).toEqual(b.map((x) => x.text))
    for (let i = 1; i < a.length; i++) {
      expect(EFFORT_RANK[a[i - 1]!.effort]).toBeLessThanOrEqual(EFFORT_RANK[a[i]!.effort])
    }
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
cd daemon && npx vitest run src/integrations/poschi/decisions/__tests__/decide.test.ts
```

Expected: FAIL — `diagnosticsFor is not a function`.

- [ ] **Step 3: Write the implementation**

Append to `decide.ts`:

```ts
export type ActionKind = 'diagnostic' | 'remedial' | 'measure_unmeasured'
export type Executor = 'claude_code' | 'owner'

export interface DecisionAction {
  kind: ActionKind
  /** Which explanation this sits under. */
  branch: ExplanationKind
  /** What it would settle. Empty for a remedial, which acts rather than settles. */
  settles: ExplanationKind[]
  text: string
  executor: Executor
  effort: Effort
  /** Null when no lever backs it, which is normal for a diagnostic. */
  reversible: boolean | null
  leverId: string | null
  repoPaths: string[]
  /** The flag or config key that gates this lever, when the context names one.
   *  What a staged rollout would actually be switched on with. */
  featureFlag: string | null
  priorAttempt: { date: string; outcome: string | null } | null
}

export const EFFORT_RANK: Record<Effort, number> = {
  hours: 1, days: 2, weeks: 3, months: 4, unknown: 5,
}

/** One comparator for both pools. Ordering is total, so a report rendered twice
 *  reads the same way — the approval fingerprint depends on it. */
export function compareActions(a: DecisionAction, b: DecisionAction): number {
  if (a.settles.length !== b.settles.length) return b.settles.length - a.settles.length
  if (EFFORT_RANK[a.effort] !== EFFORT_RANK[b.effort]) return EFFORT_RANK[a.effort] - EFFORT_RANK[b.effort]
  const ar = a.reversible === false ? 1 : 0, br = b.reversible === false ? 1 : 0
  if (ar !== br) return ar - br
  const at = a.priorAttempt ? 1 : 0, bt = b.priorAttempt ? 1 : 0
  if (at !== bt) return at - bt
  return `${a.leverId ?? ''}${a.text}`.localeCompare(`${b.leverId ?? ''}${b.text}`)
}

/**
 * What would rule each live branch in or out.
 *
 * Derived from the branch type, so these exist with no context file at all —
 * which is what keeps the section useful before the owner has written one.
 */
export function diagnosticsFor(
  explanations: Explanation[], metric: PoschiMetricInput, ctx: ContextLoad, period: Period,
): DecisionAction[] {
  const live = new Set(explanations.filter((e) => e.liveness === 'live').map((e) => e.kind))
  const cc = cohortComparisonOf(metric)
  const changes = changesInWindow(ctx, metric.resource, period)
  const out: DecisionAction[] = []

  const base = {
    kind: 'diagnostic' as const,
    reversible: null,
    leverId: null,
    repoPaths: [] as string[],
    featureFlag: null,
    priorAttempt: null,
  }

  if (live.has('composition')) {
    out.push({
      ...base,
      branch: 'composition',
      settles: ['composition'],
      text: cc
        ? `Recompute ${metric.resource.replace(/_/g, ' ')} for "${cc.previousLabel}" restricted to the `
          + `characteristics present in "${cc.currentLabel}" as well. If the gap closes, the population `
          + 'changed and the product did not.'
        : `Establish whether the comparison figure for ${metric.resource.replace(/_/g, ' ')} describes the `
          + 'same population as the current one. Until that is known, nothing can be called a change.',
      executor: 'claude_code',
      effort: 'hours',
    })
  }

  if (live.has('mechanism')) {
    const c = changes[0]
    out.push({
      ...base,
      branch: 'mechanism',
      settles: ['mechanism'],
      text: c
        ? `Split the window at ${c.date} — "${c.what}" — and compare ${metric.resource.replace(/_/g, ' ')} `
          + 'either side of it. A step at that date points at the change; a gradual slope does not.'
        : `Plot ${metric.resource.replace(/_/g, ' ')} by day across the window. A step points at something `
          + 'that happened on a date; a slope does not.',
      executor: 'claude_code',
      effort: 'hours',
    })

    // The intervention already happened and the data already exists.
    for (const ch of changes.filter((x) => x.outcome === null)) {
      out.push({
        ...base,
        branch: 'mechanism',
        settles: ['mechanism'],
        text: `You shipped "${ch.what}" on ${ch.date} and recorded no outcome. Measuring it now costs no new `
          + `work — the change happened and the data exists.${ch.intended ? ` It was meant to: ${ch.intended}` : ''}`,
        kind: 'measure_unmeasured',
        executor: 'claude_code',
        effort: 'hours',
      })
    }
  }

  if (live.has('measurement')) {
    out.push({
      ...base,
      branch: 'measurement',
      settles: ['measurement'],
      text: `Confirm the event definition behind ${metric.resource.replace(/_/g, ' ')} did not change during `
        + 'the window. A renamed or re-fired event produces a movement with nothing behind it.',
      executor: 'claude_code',
      effort: 'hours',
    })
  }

  if (live.has('noise')) {
    out.push({
      ...base,
      branch: 'noise',
      settles: ['noise'],
      text: `Widen the window until ${metric.resource.replace(/_/g, ' ')} rests on enough records for the `
        + 'movement to exceed ordinary variation. Until then there may be nothing here to explain.',
      executor: 'claude_code',
      effort: 'hours',
    })
  }

  if (live.has('external')) {
    out.push({
      ...base,
      branch: 'external',
      settles: ['external'],
      text: 'Find an independently gathered series covering the same window — a market index, a channel '
        + 'report, anything not produced by Poschi. Product data cannot see outside itself.',
      executor: 'owner',
      effort: 'weeks',
    })
  }

  return out.sort(compareActions)
}
```

Add `Effort` to the `./context.js` import at the top of `decide.ts`:

```ts
import {
  activeChanges, coversWindow, isProductionScope,
  type ContextLoad, type Effort, type PoschiChange, type PoschiLever,
} from './context.js'
```

(`isRandomisedScope` joins this import in Task 8, where it is first used. Adding
it earlier would leave an unused import between commits.)

- [ ] **Step 4: Run the test to verify it passes**

```bash
cd daemon && npx vitest run src/integrations/poschi/decisions/__tests__/decide.test.ts
```

Expected: PASS, 13 tests.

- [ ] **Step 5: Commit**

```bash
git add daemon/src/integrations/poschi/decisions/
git commit -m "feat(poschi): derive what would settle each branch, including changes never measured"
```

---

## Task 8: Remedials, the causal upgrade, and the assembled decision

**Files:**
- Modify: `daemon/src/integrations/poschi/decisions/decide.ts`
- Test: `daemon/src/integrations/poschi/decisions/__tests__/decide.test.ts`

- [ ] **Step 1: Write the failing test**

Append to the test file:

```ts
import { remedialsFor, causalUpgradeFor, decideAll } from '../decide.js'

const REPORT = (metrics: PoschiMetricInput[]): PoschiReportInput => ({
  schemaVersion: '1.0', reportType: 'weekly_intelligence', reportId: 'w37',
  generatedAt: '2026-09-14T00:00:00.000Z', period: PERIOD,
  privacyLevel: 'aggregate_only', sourceSystem: 'poschi', metrics,
})

describe('remedials', () => {
  it('produces nothing without a context file, because it knows no levers', () => {
    expect(remedialsFor('provider_activation', ABSENT)).toEqual([])
  })

  it('turns a lever into an action carrying its cost, repo paths and flag', () => {
    const a = remedialsFor('provider_activation', CTX())[0]!
    expect(a.kind).toBe('remedial')
    expect(a.leverId).toBe('provider_onboarding_flow')
    expect(a.executor).toBe('claude_code')
    expect(a.effort).toBe('days')
    expect(a.repoPaths).toEqual(['apps/web/src/onboarding/**'])
    expect(a.featureFlag).toBe('provider_onboarding_v2')
    expect(a.settles).toEqual([])
  })

  it('marks a business lever as the owner's call and gives it no repo paths', () => {
    const ctx = CTX({
      levers: [LEVER({ id: 'channel_mix', name: 'Paid acquisition channel mix', kind: 'business',
        surfaces: [], repoPaths: [], effort: 'weeks', canStageRollout: false, featureFlagOrConfig: null })],
    })
    const a = remedialsFor('provider_activation', ctx)[0]!
    expect(a.executor).toBe('owner')
    expect(a.repoPaths).toEqual([])
  })

  // "Do not recommend changes against deprecated or disabled levers." Proposing
  // work against something that no longer exists wastes a run at best and
  // reintroduces removed behaviour at worst.
  it('skips a lever that is deprecated or disabled', () => {
    for (const status of ['deprecated', 'disabled']) {
      expect(remedialsFor('provider_activation', CTX({ levers: [LEVER({ status })] })), status).toEqual([])
    }
  })

  it('keeps an experimental or unknown lever, and says which it is', () => {
    for (const status of ['experimental', 'unknown']) {
      const a = remedialsFor('provider_activation', CTX({ levers: [LEVER({ status })] }))
      expect(a, status).toHaveLength(1)
      expect(a[0]!.text, status).toContain(status)
    }
  })

  // A lever the author inferred from naming is not one they confirmed exists.
  it('flags a lever that was inferred rather than verified', () => {
    const a = remedialsFor('provider_activation', CTX({ levers: [LEVER({ verification: 'inferred' })] }))[0]!
    expect(a.text).toContain('inferred')
  })

  it('carries a prior attempt rather than hiding it', () => {
    const ctx = CTX({
      changes: [CHANGE({ changeId: 'c_old', date: '2026-06-01', what: 'Reworked onboarding.',
        outcome: 'No measurable change.' })],
    })
    const a = remedialsFor('provider_activation', ctx)[0]!
    expect(a.priorAttempt).toEqual({ date: '2026-06-01', outcome: 'No measurable change.' })
  })
})

describe('the causal upgrade', () => {
  const RANDOMISED = (over: Record<string, unknown> = {}) => CHANGE({
    date: '2026-09-09', what: 'New onboarding to a random tenth of providers.',
    scope: 'random_10_percent', rolloutMechanism: 'percentage_rollout', ...over,
  })

  // The only route above correlation in this whole system.
  it('lifts a metric to quasi-experimental for a verified randomised rollout in the window', () => {
    const u = causalUpgradeFor('provider_activation', CTX({ changes: [RANDOMISED()] }), PERIOD)
    expect(u).not.toBeNull()
    expect(u!.to).toBe('quasi_experimental')
    expect(u!.changeDate).toBe('2026-09-09')
    expect(u!.limits.length).toBeGreaterThanOrEqual(3)
    expect(u!.limits.join(' ')).toContain('not designed as an experiment')
  })

  it('accepts a feature flag as the mechanism for a randomised rollout', () => {
    expect(causalUpgradeFor('provider_activation',
      CTX({ changes: [RANDOMISED({ rolloutMechanism: 'feature_flag' })] }), PERIOD)).not.toBeNull()
  })

  it('does not lift a full rollout or a named segment', () => {
    for (const scope of ['all', 'all_new_providers', 'segment:uk_only', 'unknown', 'internal_only']) {
      const ctx = CTX({ changes: [RANDOMISED({ scope })] })
      expect(causalUpgradeFor('provider_activation', ctx, PERIOD), scope).toBeNull()
    }
  })

  // A scope claiming randomisation with a mechanism that cannot randomise is a
  // contradiction in the file. The cautious reading is the one that claims less.
  it('does not lift a randomised scope whose mechanism could not have randomised', () => {
    for (const rolloutMechanism of ['direct_release', 'database_migration', 'manual_ops_change', 'unknown']) {
      const ctx = CTX({ changes: [RANDOMISED({ rolloutMechanism })] })
      expect(causalUpgradeFor('provider_activation', ctx, PERIOD), rolloutMechanism).toBeNull()
    }
  })

  // Raising the ceiling on a change nobody confirmed would let an inference
  // about the repository become a claim about causation.
  it('does not lift a change that was not verified', () => {
    for (const verification of ['inferred', 'unknown']) {
      const ctx = CTX({ changes: [RANDOMISED({ verification })] })
      expect(causalUpgradeFor('provider_activation', ctx, PERIOD), verification).toBeNull()
    }
  })

  it('does not lift a randomised rollout outside the window', () => {
    const ctx = CTX({ changes: [RANDOMISED({ date: '2026-04-01' })] })
    expect(causalUpgradeFor('provider_activation', ctx, PERIOD)).toBeNull()
  })

  // A correction that downgrades the scope must win over the original.
  it('respects a correction that says the rollout was not randomised', () => {
    const ctx = CTX({
      changes: [
        RANDOMISED({ changeId: 'c_orig' }),
        CHANGE({ changeId: 'c_fix', date: '2026-09-09', what: 'It went to everyone, not a random tenth.',
          scope: 'all', rolloutMechanism: 'direct_release', verification: 'corrected',
          correctsChangeId: 'c_orig' }),
      ],
    })
    expect(causalUpgradeFor('provider_activation', ctx, PERIOD)).toBeNull()
  })
})

describe('deciding for a whole report', () => {
  it('produces one decision per metric', () => {
    const d = decideAll(REPORT([METRIC(), METRIC({ resource: 'cancellations', segments: [] })]), ABSENT)
    expect(d.map((x) => x.metric)).toEqual(['provider_activation', 'cancellations'])
  })

  it('groups remedials under the branch they act on', () => {
    const d = decideAll(REPORT([METRIC()]), CTX())[0]!
    const mechanism = d.actionsByBranch.find((g) => g.branch === 'mechanism')!
    expect(mechanism.actions.some((a) => a.leverId === 'provider_onboarding_flow')).toBe(true)
  })

  it('surfaces one best diagnostic', () => {
    const d = decideAll(REPORT([METRIC()]), ABSENT)[0]!
    expect(d.bestDiagnostic).not.toBeNull()
    expect(d.bestDiagnostic!.kind === 'diagnostic' || d.bestDiagnostic!.kind === 'measure_unmeasured').toBe(true)
  })

  it('is deterministic across runs', () => {
    const a = JSON.stringify(decideAll(REPORT([METRIC()]), CTX()))
    const b = JSON.stringify(decideAll(REPORT([METRIC()]), CTX()))
    expect(a).toBe(b)
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
cd daemon && npx vitest run src/integrations/poschi/decisions/__tests__/decide.test.ts
```

Expected: FAIL — `remedialsFor is not a function`.

- [ ] **Step 3: Write the implementation**

First add `isRandomisedScope` to the `./context.js` import at the top of `decide.ts` — this task is where it is first used:

```ts
import {
  activeChanges, coversWindow, isProductionScope, isRandomisedScope,
  type ContextLoad, type Effort, type PoschiChange, type PoschiLever,
} from './context.js'
```

Then append to `decide.ts`:

```ts
/**
 * What could be done about a branch if it turns out to be true.
 *
 * Empty without a context file, and that is honest: FlowAgent does not know
 * what Poschi can change until somebody tells it.
 *
 * Deprecated and disabled levers are skipped outright. Everything else that is
 * less than certain — an experimental lever, one the author only inferred — is
 * kept and labelled, because a reader can weigh a caveat but cannot weigh a
 * recommendation that hid one.
 */
export function remedialsFor(metric: string, ctx: ContextLoad): DecisionAction[] {
  if (ctx.state !== 'loaded') return []

  return leversFor(ctx, metric)
    .filter((l) => l.status !== 'deprecated' && l.status !== 'disabled')
    .map((lever) => {
      const prior = activeChanges(ctx.context.changes)
        .filter((c) => c.levers.includes(lever.id) && c.outcome !== null)
        .sort((a, b) => b.date.localeCompare(a.date))[0]

      const caveats: string[] = []
      if (lever.status !== 'active') caveats.push(`this lever is recorded as ${lever.status}`)
      if (lever.verification !== 'verified') {
        caveats.push(`it was ${lever.verification} rather than verified in the repository`)
      }

      return {
        kind: 'remedial' as const,
        branch: 'mechanism' as const,
        settles: [],
        text: `${lever.name}. ${lever.what}`.trim()
          + (caveats.length ? ` (Note: ${caveats.join('; ')}.)` : ''),
        executor: lever.kind === 'code' ? ('claude_code' as const) : ('owner' as const),
        effort: lever.effort,
        reversible: lever.reversible,
        leverId: lever.id,
        repoPaths: lever.kind === 'code' ? lever.repoPaths : [],
        featureFlag: lever.featureFlagOrConfig,
        priorAttempt: prior ? { date: prior.date, outcome: prior.outcome } : null,
      }
    }).sort(compareActions)
}

export interface CausalUpgrade {
  to: 'quasi_experimental'
  changeDate: string
  changeWhat: string
  /** Why it stops here and does not reach `controlled`. */
  limits: string[]
}

/**
 * Whether a randomised partial rollout in this window lets a finding rise
 * above correlation.
 *
 * The only such route in the system. It stops at quasi-experimental and says
 * why: the rollout was not designed as an experiment, assignment was never
 * verified, and no comparison was registered in advance.
 */
export function causalUpgradeFor(metric: string, ctx: ContextLoad, period: Period): CausalUpgrade | null {
  const change = changesInWindow(ctx, metric, period).find((c) =>
    // Three conditions, and all three have to hold. The scope has to say people
    // were assigned at random. The mechanism has to be one that could actually
    // do that — a scope reading "random_10_percent" against a direct release is
    // a contradiction in the file, and the reading that claims less wins. And
    // the record has to be verified, or an inference about the repository would
    // become a claim about causation.
    isRandomisedScope(c.scope)
    && (c.rolloutMechanism === 'percentage_rollout' || c.rolloutMechanism === 'feature_flag')
    && c.verification === 'verified')
  if (!change) return null
  return {
    to: 'quasi_experimental',
    changeDate: change.date,
    changeWhat: change.what,
    limits: [
      'The rollout was not designed as an experiment, so nothing was decided in advance about what would '
        + 'count as a result.',
      `Assignment was recorded in the context file as "${change.scope}" via ${change.rolloutMechanism}, but `
        + 'has not been verified against the rollout itself.',
      'No comparison was registered before the change shipped, so the figures were chosen after seeing them.',
    ],
  }
}
```

Replace the `MetricDecision` interface and `decideFor` with:

```ts
export interface MetricDecision {
  metric: string
  headline: string
  explanations: Explanation[]
  /** The cheapest thing that separates the live branches. Null when none is live. */
  bestDiagnostic: DecisionAction | null
  /** Every action, grouped under the branch it belongs to, in EXPLANATION_ORDER. */
  actionsByBranch: Array<{ branch: ExplanationKind; actions: DecisionAction[] }>
  causalUpgrade: CausalUpgrade | null
  /** Set when a context file loaded but named no lever for this metric.
   *
   *  The join is `lever.affects[]` against the report's `metric.resource`, and
   *  a typo on either side produces a context that loads cleanly, warns about
   *  nothing, and yields no remedial actions at all. Without this the reader
   *  sees a thin section and no reason for it — the failure looks exactly like
   *  "there is nothing to do". */
  leverGapNote: string | null
}

export function decideFor(metric: PoschiMetricInput, ctx: ContextLoad, period: Period): MetricDecision {
  const current = numericValue(metric.overall)
  const previous = numericValue(metric.comparison)
  const cc = cohortComparisonOf(metric)

  const headline = previous === null
    ? `${metric.resource.replace(/_/g, ' ')}: ${formatValue(current)}, with nothing to compare it to`
    : `${metric.resource.replace(/_/g, ' ')}: ${formatValue(previous)} to ${formatValue(current)}`
      + (cc ? ` (${cc.previousLabel} n=${cc.previousN ?? 'unstated'}, ${cc.currentLabel} n=${cc.currentN ?? 'unstated'})` : '')

  const explanations = sharpen(baseExplanations(metric), metric, ctx, period)
  const diagnostics = diagnosticsFor(explanations, metric, ctx, period)
  const remedials = remedialsFor(metric.resource, ctx)

  const live = new Set(explanations.filter((e) => e.liveness === 'live').map((e) => e.kind))
  const all = [...diagnostics, ...remedials]
  const actionsByBranch = EXPLANATION_ORDER
    .filter((b) => live.has(b))
    .map((branch) => ({ branch, actions: all.filter((a) => a.branch === branch).sort(compareActions) }))
    .filter((g) => g.actions.length > 0)

  return {
    metric: metric.resource,
    headline,
    explanations,
    // Ranked among diagnostics only. Ranking them against remedials would put a
    // diagnostic above everything, since only a diagnostic settles a branch —
    // and a report that answers every question with "go measure it" is the
    // problem this replaces.
    bestDiagnostic: diagnostics[0] ?? null,
    actionsByBranch,
    causalUpgrade: causalUpgradeFor(metric.resource, ctx, period),
    leverGapNote: ctx.state === 'loaded' && leversFor(ctx, metric.resource).length === 0
      ? `No lever in the business context names "${metric.resource}" in its \`affects\` list, so nothing `
        + 'here knows what could be changed about it. Either no lever touches this metric, or the identifier '
        + 'does not match the one Poschi sends.'
      : null,
  }
}

export function decideAll(report: PoschiReportInput, ctx: ContextLoad): MetricDecision[] {
  return report.metrics.map((m) => decideFor(m, ctx, report.period))
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
cd daemon && npx vitest run src/integrations/poschi/decisions/__tests__/decide.test.ts
```

Expected: PASS, 24 tests.

- [ ] **Step 5: Commit**

```bash
git add daemon/src/integrations/poschi/decisions/
git commit -m "feat(poschi): actions under each branch, and the one route above correlation"
```

---

## Task 9: Render the section

**Files:**
- Create: `daemon/src/integrations/poschi/decisions/render.ts`
- Test: `daemon/src/integrations/poschi/decisions/__tests__/render.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// daemon/src/integrations/poschi/decisions/__tests__/render.test.ts
//
// The section a reader sees. Two properties: an absent context file and a
// refused one must render DIFFERENTLY, and neither may render as silence.

import { describe, it, expect } from 'vitest'
import { renderDecisionLines, decisionStrings, contextNote, NO_CONTEXT_NOTE } from '../render.js'
import { decideAll } from '../decide.js'
import { CTX, CHANGE, LEVER, METRIC, REPORT, ABSENT, REFUSED } from './fixtures.js'

const text = (ctx: ContextLoad, metrics = [METRIC()]) =>
  renderDecisionLines(decideAll(REPORT(metrics), ctx), contextNote(ctx)).join('\n')

describe('rendering the section', () => {
  it('states the fork and that the data does not settle it', () => {
    const t = text(ABSENT)
    expect(t).toContain('provider activation')
    expect(t).toContain('fit this data equally well')
    expect(t).toContain('previous_30_days')
  })

  it('reports noise as a magnitude, never as significance', () => {
    const t = text(ABSENT)
    expect(t).toContain('ordinarily seen at this sample size')
    expect(t.toLowerCase()).not.toContain('significant')
    expect(t).not.toContain('p =')
    expect(t).not.toContain('p-value')
  })

  it('names a branch it could not assess rather than dropping it', () => {
    const t = text(ABSENT)
    expect(t).toContain('Cannot be assessed')
  })

  // The failure mode this codebase has hit before.
  it('renders an absent context file differently from a refused one', () => {
    const absent = text(ABSENT)
    const refused = text(REFUSED)
    expect(absent).not.toBe(refused)
    expect(absent).toContain(NO_CONTEXT_NOTE)
    expect(refused).toContain('was refused')
    expect(refused).toContain('constraints[0]')
  })

  it('still gives diagnostic actions with no context file', () => {
    expect(text(ABSENT)).toContain('Cheapest thing that separates')
  })

  // The quietest failure available: a context file that loads, warns about
  // nothing, and produces no actions because an identifier does not match.
  // Without this the section looks thin and gives no reason for it.
  it('says when a loaded context names no lever for a metric', () => {
    const ctx = CTX({ levers: [LEVER({ affects: ['provider_retention'] })] })
    const t = text(ctx)
    expect(t).toContain('provider_activation')
    expect(t).toContain('does not match the one Poschi sends')
  })

  it('says nothing of the sort when a lever does match', () => {
    expect(text(CTX())).not.toContain('does not match the one Poschi sends')
  })

  it('marks a business decision as the owner\'s call', () => {
    const ctx = CTX({ levers: [LEVER({ id: 'channel_mix', name: 'Paid channel mix', kind: 'business', surfaces: [], repoPaths: [], effort: 'weeks', canStageRollout: false, featureFlagOrConfig: null })] })
    expect(text(ctx)).toContain('Your call')
  })

  it('shows a prior attempt next to the action', () => {
    const ctx = CTX({ changes: [CHANGE({ changeId: 'c_old', date: '2026-06-01', what: 'Reworked onboarding.', outcome: 'No measurable change.' })] })
    expect(text(ctx)).toContain('Tried 2026-06-01')
    expect(text(ctx)).toContain('No measurable change.')
  })

  it('says there is nothing to decide when there are no metrics', () => {
    expect(text(ABSENT, [])).toContain('no metrics')
  })

  it('exposes every rendered string for the PII scan', () => {
    const paths = decisionStrings(decideAll(REPORT(), CTX)).map(([p]) => p)
    expect(paths.some((p) => p.includes('headline'))).toBe(true)
    expect(paths.some((p) => p.includes('action'))).toBe(true)
  })

  it('is deterministic', () => {
    expect(text(CTX)).toBe(text(CTX))
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
cd daemon && npx vitest run src/integrations/poschi/decisions/__tests__/render.test.ts
```

Expected: FAIL — `Failed to resolve import "../render.js"`.

- [ ] **Step 3: Write the implementation**

```ts
// daemon/src/integrations/poschi/decisions/render.ts
//
// The section as lines, shared by the markdown and PDF renderers.
//
// One source for both, because the honesty properties have to hold in either
// format or they hold in neither — a reader given the PDF must be able to tell
// a branch that was checked and excluded from one nobody could check.
//
// ── Noise is reported as a magnitude ────────────────────────────────────────
//
// "About 4.8x the variation ordinarily seen at this sample size" is a size
// comparison. It is not a significance test, there is no p-value behind it and
// no hypothesis was stated in advance, so nothing here may use that vocabulary.

import { EXPLANATION_LABEL, type Explanation } from './explanations.js'
import type { ContextLoad } from './context.js'
import type { DecisionAction, MetricDecision } from './decide.js'

export const SECTION_TITLE = 'What to consider next'

export const NO_CONTEXT_NOTE =
  'No business context is configured, so only diagnostic actions could be derived. '
  + 'What Poschi could do about any of this is not something the report data contains.'

/**
 * What to say about the context file itself.
 *
 * Exported and computed at draft time rather than at render time: the renderers
 * are pure functions of the record, and a renderer that re-read the file could
 * describe a different file from the one the decisions were built from.
 */
export function contextNote(ctx: ContextLoad): string[] {
  switch (ctx.state) {
    case 'loaded':
      return ctx.warnings.length
        ? [`Business context loaded with ${ctx.warnings.length} warning(s): ${ctx.warnings.join('; ')}`]
        : []
    case 'absent':
      return [NO_CONTEXT_NOTE]
    case 'malformed':
      return [`The business context file at ${ctx.path} could not be read (${ctx.detail}), so only diagnostic `
        + 'actions could be derived.']
    case 'refused':
      return [
        `The business context file at ${ctx.path} was refused because it carries what looks like personal `
        + 'data, so only diagnostic actions could be derived. Fix and re-supply it:',
        ...ctx.rejections.slice(0, 5).map((r) => `  - ${r.path}: ${r.detail}`),
      ]
  }
}

function costOf(a: DecisionAction): string {
  const bits = [
    a.executor === 'claude_code' ? 'Claude Code' : 'Your call',
    a.effort === 'unknown' ? 'effort unstated' : a.effort,
  ]
  if (a.reversible === true) bits.push('reversible')
  if (a.reversible === false) bits.push('NOT reversible')
  return bits.join(' · ')
}

function explanationLines(explanations: Explanation[]): string[] {
  const live = explanations.filter((e) => e.liveness === 'live')
  const out: string[] = []

  if (live.length === 0) {
    out.push('No explanation is left open for this metric.')
    return out
  }

  out.push(`${live.length} explanation(s) fit this data equally well. Nothing here separates them:`)
  for (const e of live) {
    out.push(`  - ${EXPLANATION_LABEL[e.kind]}${e.isDefault ? ' (default)' : ''} — ${e.reason}`)
  }

  const excluded = explanations.filter((e) => e.liveness === 'ruled_out')
  for (const e of excluded) out.push(`Ruled out: ${EXPLANATION_LABEL[e.kind].toLowerCase()} — ${e.reason}`)

  const unknown = explanations.filter((e) => e.liveness === 'undetermined')
  for (const e of unknown) {
    out.push(`Cannot be assessed: ${EXPLANATION_LABEL[e.kind].toLowerCase()} — ${e.reason}`)
  }
  return out
}

/**
 * The section as lines.
 *
 * Takes the context note rather than the context, so a renderer never touches
 * the filesystem and the note always describes the file the decisions were
 * actually built from.
 */
export function renderDecisionLines(decisions: MetricDecision[], note: string[] = []): string[] {
  const out: string[] = [...note]
  if (out.length) out.push('')

  if (decisions.length === 0) {
    out.push('This report carries no metrics, so there is nothing to decide about.')
    return out
  }

  for (const d of decisions) {
    out.push(d.headline, '')
    out.push(...explanationLines(d.explanations), '')

    if (d.leverGapNote) out.push(d.leverGapNote, '')

    if (d.causalUpgrade) {
      out.push(
        `A randomised rollout on ${d.causalUpgrade.changeDate} — "${d.causalUpgrade.changeWhat}" — makes this `
        + 'the one finding here entitled to more than "these moved together". It still stops short of a '
        + 'controlled result:',
        ...d.causalUpgrade.limits.map((l) => `  - ${l}`),
        '',
      )
    }

    if (d.bestDiagnostic) {
      out.push('Cheapest thing that separates them', `  ${d.bestDiagnostic.text}`,
        `  ${costOf(d.bestDiagnostic)}`, '')
    }

    for (const group of d.actionsByBranch) {
      const actions = group.actions.filter((a) => a !== d.bestDiagnostic)
      if (actions.length === 0) continue
      out.push(`If "${EXPLANATION_LABEL[group.branch].toLowerCase()}"`)
      for (const a of actions) {
        out.push(`  ${a.text}`, `  ${costOf(a)}`)
        if (a.priorAttempt) {
          out.push(`  Tried ${a.priorAttempt.date}: ${a.priorAttempt.outcome ?? 'outcome never recorded'}`)
        }
      }
      out.push('')
    }
  }
  return out
}

/** Every free-text string this section will render, for the PII scan.
 *
 *  Defence in depth: the context file was gated at load, and is gated again
 *  here because a lever name reaching a PDF is the same exposure however it
 *  arrived. */
export function decisionStrings(decisions: MetricDecision[]): Array<[string, string]> {
  return decisions.flatMap((d, i) => [
    [`decisions[${i}].headline`, d.headline] as [string, string],
    ...d.explanations.map((e, j) => [`decisions[${i}].explanation[${j}]`, e.reason] as [string, string]),
    ...(d.causalUpgrade ? [[`decisions[${i}].upgrade`, d.causalUpgrade.changeWhat] as [string, string]] : []),
    ...(d.leverGapNote ? [[`decisions[${i}].leverGap`, d.leverGapNote] as [string, string]] : []),
    ...d.actionsByBranch.flatMap((g, j) => g.actions.flatMap((a, k) => [
      [`decisions[${i}].action[${j}.${k}]`, a.text] as [string, string],
      ...(a.priorAttempt?.outcome
        ? [[`decisions[${i}].action[${j}.${k}].prior`, a.priorAttempt.outcome] as [string, string]]
        : []),
    ])),
  ])
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
cd daemon && npx vitest run src/integrations/poschi/decisions/__tests__/render.test.ts
```

Expected: PASS, 11 tests.

- [ ] **Step 5: Commit**

```bash
git add daemon/src/integrations/poschi/decisions/
git commit -m "feat(poschi): render the decision section, with absence distinct from refusal"
```

---

## Task 10: Carry decisions on the report and replace `recommendationsFrom`

One engine, not two. A parallel recommendation path would drift — the bug class that has already bitten this integration twice.

**Files:**
- Modify: `daemon/src/integrations/poschi/reports/types.ts`
- Modify: `daemon/src/integrations/poschi/analysis.ts:253-286` (`recommendationsFrom`) and `:288-324` (`buildReportDraft`)
- Test: `daemon/src/integrations/poschi/__tests__/analysis.test.ts`

- [ ] **Step 1: Write the failing test**

Append to `daemon/src/integrations/poschi/__tests__/analysis.test.ts`:

```ts
import { recommendationsFromDecisions } from '../analysis.js'
import { decideAll } from '../decisions/decide.js'
import { CTX } from '../decisions/__tests__/fixtures.js'

describe('recommendations now come from the decisions', () => {
  const METRIC_A = {
    resource: 'provider_activation',
    metricDefinition: 'Share of registering providers reaching a first booking.',
    sampleSize: 318, validity: 'usable' as const,
    overall: { rate: 0.42 }, comparison: { rate: 0.61 },
    segments: [
      { cohort: 'last_30_days', rate: 0.42, n: 318 },
      { cohort: 'previous_30_days', rate: 0.61, n: 294 },
    ],
    dataQuality: { missingDataNotes: [], trackingNotes: [], privacyLevel: 'aggregate_only' },
  }
  const INPUT = {
    schemaVersion: '1.0', reportType: 'weekly_intelligence', reportId: 'w37',
    generatedAt: '2026-09-14T00:00:00.000Z',
    period: { from: '2026-09-06', to: '2026-09-13', timezone: 'Europe/London' },
    privacyLevel: 'aggregate_only', sourceSystem: 'poschi', metrics: [METRIC_A],
  }
  const ABSENT = { state: 'absent' as const, path: '/nowhere' }

  it('names the actual cohorts rather than substituting a metric into a template', () => {
    const r = recommendationsFromDecisions(decideAll(INPUT as any, ABSENT))
    expect(r.length).toBeGreaterThan(0)
    expect(r.map((x) => x.action).join(' ')).toContain('previous_30_days')
  })

  it('requires approval on everything, as before', () => {
    for (const x of recommendationsFromDecisions(decideAll(INPUT as any, ABSENT))) {
      expect(x.requiresApproval).toBe(true)
    }
  })

  it('says nothing is recommended rather than returning an empty list', () => {
    const empty = { ...INPUT, metrics: [] }
    const r = recommendationsFromDecisions(decideAll(empty as any, ABSENT))
    expect(r).toHaveLength(1)
    expect(r[0]!.action).toContain('No action')
    expect(r[0]!.requiresApproval).toBe(false)
  })

  it('puts the decisions on the draft, and the recommendations agree with them', () => {
    const draft = buildReportDraft({ report: INPUT as any, agentId: 'poschi-intelligence', context: ABSENT })
    expect(draft.decisions).toHaveLength(1)
    expect(draft.decisions![0]!.metric).toBe('provider_activation')
    // Derived from one call, so they cannot disagree.
    expect(draft.recommendations.map((r) => r.action))
      .toEqual(recommendationsFromDecisions(draft.decisions!).map((r) => r.action))
  })

  // Written once at draft time, so a renderer never has to open the file and
  // cannot end up describing a different one.
  it('records the context note on the draft', () => {
    const draft = buildReportDraft({ report: INPUT as any, agentId: 'poschi-intelligence', context: ABSENT })
    expect(draft.decisionContextNote!.join(' ')).toContain('No business context is configured')
  })

  // What a metric cannot see is true of every week it appears in, so it belongs
  // on the report rather than being rediscovered each time.
  it('carries a metric's known limitations into the report limitations', () => {
    const draft = buildReportDraft({ report: INPUT as any, agentId: 'poschi-intelligence', context: CTX() })
    expect(draft.limitations.join(' ')).toContain('Offline bookings arranged outside Poschi are not counted')
  })

  it('carries the owner constraints onto the draft', () => {
    const draft = buildReportDraft({ report: INPUT as any, agentId: 'poschi-intelligence', context: CTX() })
    expect(draft.decisionConstraints).toContain('One developer is available for Poschi work.')
  })

  it('gives a remedial recommendation the repo paths its lever named', () => {
    const draft = buildReportDraft({ report: INPUT as any, agentId: 'poschi-intelligence', context: CTX() })
    const remedial = draft.recommendations.find((r) => (r.repoPaths ?? []).length > 0)
    expect(remedial!.repoPaths).toEqual(['apps/web/src/onboarding/**'])
    expect(remedial!.featureFlag).toBe('provider_onboarding_v2')
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
cd daemon && npx vitest run src/integrations/poschi/__tests__/analysis.test.ts
```

Expected: FAIL — `recommendationsFromDecisions is not a function`.

- [ ] **Step 3: Write the implementation**

In `reports/types.ts`, add to `PoschiIntelligenceReport` immediately after `recommendations`:

```ts
  /** The decisions behind the recommendations — the explanations that fit, and
   *  the actions under each. Carried on the record so both renderers stay pure
   *  and neither has to re-read the context file. */
  decisions?: import('../decisions/decide.js').MetricDecision[]

  /** What to say about the business context file: absent, refused, or loaded
   *  with warnings. On the record for the same reason — a renderer that re-read
   *  the file could describe a different file from the one these decisions were
   *  built from, and "no context is configured" must reach the page. */
  decisionContextNote?: string[]

  /** What the owner said must not be proposed, flattened from the context
   *  file's constraints. Carried so the Claude Code prompts can refuse work
   *  that breaks them without the renderers reading the file. */
  decisionConstraints?: string[]
```

And to `ReportRecommendation`, so a handoff knows where its own work would land:

```ts
  /** Where in the repository this would land, when a lever named it. Optional:
   *  a recommendation derived without a context file has no repository. */
  repoPaths?: string[]
  /** The flag gating that area, when one is recorded. What a staged rollout
   *  would actually be switched on with. */
  featureFlag?: string | null
```

In `analysis.ts`, **delete** `recommendationsFrom` (lines 245-279, including its doc comment) and add:

```ts
/**
 * Recommendations, flattened out of the decisions.
 *
 * One engine. The section and this list are derived from the same call, so they
 * cannot drift — a parallel recommendation path is the bug class that has
 * already bitten this integration twice.
 *
 * Still only ever "find out" or "consider", never "do". Recommending a change
 * on observational data is the move the causal ladder exists to prevent.
 */
export function recommendationsFromDecisions(decisions: MetricDecision[]): ReportRecommendation[] {
  const out: ReportRecommendation[] = []

  for (const d of decisions) {
    if (d.bestDiagnostic) {
      out.push({
        action: `${d.headline} — ${d.bestDiagnostic.text}`,
        priority: d.causalUpgrade ? 'high' : 'medium',
        requiresApproval: true,
      })
    }
    for (const group of d.actionsByBranch) {
      for (const a of group.actions.filter((x) => x.kind === 'remedial')) {
        out.push({
          action: `If "${EXPLANATION_LABEL[group.branch].toLowerCase()}": ${a.text}`,
          priority: a.effort === 'hours' || a.effort === 'days' ? 'medium' : 'low',
          requiresApproval: true,
          repoPaths: a.repoPaths,
          featureFlag: a.featureFlag,
        })
      }
    }
  }

  if (out.length === 0) {
    out.push({
      action: 'No action is recommended from this report. Nothing here is left open in a way the data can '
        + 'narrow, and nothing is known about what could be changed.',
      priority: 'low',
      requiresApproval: false,
    })
  }
  return out
}
```

Add the imports at the top of `analysis.ts`:

```ts
import { decideAll, type MetricDecision } from './decisions/decide.js'
import { EXPLANATION_LABEL } from './decisions/explanations.js'
import type { ContextLoad } from './decisions/context.js'
```

Change `buildReportDraft`'s signature and body:

```ts
export function buildReportDraft(input: {
  report: PoschiReportInput
  agentId: string
  now?: Date
  id?: string
  version?: number
  /** Absent when the caller has no context file. The draft says so rather than
   *  rendering a thinner section with no explanation. */
  context?: ContextLoad
}): PoschiIntelligenceReport {
```

and inside it, replace the `observations` line and the `recommendations` field:

```ts
  const observations = report.metrics.map(observationFrom)
  const context: ContextLoad = input.context ?? { state: 'absent', path: POSCHI_CONTEXT_PATH }
  const decisions = decideAll(report, context)
```

```ts
    recommendations: recommendationsFromDecisions(decisions),
    decisions,
    decisionContextNote: contextNote(context),
    decisionConstraints: context.state === 'loaded'
      ? context.context.constraints.map((c) => c.description)
      : [],
```

and extend `limitationsFrom`'s output with what the metrics themselves cannot
see. A metric's blind spot is a property of the metric, not of any one week's
figures, so it belongs on every report that carries that metric:

```ts
    limitations: [
      ...limitationsFrom(report),
      ...(context.state === 'loaded'
        ? context.context.metricDefinitions
            .filter((m) => report.metrics.some((x) => x.resource === m.id))
            .flatMap((m) => m.knownLimitations.map((k) => `${m.name}: ${k}`))
        : []),
    ],
```

Add the remaining imports:

```ts
import { POSCHI_CONTEXT_PATH, type ContextLoad } from './decisions/context.js'
import { contextNote } from './decisions/render.js'
```

- [ ] **Step 4: Run the tests to verify they pass**

```bash
cd daemon && npx vitest run src/integrations/poschi/
```

Expected: PASS. Any existing test asserting the old template wording will fail — update those assertions to the new derived text rather than reinstating the template.

- [ ] **Step 5: Commit**

```bash
git add daemon/src/integrations/poschi/
git commit -m "refactor(poschi): derive recommendations from the decisions, one engine not two"
```

---

## Task 11: The markdown section

**Files:**
- Modify: `daemon/src/integrations/poschi/reports/markdown.ts:63` (the scan list) and `:179` (before the handoff section)
- Test: `daemon/src/integrations/poschi/reports/__tests__/fileToDocuments.test.ts`

- [ ] **Step 1: Write the failing test**

Append to the `describe('the markdown rendering', ...)` block:

```ts
  it('carries the decision section', () => {
    const r = renderReportMarkdown(REPORT({
      decisions: [{
        metric: 'provider_activation',
        headline: 'provider activation: 61% to 42% (previous_30_days n=294, last_30_days n=318)',
        explanations: [
          { kind: 'composition', liveness: 'live', isDefault: true, reason: 'The comparison is between two different groups.' },
          { kind: 'noise', liveness: 'ruled_out', isDefault: false, reason: 'The movement is about 4.8x the variation ordinarily seen at this sample size.' },
        ],
        bestDiagnostic: {
          kind: 'diagnostic', branch: 'composition', settles: ['composition'],
          text: 'Recompute for the earlier cohort restricted to the channels present in both windows.',
          executor: 'claude_code', effort: 'hours', reversible: null,
          leverId: null, repoPaths: [], priorAttempt: null,
        },
        actionsByBranch: [],
        causalUpgrade: null,
      }] as any,
    }))
    expect(r.ok, r.ok ? '' : JSON.stringify(r.rejections)).toBe(true)
    if (!r.ok) return
    expect(r.markdown).toContain('## What to consider next')
    expect(r.markdown).toContain('previous_30_days')
    expect(r.markdown).toContain('Cheapest thing that separates')
  })

  it('states the absence of a decision section rather than dropping it', () => {
    const r = renderReportMarkdown(REPORT({ decisions: undefined }))
    expect(r.ok && r.markdown).toContain('## What to consider next')
    expect(r.ok && r.markdown).toContain('No decisions were derived')
  })

  // The note is written at draft time and carried on the record. If the
  // renderer dropped it, "no business context is configured" would never reach
  // a reader and the section would just look thin.
  it('carries the context note off the record onto the page', () => {
    const r = renderReportMarkdown(REPORT({
      decisions: [{
        metric: 'x', headline: 'x: 1 to 2',
        explanations: [{ kind: 'mechanism', liveness: 'live', isDefault: false, reason: 'Something may have changed.' }],
        bestDiagnostic: null, actionsByBranch: [], causalUpgrade: null,
      }] as any,
      decisionContextNote: ['No business context is configured, so only diagnostic actions could be derived.'],
    }))
    expect(r.ok && r.markdown).toContain('No business context is configured')
  })

  it('refuses personal data that arrived through the decision section', () => {
    const r = renderReportMarkdown(REPORT({
      decisions: [{
        metric: 'x', headline: 'x',
        explanations: [{ kind: 'mechanism', liveness: 'live', isDefault: false, reason: 'Ask aisha@salon.example.' }],
        bestDiagnostic: null, actionsByBranch: [], causalUpgrade: null,
      }] as any,
    }))
    expect(r.ok).toBe(false)
  })
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
cd daemon && npx vitest run src/integrations/poschi/reports/__tests__/fileToDocuments.test.ts
```

Expected: FAIL — the markdown has no `## What to consider next`.

- [ ] **Step 3: Write the implementation**

In `markdown.ts`, add the imports:

```ts
import { renderDecisionLines, decisionStrings, SECTION_TITLE } from '../decisions/render.js'
```

Add to the `scanned` array, immediately after `...handoffStrings(handoffs),`:

```ts
    ...decisionStrings(report.decisions ?? []),
```

Insert before the `out.push('', '## Claude Code implementation handoff', '')` line:

```ts
  out.push('', `## ${SECTION_TITLE}`, '')
  if (!report.decisions || report.decisions.length === 0) {
    out.push('_No decisions were derived for this report version._')
  } else {
    // The note came off the record, written when the context file was read at
    // draft time. Nothing is re-read here — a renderer that opened the file
    // could describe a different file from the one these decisions came from.
    out.push(...renderDecisionLines(report.decisions, report.decisionContextNote ?? []))
  }
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
cd daemon && npx vitest run src/integrations/poschi/reports/__tests__/fileToDocuments.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add daemon/src/integrations/poschi/reports/markdown.ts daemon/src/integrations/poschi/reports/__tests__/
git commit -m "feat(poschi): render the decision section in the markdown report"
```

---

## Task 12: The PDF section and render parity

**Files:**
- Modify: `daemon/src/integrations/poschi/reports/pdf.ts:560` (before the handoff heading)
- Test: `daemon/src/integrations/poschi/reports/__tests__/pdf.test.ts`

- [ ] **Step 1: Write the failing test**

Append to `daemon/src/integrations/poschi/reports/__tests__/pdf.test.ts`. It already
has `textOf(bytes: Buffer): string` at line 70 — synchronous, inflating every
Flate stream and decoding both the `<hex> Tj` and `(literal) Tj` operators — and
a `REPORT(over)` fixture at line 16. Both are reused below.

```ts
describe('the decision section in the PDF', () => {
  const WITH_DECISIONS = () => REPORT({
    decisions: [{
      metric: 'provider_activation',
      headline: 'provider activation: 61% to 42% (previous_30_days n=294, last_30_days n=318)',
      explanations: [
        { kind: 'composition', liveness: 'live', isDefault: true, reason: 'The comparison is between two different groups, not the same one measured twice.' },
      ],
      bestDiagnostic: {
        kind: 'diagnostic', branch: 'composition', settles: ['composition'],
        text: 'Recompute for the earlier cohort restricted to the channels present in both windows.',
        executor: 'claude_code', effort: 'hours', reversible: null,
        leverId: null, repoPaths: [], priorAttempt: null,
      },
      actionsByBranch: [], causalUpgrade: null,
    }] as any,
  })

  it('renders the section', async () => {
    const r = await renderReportPdf({ report: WITH_DECISIONS() })
    expect(r.ok, r.ok ? '' : JSON.stringify(r.rejections)).toBe(true)
    if (!r.ok) return
    const t = textOf(r.bytes)
    expect(t).toContain('What to consider next')
    expect(t).toContain('Cheapest thing that separates')
  })

  it('states the absence rather than dropping the heading', async () => {
    const r = await renderReportPdf({ report: REPORT({ decisions: undefined }) })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(textOf(r.bytes)).toContain('What to consider next')
  })

  // A property holding in one format and not the other holds in neither.
  it('renders the same section headings as the markdown', async () => {
    const report = WITH_DECISIONS()
    const md = renderReportMarkdown(report)
    expect(md.ok).toBe(true)
    if (!md.ok) return
    const headings = [...md.markdown.matchAll(/^## (.+)$/gm)].map((m) => m[1]!)
    const r = await renderReportPdf({ report })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const t = textOf(r.bytes)
    for (const h of headings) expect(t, h).toContain(h)
  })
})
```

Add `import { renderReportMarkdown } from '../markdown.js'` to that test file if it is not already imported.

- [ ] **Step 2: Run the test to verify it fails**

```bash
cd daemon && npx vitest run src/integrations/poschi/reports/__tests__/pdf.test.ts
```

Expected: FAIL — the PDF has no "What to consider next".

- [ ] **Step 3: Write the implementation**

In `pdf.ts`, add the import:

```ts
import { renderDecisionLines, decisionStrings, SECTION_TITLE } from '../decisions/render.js'
```

Insert immediately before `w.heading('Claude Code implementation handoff')`:

```ts
  // ── What to consider next ──
  w.heading(SECTION_TITLE)
  if (!report.decisions || report.decisions.length === 0) {
    w.text('No decisions were derived for this report version.', { font: fonts.italic, colour: INK.muted })
  } else {
    for (const line of renderDecisionLines(report.decisions, report.decisionContextNote ?? [])) {
      if (line === '') { w.text('', { gapAfter: 4 }); continue }
      const indented = line.startsWith('  ')
      w.text(line.trim(), {
        font: indented ? fonts.regular : fonts.bold,
        colour: indented ? INK.body : INK.heading,
        gapAfter: 2,
      })
    }
  }
```

Add the PII scan for decision strings wherever `pdf.ts` assembles its scanned strings — find the existing `handoffStrings(` call in the rejection scan and add beside it:

```ts
    ...decisionStrings(report.decisions ?? []),
    ...(report.decisionContextNote ?? []).map((n, i) => [`decisionContextNote[${i}]`, n] as [string, string]),
```

Add the same two lines to `markdown.ts`'s `scanned` array — the context note is
owner-written text from the constraints and gap lists, so it gets scanned at
render time as well as at load time.

- [ ] **Step 4: Run the test to verify it passes**

```bash
cd daemon && npx vitest run src/integrations/poschi/reports/__tests__/pdf.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add daemon/src/integrations/poschi/reports/pdf.ts daemon/src/integrations/poschi/reports/__tests__/
git commit -m "feat(poschi): render the decision section in the PDF, with heading parity asserted"
```

---

## Task 13: Repo paths and constraints in the Claude Code prompt

**Files:**
- Modify: `daemon/src/integrations/poschi/reports/handoff.ts:565` (`buildHandoff`) and `:585` (`buildHandoffs`)
- Test: `daemon/src/integrations/poschi/reports/__tests__/handoff.test.ts`

- [ ] **Step 1: Write the failing test**

Append to `daemon/src/integrations/poschi/reports/__tests__/handoff.test.ts`:

```ts
describe('handoff prompts carry the repository context', () => {
  const OPTS = {
    repoPaths: ['apps/web/src/onboarding/**'],
    featureFlag: 'provider_onboarding_v2',
    // Already flattened to strings by the caller — handoff.ts takes text, not
    // the context file's shape, so it stays independent of that schema.
    constraints: ['One developer.', 'No database migrations this quarter.'],
  }

  it('names the files to look at', () => {
    const h = buildHandoffs(REPORT(), OPTS)[0]!
    expect(h.prompt).toContain('apps/web/src/onboarding/**')
  })

  // A staged rollout is the only thing that can lift a finding above
  // correlation, and it needs the flag to go through.
  it('names the feature flag that would gate a staged rollout', () => {
    expect(buildHandoffs(REPORT(), OPTS)[0]!.prompt).toContain('provider_onboarding_v2')
  })

  it('carries the owner constraints, so it cannot propose work they cannot do', () => {
    const h = buildHandoffs(REPORT(), OPTS)[0]!
    expect(h.prompt).toContain('No database migrations this quarter.')
  })

  it('still builds a prompt with no repository context at all', () => {
    const h = buildHandoffs(REPORT())[0]!
    expect(h.prompt.length).toBeGreaterThan(100)
    expect(h.prompt).not.toContain('undefined')
  })

  // A not-ready handoff is a fixed refusal and must stay verbatim.
  it('leaves the not-ready block untouched', () => {
    const h = buildHandoffs(REPORT({ criticReview: undefined }), OPTS)[0]!
    expect(h.readiness.kind).toBe('not_ready')
    expect(h.prompt).toContain('Not Ready for Implementation')
    expect(h.prompt).not.toContain('apps/web/src/onboarding/**')
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
cd daemon && npx vitest run src/integrations/poschi/reports/__tests__/handoff.test.ts
```

Expected: FAIL — the prompt contains no repo path.

- [ ] **Step 3: Write the implementation**

Widen the options type on both functions:

```ts
export interface HandoffOptions {
  ownerApprovedScope?: boolean
  /** Files the change would touch, from the context file's lever. */
  repoPaths?: string[]
  /** The flag or config key gating the lever, when one is recorded. */
  featureFlag?: string | null
  /** What the owner said must not be proposed. Plain strings: this module takes
   *  text rather than the context file's shape, so it does not move when that
   *  schema does. */
  constraints?: string[]
}

export function buildHandoff(
  report: PoschiIntelligenceReport,
  recommendation: ReportRecommendation,
  opts: HandoffOptions = {},
): Handoff {
```

```ts
export function buildHandoffs(
  report: PoschiIntelligenceReport,
  opts: HandoffOptions = {},
): Handoff[] {
  return report.recommendations.map((r) => buildHandoff(report, r, opts))
}
```

In `validationPrompt` and `implementationPrompt`, thread `opts` through and append this block to each prompt body, immediately before the existing `HANDOFF_CONSTRAINTS` block. `notReadyPrompt` is not changed — it is a fixed refusal:

```ts
function repositoryBlock(opts: HandoffOptions): string {
  const parts: string[] = []
  if (opts.repoPaths?.length) {
    parts.push('Files this is expected to touch:', ...opts.repoPaths.map((p) => `- ${p}`))
  }
  if (opts.featureFlag) {
    parts.push('', `This area is gated by \`${opts.featureFlag}\`. A staged rollout goes through that flag, `
      + 'which is what makes a controlled comparison possible here.')
  }
  if (opts.constraints?.length) {
    parts.push('', 'Constraints the owner has set. Do not propose work that breaks these:',
      ...opts.constraints.map((c) => `- ${c}`))
  }
  return parts.length ? `${parts.join('\n')}\n\n` : ''
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
cd daemon && npx vitest run src/integrations/poschi/reports/__tests__/handoff.test.ts
```

Expected: PASS.

- [ ] **Step 5: Pass the options in from both renderers**

`buildHandoffs(report)` is called with no options today — `markdown.ts` and
`pdf.ts` both call it bare, so nothing above would ever reach a prompt. Both
call sites become:

```ts
buildHandoffs(report, { constraints: report.decisionConstraints ?? [] })
```

and `buildHandoff` takes the per-recommendation half off the recommendation
itself, which is where Task 10 put it:

```ts
export function buildHandoff(
  report: PoschiIntelligenceReport,
  recommendation: ReportRecommendation,
  opts: HandoffOptions = {},
): Handoff {
  // Repository detail travels on the recommendation, because it differs per
  // recommendation — each came from a different lever. Constraints are the
  // owner's and apply to all of them, so they arrive in `opts`.
  const merged: HandoffOptions = {
    ...opts,
    repoPaths: opts.repoPaths ?? recommendation.repoPaths ?? [],
    featureFlag: opts.featureFlag ?? recommendation.featureFlag ?? null,
  }
```

and uses `merged` wherever it previously used `opts`.

- [ ] **Step 6: Verify both renderers actually carry it**

Add to `daemon/src/integrations/poschi/reports/__tests__/fileToDocuments.test.ts`:

```ts
  it('puts the owner constraints into the markdown handoff prompt', () => {
    const r = renderReportMarkdown(REPORT({
      decisionConstraints: ['No database migrations this quarter.'],
    }))
    expect(r.ok && r.markdown).toContain('No database migrations this quarter.')
  })
```

Run: `cd daemon && npx vitest run src/integrations/poschi/reports/`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add daemon/src/integrations/poschi/reports/
git commit -m "feat(poschi): give the Claude Code prompt the files, the flag and the owner's constraints"
```

---

## Task 14: Load the context in the agent

**Files:**
- Modify: `daemon/src/core/agents/poschiIntelligenceAgent.ts:111` (the `buildReportDraft` call)
- Test: `daemon/src/core/agents/__tests__/poschiIntelligenceAgent.test.ts`

- [ ] **Step 1: Write the failing test**

Append to `daemon/src/core/agents/__tests__/poschiIntelligenceAgent.test.ts`:

The file already has `REPORT` (line 16, a valid `PoschiReportInput`), `ctx(priorOutputs, task)` (line 57) and `agent` (line 63). All three are reused.

```ts
describe('the agent and the business context', () => {
  it('puts decisions on the draft', async () => {
    const result = await agent.execute(ctx({ poschiReport: REPORT }))
    expect(result.status).toBe('completed')
    const draft = result.outputs!.poschiReportDraft as any
    expect(Array.isArray(draft.decisions)).toBe(true)
    expect(draft.decisions.length).toBe(REPORT.metrics.length)
  })

  it('carries the context note onto the draft', async () => {
    const result = await agent.execute(ctx({ poschiReport: REPORT }))
    const draft = result.outputs!.poschiReportDraft as any
    expect(Array.isArray(draft.decisionContextNote)).toBe(true)
  })

  // Whether a context file exists on this machine is not something a test can
  // assume, so this asserts the assumption is STATED either way rather than
  // asserting which way it went.
  it('says whether business context was configured, rather than staying silent', async () => {
    const result = await agent.execute(ctx({ poschiReport: REPORT }))
    expect(result.assumptions!.join(' ')).toContain('business context')
  })

  // The agent has no tools and reaches nothing off this machine. Reading its
  // own config file is the same move the delivery config already makes.
  it('still declares no tools', () => {
    expect(POSCHI_INTELLIGENCE_DEFINITION.toolIds).toEqual([])
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
cd daemon && npx vitest run src/core/agents/__tests__/poschiIntelligenceAgent.test.ts
```

Expected: FAIL — `draft.decisions` is undefined.

- [ ] **Step 3: Write the implementation**

In `poschiIntelligenceAgent.ts`, add the import:

```ts
import { loadPoschiContext } from '../../integrations/poschi/decisions/context.js'
```

Replace the `buildReportDraft` call:

```ts
      // Read the same way the delivery config is read: a local file the daemon
      // owns, not a tool call. The agent still reaches nothing outside this
      // machine, and `toolIds` stays empty.
      const context = loadPoschiContext()
      const draft = buildReportDraft({ report, agentId: POSCHI_INTELLIGENCE_DEFINITION.id, context })
```

Add to the `assumptions` array:

```ts
        context.state === 'loaded'
          ? `Business context was read from ${POSCHI_CONTEXT_PATH}; its levers and changes are taken at face `
            + 'value and nothing here verifies them.'
          : `No business context was usable (${context.state}), so only diagnostic actions could be derived — `
            + 'nothing here knows what Poschi could change.',
```

Both branches contain the words "business context", which is what the test
asserts: whether a file exists on any given machine is not something a test can
depend on, but the report stating which case it is in must hold either way.

Add `POSCHI_CONTEXT_PATH` to the context import.

- [ ] **Step 4: Run the test to verify it passes**

```bash
cd daemon && npx vitest run src/core/agents/__tests__/poschiIntelligenceAgent.test.ts
```

Expected: PASS.

- [ ] **Step 5: Run the full suite and typecheck**

```bash
cd daemon && npx tsc --noEmit -p tsconfig.json 2>&1 | grep -i "poschi\|decisions" ; npx vitest run
```

Expected: no poschi/decisions typecheck errors; all tests pass. Pre-existing errors in `flow-trade/`, `live-sky/` and `media/` are unrelated and out of scope.

- [ ] **Step 6: Commit**

```bash
git add daemon/src/core/agents/
git commit -m "feat(poschi): read the business context when drafting a report"
```

---

## Verification after the last task

Restart the daemon and re-file a report, then read the section.

- [ ] **Check the Flow Trade position count first** — restarting is only safe with nothing open.

```bash
python3 -c "import sqlite3,os; c=sqlite3.connect('file:'+os.path.expanduser('~/.flowagent/flow-trade.db')+'?mode=ro',uri=True); print('open:', c.execute(\"select count(*) from positions where normalized_status='open' and closed_at is null\").fetchone()[0])"
```

Expected: `open: 0`.

- [ ] **Restart the daemon.** Killing the process first is required — the start script is idempotent and `Start-ScheduledTask` alone does nothing.

```bash
powershell -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { \$_.CommandLine -like '*nifty-euclid-beab8a\daemon*' } | ForEach-Object { Stop-Process -Id \$_.ProcessId -Force }; Start-Sleep 2; Start-ScheduledTask -TaskName FlowAgentDaemon"
```

- [ ] **Re-file a report and read the section.**

```bash
python3 -c "
import os,json,urllib.request
cfg=json.load(open(os.path.expanduser('~/.flowagent/daemon.json')))
req=urllib.request.Request(f\"http://127.0.0.1:{cfg['port']}/os/poschi/reports/task_cea82531f6bb4e008ae7/file\",data=b'{}',headers={'Authorization':'Bearer '+cfg['token'],'Content-Type':'application/json'},method='POST')
print(json.load(urllib.request.urlopen(req,timeout=60))['documentId'])
"
```

Then open the document in My Documents and confirm the **What to consider next** section names the actual cohorts and states that no business context is configured.

- [ ] **Push.**

```bash
git push origin v2-production
```

---

## Self-review against the spec

| Spec section | Task |
|---|---|
| §4.1 Composition | 1, 3 |
| §4.2 Mechanism, dated candidate | 3, 6 |
| §4.3 Measurement | 3, 6 |
| §4.4 Noise | 2, 3 |
| §4.5 External | 3 |
| §5 Context file, PII gate, merge | 4, 5 |
| §5.1 Causal ceiling from rollout scope | 8 |
| §6 Diagnostics, remedials, unmeasured changes | 7, 8 |
| §6.2 Ranking | 7, 8 |
| §7 Rendering | 9, 11, 12 |
| §8 Integration, `recommendationsFrom` replaced | 10, 13, 14 |
| §9.1 No context file renders as stated absence | 9 |
| §9.2 Refused file renders differently | 9 |
| §9.3 Undetermined is not absent | 3, 9 |
| §9.4 Never says the data picked a branch | 9 |
| §9.5 Magnitude not significance | 9 |
| §9.6 Raised ceiling names its limits | 8 |
| §9.7 Prior attempts shown | 8, 9 |
| §9.8 Context adds, never removes | 6 |
| §10 Error handling | 4, 5, 9 |
| §11 Testing | throughout |

**Deviations from the spec, and why:**

1. Measurement-with-no-tracking-notes is `undetermined`, not `ruled_out` — see the
   note at the top of this plan. Only `noise` can be `ruled_out`, asserted in Task 3.

2. The context file is **schema 1.1**, not the 1.0 the spec's §5 describes. The
   prompt the owner actually gave Poschi's Claude project specifies 1.1, and
   several of its fields change what the engine may conclude:

   | Field | Effect | Task |
   |---|---|---|
   | `coverage.repoHistoryReviewedFrom/To` | Gates the "nothing changed in this window" inference. Absence of a record is only informative where somebody looked. | 5, 6 |
   | `changes[].scope` = `internal_only` / `staging_only` | Excluded as a cause — a staging release never reached a user. | 5, 6 |
   | `changes[].rolloutMechanism` | Must be able to randomise before a randomised scope lifts the causal ceiling. | 8 |
   | `changes[].verification` | Only a `verified` change lifts the ceiling. | 8 |
   | `changes[].correctsChangeId` | History is append-only; a corrected record is superseded, not counted twice. | 5, 8 |
   | `levers[].status` | `deprecated` / `disabled` levers generate no remedials. | 8 |
   | `levers[].verification` | An inferred lever is labelled as such in the recommendation. | 8 |
   | `levers[].featureFlagOrConfig` | Named in the Claude Code prompt — it is what a staged rollout switches on. | 8, 13 |
   | `metricDefinitions[].knownLimitations` | Added to the report's limitations. | 10 |
   | `instrumentationGaps[].surfaceId` | Gaps link to metrics by id rather than by matching prose. | 6 |

   Three of these — `sides`, `instrumentationGaps` and `constraints` — are arrays
   of **objects** in 1.1 where the 1.0 draft had strings. A loader that filtered
   to strings would return empty arrays with no error: measurement liveness would
   stop firing and the Claude Code prompt would stop carrying the owner's
   constraints, both silently. Task 4 asserts the nested shapes are read.

**Not covered here, and deliberately:** §12's out-of-scope list — model-written prose, automatic execution, cross-report trends, and editing the context file from the FlowAgent UI.
