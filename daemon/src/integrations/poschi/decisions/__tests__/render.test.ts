// The section a reader sees. Two properties: an absent context file and a
// refused one must render DIFFERENTLY, and neither may render as silence.

import { describe, it, expect } from 'vitest'
import { renderDecisionLines, decisionStrings, contextNote, NO_CONTEXT_NOTE } from '../render.js'
import { decideAll } from '../decide.js'
import type { ContextLoad } from '../context.js'
import type { PoschiMetricInput } from '../../ingest/schema.js'
import { CTX, CHANGE, LEVER, METRIC, REPORT, ABSENT, REFUSED } from './fixtures.js'

const text = (ctx: ContextLoad, metrics: PoschiMetricInput[] = [METRIC()]) =>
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
    expect(text(ABSENT)).toContain('Cannot be assessed')
  })

  // The failure mode this codebase has hit before.
  it('renders an absent context file differently from a refused one', () => {
    const absent = text(ABSENT)
    const refused = text(REFUSED)
    expect(absent).not.toBe(refused)
    expect(absent).toContain(NO_CONTEXT_NOTE)
    expect(refused).toContain('was refused')
    expect(refused).toContain('constraints[0].description')
  })

  it('names the parse problem when the file is malformed', () => {
    const t = text({ state: 'malformed', path: '/x/poschi-context.json', detail: 'is not valid JSON' })
    expect(t).toContain('could not be read')
    expect(t).toContain('is not valid JSON')
  })

  it('still gives diagnostic actions with no context file', () => {
    expect(text(ABSENT)).toContain('Cheapest thing that separates')
  })

  it('marks a business decision as the owner\'s call', () => {
    const ctx = CTX({
      levers: [LEVER({
        id: 'channel_mix', name: 'Paid channel mix', kind: 'business',
        surfaces: [], repoPaths: [], effort: 'weeks', canStageRollout: false, featureFlagOrConfig: null,
      })],
    })
    expect(text(ctx)).toContain('Your call')
  })

  it('shows a prior attempt next to the action', () => {
    const ctx = CTX({
      changes: [CHANGE({
        changeId: 'c_old', date: '2026-06-01', what: 'Reworked onboarding.',
        outcome: 'No measurable change.',
      })],
    })
    const t = text(ctx)
    expect(t).toContain('Tried 2026-06-01')
    expect(t).toContain('No measurable change.')
  })

  it('states the causal upgrade and its limits when one is earned', () => {
    const ctx = CTX({
      changes: [CHANGE({
        date: '2026-09-09', what: 'New onboarding to a random tenth.',
        scope: 'random_10_percent', rolloutMechanism: 'percentage_rollout',
      })],
    })
    const t = text(ctx)
    expect(t).toContain('randomised rollout on 2026-09-09')
    expect(t).toContain('stops short of a controlled result')
    expect(t).toContain('not designed as an experiment')
  })

  // The quietest failure available.
  it('says when a loaded context names no lever for a metric', () => {
    const t = text(CTX({ levers: [LEVER({ affects: ['provider_retention'] })] }))
    expect(t).toContain('provider_activation')
    expect(t).toContain('does not match the one Poschi sends')
  })

  it('says nothing of the sort when a lever does match', () => {
    expect(text(CTX())).not.toContain('does not match the one Poschi sends')
  })

  it('says there is nothing to decide when there are no metrics', () => {
    expect(text(ABSENT, [])).toContain('no metrics')
  })

  it('never claims the data picked a branch', () => {
    for (const t of [text(ABSENT), text(CTX())]) {
      expect(t).toContain('fit this data equally well')
      expect(t.toLowerCase()).not.toContain('the cause is')
      expect(t.toLowerCase()).not.toContain('caused by')
    }
  })

  it('exposes every rendered string for the PII scan', () => {
    const paths = decisionStrings(decideAll(REPORT(), CTX())).map(([p]) => p)
    expect(paths.some((p) => p.includes('headline'))).toBe(true)
    expect(paths.some((p) => p.includes('action'))).toBe(true)
    expect(paths.some((p) => p.includes('explanation'))).toBe(true)
  })

  it('is deterministic', () => {
    expect(text(CTX())).toBe(text(CTX()))
  })
})

describe('after a round trip through storage', () => {
  // The decisions are written onto the report record and read back out of the
  // task store, so a renderer never sees the objects decideAll built. Anything
  // relying on reference equality holds in process and stops holding in
  // production — which is exactly what happened: the headline diagnostic
  // printed a second time under its own branch.
  const roundTrip = (ctx: ContextLoad) =>
    renderDecisionLines(JSON.parse(JSON.stringify(decideAll(REPORT(), ctx))), contextNote(ctx)).join('\n')

  it('does not repeat the best diagnostic under its own branch', () => {
    const t = roundTrip(ABSENT)
    const best = t.split('Cheapest thing that separates them\n')[1]!.split('\n')[0]!.trim()
    expect(best.length).toBeGreaterThan(20)
    const occurrences = t.split(best).length - 1
    expect(occurrences, `"${best.slice(0, 60)}..." appeared ${occurrences} times`).toBe(1)
  })

  it('reads the same before and after serialisation', () => {
    expect(roundTrip(ABSENT)).toBe(text(ABSENT))
    expect(roundTrip(CTX())).toBe(text(CTX()))
  })
})
