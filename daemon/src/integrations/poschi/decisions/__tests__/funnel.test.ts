// Where people stop, and where nobody can see whether they stopped.
//
// Every test here is a version of one question: does a number computed across a
// hole get produced anyway. Subtracting two stages that are adjacent in the
// FLOW but not in the DATA silently attributes a whole uninstrumented segment to
// the last step anyone could see — and the result is a confident sentence about
// users that is really a sentence about instrumentation.
//
// The second half of the file is about the wording, which carries the same
// weight as the arithmetic. "The biggest drop is at checkout" and "the biggest
// drop we can SEE is at checkout" are different claims, and on a funnel with
// three invisible steps before checkout only the second one is true.

import { describe, it, expect } from 'vitest'
import { isFunnel, readFunnel, funnelLines } from '../funnel.js'
import type { PoschiStageInput } from '../../ingest/schema.js'

const seen = (id: string, reached: number, name = id): PoschiStageInput =>
  ({ id, name, reached, instrumented: true, event: `${id}_event`, note: '' })

const blind = (id: string, name = id): PoschiStageInput =>
  ({ id, name, reached: null, instrumented: false, event: null, note: '' })

describe('isFunnel', () => {
  it('needs an ordering to read, so two stages is the floor', () => {
    expect(isFunnel({ stages: [] })).toBe(false)
    expect(isFunnel({ stages: [seen('a', 10)] })).toBe(false)
    expect(isFunnel({ stages: [seen('a', 10), seen('b', 5)] })).toBe(true)
  })

  it('treats a metric with no stages at all as not a funnel', () => {
    expect(isFunnel({ stages: undefined } as any)).toBe(false)
  })
})

describe('readFunnel', () => {
  it('measures the drop between two stages that both emit', () => {
    const r = readFunnel({ stages: [seen('started', 1000), seen('finished', 600)] })
    expect(r.drops).toHaveLength(1)
    expect(r.drops[0]!.lost).toBe(400)
    expect(r.drops[0]!.dropRate).toBeCloseTo(0.4)
    expect(r.hasBlindSpot).toBe(false)
  })

  // The rule the whole module exists for. Three stages, the middle one blind:
  // 1000 → ? → 400. Subtracting across it yields a confident 60% attributed to
  // the first step, which is a claim nobody can support.
  it('refuses to subtract across a stage nobody can see', () => {
    const r = readFunnel({
      stages: [seen('started', 1000), blind('basics'), seen('finished', 400)],
    })
    expect(r.drops).toEqual([])
    expect(r.largestDrop).toBeNull()
    expect(r.hasBlindSpot).toBe(true)
  })

  it('measures either side of a hole rather than straight through it', () => {
    const r = readFunnel({
      stages: [
        seen('a', 1000), seen('b', 800),
        blind('c'),
        seen('d', 400), seen('e', 380),
      ],
    })
    expect(r.drops.map((d) => [d.fromId, d.toId])).toEqual([['a', 'b'], ['d', 'e']])
    // Never a->d, which is the number that would have looked most useful.
    expect(r.drops.some((d) => d.fromId === 'b' && d.toId === 'd')).toBe(false)
  })

  it('names the blind run and the visible stages either side of it', () => {
    const r = readFunnel({
      stages: [seen('a', 100, 'Started'), blind('b', 'Basics'), blind('c', 'Photo'), seen('d', 40, 'Done')],
    })
    expect(r.blindSegments).toHaveLength(1)
    expect(r.blindSegments[0]).toMatchObject({
      afterId: 'a', afterName: 'Started',
      stageIds: ['b', 'c'], stageNames: ['Basics', 'Photo'],
      beforeId: 'd', beforeName: 'Done',
    })
  })

  it('handles a hole at the start, where there is nothing before it', () => {
    const r = readFunnel({ stages: [blind('a'), seen('b', 50)] })
    expect(r.blindSegments[0]).toMatchObject({ afterId: null, beforeId: 'b' })
  })

  it('handles a hole at the end, where there is nothing after it', () => {
    const r = readFunnel({ stages: [seen('a', 50), blind('b')] })
    expect(r.blindSegments[0]).toMatchObject({ afterId: 'a', beforeId: null })
  })

  it('separates two holes rather than merging them into one', () => {
    const r = readFunnel({
      stages: [seen('a', 100), blind('b'), seen('c', 60), blind('d'), seen('e', 20)],
    })
    expect(r.blindSegments.map((b) => b.stageIds)).toEqual([['b'], ['d']])
  })

  it('reports a funnel nobody instrumented as entirely blind', () => {
    const r = readFunnel({ stages: [blind('a'), blind('b'), blind('c')] })
    expect(r.instrumentedCount).toBe(0)
    expect(r.blindSegments).toHaveLength(1)
    expect(r.blindSegments[0]!.stageIds).toEqual(['a', 'b', 'c'])
    expect(r.largestDrop).toBeNull()
  })

  it('picks the largest drop by rate, not by headcount', () => {
    const r = readFunnel({
      stages: [seen('a', 10000), seen('b', 9000), seen('c', 100)],
    })
    // a→b loses 1000 people; b→c loses 8900 of 9000. The second is the drop.
    expect(r.largestDrop!.fromId).toBe('b')
  })

  // A stage with nobody in it is not a 100% drop — there was no denominator.
  it('skips a drop out of an empty stage instead of dividing by zero', () => {
    const r = readFunnel({ stages: [seen('a', 0), seen('b', 0)] })
    expect(r.drops).toEqual([])
    expect(r.largestDrop).toBeNull()
  })

  // A funnel where a later stage exceeds an earlier one is a counting bug in
  // the sender. Reporting a negative drop would dress it up as a finding.
  it('never reports a negative loss when a later stage counts more', () => {
    const r = readFunnel({ stages: [seen('a', 100), seen('b', 140)] })
    expect(r.drops[0]!.lost).toBe(0)
    expect(r.drops[0]!.dropRate).toBe(0)
  })

  it('counts the stages so the reader can see the coverage', () => {
    const r = readFunnel({ stages: [seen('a', 10), blind('b'), seen('c', 5), seen('d', 2)] })
    expect(r.stageCount).toBe(4)
    expect(r.instrumentedCount).toBe(3)
  })

  it('reads an empty funnel as empty rather than throwing', () => {
    const r = readFunnel({ stages: [] })
    expect(r).toMatchObject({ drops: [], largestDrop: null, blindSegments: [], stageCount: 0 })
    expect(r.hasBlindSpot).toBe(false)
  })
})

describe('funnelLines', () => {
  it('says nothing about a funnel with no stages', () => {
    expect(funnelLines(readFunnel({ stages: [] }))).toEqual([])
  })

  it('opens with how much of the funnel is visible at all', () => {
    const lines = funnelLines(readFunnel({ stages: [seen('a', 100), blind('b'), seen('c', 40)] }))
    expect(lines[0]).toContain('Of the 3 steps in this flow, 2 report their own numbers and 1 does not')
  })

  // Order is the finding. A largest-drop sentence read first invites the
  // conclusion that the drop is the problem; on a funnel with holes the blind
  // segment is the problem, and it has to be read before the number.
  it('names the blind segment before it names any drop', () => {
    const lines = funnelLines(readFunnel({
      stages: [seen('a', 100, 'Started'), seen('b', 90, 'Email'), blind('c', 'Basics'), seen('d', 40, 'Done')],
    }))
    const blindAt = lines.findIndex((l) => l.includes('Nothing is tracked at'))
    const dropAt = lines.findIndex((l) => l.includes('biggest drop we can measure'))
    expect(blindAt).toBeGreaterThanOrEqual(0)
    expect(dropAt).toBeGreaterThan(blindAt)
  })

  it('says where the hole sits, in the reader\'s own stage names', () => {
    const lines = funnelLines(readFunnel({
      stages: [seen('a', 100, 'Email submitted'), blind('b', 'Name and photo'), seen('c', 40, 'Account created')],
    }))
    expect(lines.join(' ')).toContain('"Name and photo"')
    expect(lines.join(' ')).toContain('between "Email submitted" and "Account created"')
  })

  it('explains what a blind stage does to the numbers either side', () => {
    const lines = funnelLines(readFunnel({ stages: [seen('a', 100), blind('b')] }))
    expect(lines.join(' ')).toMatch(/still counted in the total for/)
  })

  // The sentence that stops a measurement artefact being read as a finding.
  it('qualifies the largest drop whenever any stage is blind', () => {
    const lines = funnelLines(readFunnel({
      stages: [seen('a', 100), seen('b', 60), blind('c')],
    }))
    expect(lines.join(' ')).toContain('biggest drop among the steps we can see')
  })

  it('does not qualify it when the whole funnel is instrumented', () => {
    const lines = funnelLines(readFunnel({ stages: [seen('a', 100), seen('b', 60)] }))
    expect(lines.join(' ')).not.toContain('among the steps we can see')
    expect(lines.join(' ')).toContain('The biggest drop we can measure is')
    expect(lines.join(' ')).toContain('40%')
  })

  it('says outright when nothing can be measured, rather than going quiet', () => {
    const lines = funnelLines(readFunnel({ stages: [seen('a', 100), blind('b'), seen('c', 40)] }))
    expect(lines.join(' ')).toContain('drop-off cannot be measured anywhere in this flow')
    expect(lines.join(' ')).not.toContain('biggest drop we can measure')
  })

  it('counts a single blind stage in words and several in a list', () => {
    const one = funnelLines(readFunnel({ stages: [seen('a', 10), blind('b', 'Basics')] })).join(' ')
    expect(one).toContain('Nothing is tracked at "Basics"')
    const two = funnelLines(readFunnel({
      stages: [seen('a', 10), blind('b', 'Basics'), blind('c', 'Photo')],
    })).join(' ')
    expect(two).toContain('2 steps ("Basics", "Photo")')
  })
})
