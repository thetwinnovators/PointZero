// src/lib/content/__tests__/performanceContext.test.js
// The feedback block injected into drafting prompts: honest below the measured
// threshold, deterministic patterns above it, and always ≤600 chars.
import { describe, it, expect, beforeEach } from 'vitest'
import {
  buildPerformanceContext,
  summarizePerformance,
  NOT_ENOUGH_DATA_MESSAGE,
  MIN_MEASURED,
} from '../performanceContext.js'

beforeEach(() => {
  localStorage.clear()
})

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const dayOf = (iso) => DAY[new Date(iso).getDay()]

function entry(id, { likes = 0, text = `post ${id}`, publishedAt = '2026-07-01T12:00:00Z', textLength } = {}) {
  return {
    id,
    text,
    textLength: textLength ?? text.length,
    channel: 'manual',
    publishedAt,
    metrics: { likes },
  }
}

function unmeasured(id, publishedAt = '2026-07-01T12:00:00Z') {
  return { id, text: `quiet ${id}`, textLength: 2000, channel: 'manual', publishedAt }
}

describe('buildPerformanceContext — below threshold', () => {
  it('empty ledger → honest not-enough-data message, no invented insights', () => {
    const block = buildPerformanceContext([])
    expect(block).toContain(NOT_ENOUGH_DATA_MESSAGE)
    expect(block).not.toContain('Top performers')
    expect(block.length).toBeLessThanOrEqual(600)
  })

  it('3 measured posts (one short of the threshold) → still the honest message', () => {
    const entries = [entry('a', { likes: 50 }), entry('b', { likes: 40 }), entry('c', { likes: 30 })]
    const block = buildPerformanceContext(entries)
    expect(block).toContain(NOT_ENOUGH_DATA_MESSAGE)
    expect(block).not.toContain('Top performers')
    expect(block).not.toMatch(/eng \d/)
  })

  it('unmeasured posts do not count toward the threshold', () => {
    const entries = [entry('a', { likes: 9 }), unmeasured('b'), unmeasured('c'), unmeasured('d'), unmeasured('e')]
    expect(buildPerformanceContext(entries)).toContain(NOT_ENOUGH_DATA_MESSAGE)
  })
})

describe('buildPerformanceContext — with data', () => {
  const entries = [
    entry('a', { likes: 40, text: 'The big winner post about agents', publishedAt: '2026-07-06T12:00:00Z' }),
    entry('b', { likes: 30, text: 'Second best post', publishedAt: '2026-07-06T12:00:00Z' }),
    entry('c', { likes: 20, text: 'Middling post', publishedAt: '2026-07-08T12:00:00Z', textLength: 500 }),
    entry('d', { likes: 10, text: 'Quiet post', publishedAt: '2026-07-09T12:00:00Z', textLength: 900 }),
  ]

  it('names top performers with their engagement', () => {
    const block = buildPerformanceContext(entries)
    expect(block).toContain('Top performers')
    expect(block).toContain('The big winner post about agents')
    expect(block).toContain('(eng 40)')
    expect(block).not.toContain(NOT_ENOUGH_DATA_MESSAGE)
  })

  it('reports the best weekday and best length band from measured posts only', () => {
    const block = buildPerformanceContext(entries)
    // a + b share the best weekday (avg 35): assert via the same date math the code uses
    expect(block).toContain(`best weekday ${dayOf('2026-07-06T12:00:00Z')}`)
    expect(block).toContain('best length short')
  })

  it('stays under 600 chars even with long post texts', () => {
    const noisy = Array.from({ length: 4 }, (_, i) =>
      entry(`n${i}`, { likes: 100 - i, text: 'A very long post text. '.repeat(40), publishedAt: '2026-07-06T12:00:00Z' }))
    const block = buildPerformanceContext(noisy)
    expect(block.length).toBeLessThanOrEqual(600)
  })
})

describe('summarizePerformance', () => {
  it('computes groups only from measured entries and skips empty groups', () => {
    const entries = [
      entry('a', { likes: 40, publishedAt: '2026-07-06T12:00:00Z' }),                    // short text
      entry('b', { likes: 20, publishedAt: '2026-07-07T12:00:00Z', textLength: 500 }),   // medium
      entry('c', { likes: 10, publishedAt: '2026-07-07T12:00:00Z', textLength: 500 }),   // medium
      entry('d', { likes: 2,  publishedAt: '2026-07-08T12:00:00Z', textLength: 900 }),   // long
      unmeasured('x', '2026-07-10T12:00:00Z'), // must not appear anywhere
    ]
    const s = summarizePerformance(entries)
    expect(s.totalCount).toBe(5)
    expect(s.measuredCount).toBe(4)
    expect(s.enough).toBe(true)

    expect(s.topPosts.map((p) => p.id)).toEqual(['a', 'b', 'c'])
    expect(s.topPosts[0].score).toBe(40)

    // weekday rows exist only for days with measured posts, sorted by avg desc
    expect(s.byWeekday.length).toBe(3)
    expect(s.byWeekday[0].day).toBe(dayOf('2026-07-06T12:00:00Z'))
    expect(s.byWeekday[0].avg).toBe(40)
    expect(s.byWeekday.every((r) => r.n > 0)).toBe(true)

    // bands: short avg 40, medium avg 15, long avg 2 — the unmeasured 2000-char post is ignored
    expect(s.byLengthBand.map((b) => b.band)).toEqual(['short', 'medium', 'long'])
    expect(s.byLengthBand[1].avg).toBe(15)
    expect(s.byLengthBand[2].n).toBe(1)
  })

  it('reports enough=false below MIN_MEASURED and returns empty groups for an empty ledger', () => {
    const s = summarizePerformance([])
    expect(s.measuredCount).toBe(0)
    expect(s.enough).toBe(false)
    expect(MIN_MEASURED).toBe(4)
    expect(s.topPosts).toEqual([])
    expect(s.byWeekday).toEqual([])
    expect(s.byLengthBand).toEqual([])
  })
})
