// Turning a movement into the decision it puts in front of the owner.
//
// The property that matters most is negative: a context file may sharpen an
// explanation or add one, and may never remove one. The file is owner-written,
// will be incomplete and will go stale, and a stale file that could rule things
// out would make the report more confident than the evidence.

import { describe, it, expect } from 'vitest'
import {
  sharpen, decideFor, decideAll, diagnosticsFor, remedialsFor, causalUpgradeFor, EFFORT_RANK,
} from '../decide.js'
import { baseExplanations } from '../explanations.js'
import type { ContextLoad } from '../context.js'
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
      CTX({
        instrumentationGaps: [{
          id: 'g', surfaceId: 'provider_signup', description: 'No event between steps.',
          impact: 'medium', recommendedMeasurement: '', note: '',
        }],
      }),
      { state: 'malformed', path: '/x', detail: 'bad' },
      { state: 'refused', path: '/x', rejections: [{ path: 'constraints[0]', detail: 'email' }] },
    ]
    const base = baseExplanations(METRIC())
    const baseLive = new Set(base.filter((e) => e.liveness === 'live').map((e) => e.kind))

    for (const ctx of contexts) {
      const live = new Set(
        sharpen(base, METRIC(), ctx, PERIOD).filter((e) => e.liveness === 'live').map((e) => e.kind),
      )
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
    const ctx = CTX({ changes: [CHANGE({ date: '2026-09-01', what: 'Reworked signup.' })] })
    expect(sharpen(baseExplanations(METRIC()), METRIC(), ctx, PERIOD)
      .find((e) => e.kind === 'mechanism')!.reason).toContain('2026-09-01')
  })

  it('ignores a change far outside the window', () => {
    const ctx = CTX({ changes: [CHANGE({ date: '2026-04-01', what: 'Ancient rework.' })] })
    expect(sharpen(baseExplanations(METRIC()), METRIC(), ctx, PERIOD)
      .find((e) => e.kind === 'mechanism')!.reason).not.toContain('Ancient')
  })

  // A staging release never reached a user, so it cannot explain a production
  // metric moving.
  it('ignores a change that never reached production', () => {
    for (const scope of ['staging_only', 'internal_only']) {
      const ctx = CTX({ changes: [CHANGE({ date: '2026-09-09', what: 'Staged rework.', scope })] })
      expect(sharpen(baseExplanations(METRIC()), METRIC(), ctx, PERIOD)
        .find((e) => e.kind === 'mechanism')!.reason, scope).not.toContain('Staged rework')
    }
  })

  it('hedges a change the author did not verify', () => {
    const ctx = CTX({ changes: [CHANGE({ date: '2026-09-09', verification: 'inferred' })] })
    expect(sharpen(baseExplanations(METRIC()), METRIC(), ctx, PERIOD)
      .find((e) => e.kind === 'mechanism')!.reason).toContain('rather than verified')
  })

  // Informative in the other direction: nothing shipped that touches this.
  it('says so when the context is present and nothing relevant changed', () => {
    const mechanism = sharpen(baseExplanations(METRIC()), METRIC(), CTX(), PERIOD)
      .find((e) => e.kind === 'mechanism')!
    expect(mechanism.reason).toContain('No recorded change')
  })

  // But only when somebody actually read the history across the window.
  // Otherwise absence of a record is evidence of nothing.
  it('refuses to say nothing changed when the review did not span the window', () => {
    const ctx = CTX({
      coverage: { repoHistoryReviewedFrom: '2026-09-10', repoHistoryReviewedTo: '2026-09-14', notes: [] },
    })
    const mechanism = sharpen(baseExplanations(METRIC()), METRIC(), ctx, PERIOD)
      .find((e) => e.kind === 'mechanism')!
    expect(mechanism.reason).not.toContain('No recorded change')
    expect(mechanism.reason).toContain('does not span this window')
  })

  // This test used to assert that a gap made the branch LIVE. It was wrong, and
  // the reason it was wrong is the reason the whole classification pass exists.
  //
  // The branch is rendered to the reader as "the instrumentation changed", and
  // the one action gated on it being live says "confirm the event definition
  // did not change during the window". A gap is a standing property: the step
  // emitted no event before the window and emits none after it. Something
  // equally true on both sides of a comparison cannot be what moved it, and
  // asking someone to rule out a change to a step that was never instrumented
  // is advice that cannot be followed.
  //
  // The gap is still worth reading — it is why the figure cannot be taken at
  // face value — so it stays in the reason. It just stops being offered as a
  // candidate cause.
  it('names an instrumentation gap without calling it a change', () => {
    const ctx = CTX({
      instrumentationGaps: [{
        id: 'g', surfaceId: 'provider_signup',
        description: 'No event between profile creation and first listing.',
        impact: 'medium', recommendedMeasurement: '', note: '',
      }],
    })
    const measurement = sharpen(baseExplanations(METRIC()), METRIC(), ctx, PERIOD)
      .find((e) => e.kind === 'measurement')!
    expect(measurement.liveness).toBe('undetermined')
    expect(measurement.reason).toContain('No event between profile creation')
    expect(measurement.reason).toContain('standing gap')
  })

  it('does not raise the event-definition diagnostic off a standing gap', () => {
    const ctx = CTX({
      instrumentationGaps: [{
        id: 'g', surfaceId: 'provider_signup',
        description: 'No event between profile creation and first listing.',
        impact: 'medium', recommendedMeasurement: '', note: '',
      }],
    })
    const d = decideFor(METRIC(), ctx, PERIOD)
    expect(d.bestDiagnostic?.text ?? '').not.toContain('Confirm the event definition')
  })

  // An asserted change still does everything it did before.
  it('still goes live when the sender reports a real instrumentation change', () => {
    const m = {
      ...METRIC(),
      dataQuality: {
        missingDataNotes: [], privacyLevel: 'aggregate_only',
        trackingNotes: ['Activation event added 2026-07-01.'],
      },
    } as ReturnType<typeof METRIC>
    const measurement = sharpen(baseExplanations(m), m, CTX(), PERIOD)
      .find((e) => e.kind === 'measurement')!
    expect(measurement.liveness).toBe('live')
  })
})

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
    const ctx = CTX({ changes: [CHANGE({ date: '2026-09-09', what: 'Reworked signup.' })] })
    const d = decideFor(METRIC(), ctx, PERIOD)
    const a = diagnosticsFor(d.explanations, METRIC(), ctx, PERIOD).find((x) => x.branch === 'mechanism')!
    expect(a.text).toContain('2026-09-09')
  })

  // The intervention already happened and the data already exists.
  it('raises measuring an unmeasured change as its own action', () => {
    const ctx = CTX({ changes: [CHANGE({ date: '2026-09-09', outcome: null })] })
    const d = decideFor(METRIC(), ctx, PERIOD)
    const a = diagnosticsFor(d.explanations, METRIC(), ctx, PERIOD).find((x) => x.kind === 'measure_unmeasured')
    expect(a).toBeDefined()
    expect(a!.text).toContain('recorded no outcome')
  })

  it('does not raise it when the change was already measured', () => {
    const ctx = CTX({ changes: [CHANGE({ date: '2026-09-09', outcome: 'Activation fell 19 points.' })] })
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

  it('marks a business lever as the owner\'s call and gives it no repo paths', () => {
    const ctx = CTX({
      levers: [LEVER({
        id: 'channel_mix', name: 'Paid acquisition channel mix', kind: 'business',
        surfaces: [], repoPaths: [], effort: 'weeks', canStageRollout: false, featureFlagOrConfig: null,
      })],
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
      changes: [CHANGE({
        changeId: 'c_old', date: '2026-06-01', what: 'Reworked onboarding.',
        outcome: 'No measurable change.',
      })],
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
        CHANGE({
          changeId: 'c_fix', date: '2026-09-09', what: 'It went to everyone, not a random tenth.',
          scope: 'all', rolloutMechanism: 'direct_release', verification: 'corrected',
          correctsChangeId: 'c_orig',
        }),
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

  it('carries the headline and the explanations', () => {
    const d = decideFor(METRIC(), ABSENT, PERIOD)
    expect(d.metric).toBe('provider_activation')
    expect(d.headline).toContain('42')
    expect(d.headline).toContain('61')
    expect(d.explanations).toHaveLength(5)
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
    expect(JSON.stringify(decideAll(REPORT([METRIC()]), CTX())))
      .toBe(JSON.stringify(decideAll(REPORT([METRIC()]), CTX())))
  })

  // The quietest failure available: a context that loads, warns about nothing,
  // and produces no actions because an identifier does not match.
  it('notes when a loaded context names no lever for a metric', () => {
    const d = decideAll(REPORT([METRIC()]), CTX({ levers: [LEVER({ affects: ['provider_retention'] })] }))[0]!
    expect(d.leverGapNote).toContain('provider_activation')
    expect(d.leverGapNote).toContain('does not match the one Poschi sends')
  })

  it('has no such note when a lever does match', () => {
    expect(decideAll(REPORT([METRIC()]), CTX())[0]!.leverGapNote).toBeNull()
  })

  it('has no such note with no context file, because none was expected', () => {
    expect(decideAll(REPORT([METRIC()]), ABSENT)[0]!.leverGapNote).toBeNull()
  })
})

describe('which question to settle first', () => {
  // Each of these can make the ones below it moot, so the order is a claim
  // about precedence rather than a tidy-up. Before it existed, equal-effort
  // diagnostics fell through to sorting on their own text and the headline was
  // picked alphabetically.
  it('puts measurement first when the sender reported a tracking change', () => {
    const m = METRIC({
      dataQuality: {
        missingDataNotes: [],
        trackingNotes: ['The activation event was added mid-period.'],
        privacyLevel: 'aggregate_only',
      },
    })
    expect(decideFor(m, ABSENT, PERIOD).bestDiagnostic!.branch).toBe('measurement')
  })

  it('puts noise before composition when the move is inside ordinary variation', () => {
    const m = METRIC({
      overall: { rate: 0.42 }, comparison: { rate: 0.44 },
      segments: [
        { cohort: 'last_30_days', rate: 0.42, n: 318 },
        { cohort: 'previous_30_days', rate: 0.44, n: 294 },
      ],
    })
    expect(decideFor(m, ABSENT, PERIOD).bestDiagnostic!.branch).toBe('noise')
  })

  it('falls to composition when the number is sound and the move is real', () => {
    expect(decideFor(METRIC(), ABSENT, PERIOD).bestDiagnostic!.branch).toBe('composition')
  })

  it('reaches mechanism only when nothing upstream of it is live', () => {
    const m = METRIC({ segments: [], comparison: {} })
    expect(decideFor(m, ABSENT, PERIOD).bestDiagnostic!.branch).toBe('mechanism')
  })
})
