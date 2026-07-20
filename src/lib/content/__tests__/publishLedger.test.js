// src/lib/content/__tests__/publishLedger.test.js
// Ledger CRUD + cap, dedupe on bufferUpdateId, and percentile tier math —
// including the honest "<4 measured posts → unrated" rule.
import { describe, it, expect, beforeEach } from 'vitest'
import {
  getLedger,
  recordPublish,
  updateLedgerEntry,
  deleteLedgerEntry,
  setEntryMetrics,
  computeTiers,
  hasMetrics,
  engagementScore,
  LEDGER_STORAGE_KEY,
} from '../publishLedger.js'

beforeEach(() => {
  localStorage.clear()
})

function measuredEntry(id, likes, publishedAt = '2026-07-01T12:00:00Z') {
  return { id, text: `post ${id}`, channel: 'manual', publishedAt, metrics: { likes } }
}

describe('publishLedger — CRUD + cap', () => {
  it('recordPublish stores a capped text, full textLength, and defaults', () => {
    const long = 'x'.repeat(500)
    const entry = recordPublish({ draftId: 'draft_1', text: long, channel: 'buffer', bufferUpdateId: 'bu_1' })
    expect(entry.text).toHaveLength(200)
    expect(entry.textLength).toBe(500)
    expect(entry.channel).toBe('buffer')
    expect(entry.bufferUpdateId).toBe('bu_1')
    expect(entry.publishedAt).toBeTruthy()
    expect(getLedger()).toHaveLength(1)
  })

  it('unknown channel is coerced to manual — never a fabricated channel', () => {
    const entry = recordPublish({ text: 'hi', channel: 'carrier-pigeon' })
    expect(entry.channel).toBe('manual')
  })

  it('update + delete work by id', () => {
    const e = recordPublish({ text: 'hello', channel: 'manual' })
    updateLedgerEntry(e.id, { text: 'patched' })
    expect(getLedger()[0].text).toBe('patched')
    deleteLedgerEntry(e.id)
    expect(getLedger()).toHaveLength(0)
  })

  it('caps the ledger at 200 entries, newest first', () => {
    for (let i = 0; i < 205; i++) {
      recordPublish({ text: `post ${i}`, channel: 'manual' })
    }
    const ledger = getLedger()
    expect(ledger).toHaveLength(200)
    expect(ledger[0].text).toBe('post 204') // newest kept at the front
    expect(ledger.some((e) => e.text === 'post 0')).toBe(false) // oldest dropped
  })

  it('dedupes on bufferUpdateId — same Buffer update is never recorded twice', () => {
    const a = recordPublish({ text: 'first', channel: 'buffer', bufferUpdateId: 'bu_42' })
    const b = recordPublish({ text: 'second attempt', channel: 'buffer', bufferUpdateId: 'bu_42' })
    expect(getLedger()).toHaveLength(1)
    expect(b.id).toBe(a.id)
  })

  it('uses the documented storage key', () => {
    recordPublish({ text: 'k', channel: 'manual' })
    expect(LEDGER_STORAGE_KEY).toBe('flowagent.content.ledger')
    expect(JSON.parse(localStorage.getItem('flowagent.content.ledger'))).toHaveLength(1)
  })
})

describe('publishLedger — metrics helpers', () => {
  it('hasMetrics requires at least one finite number', () => {
    expect(hasMetrics({ metrics: {} })).toBe(false)
    expect(hasMetrics({ metrics: { likes: NaN } })).toBe(false)
    expect(hasMetrics({ metrics: { likes: 0 } })).toBe(true)
    expect(hasMetrics({})).toBe(false)
  })

  it('engagementScore sums likes + comments + clicks (reach excluded)', () => {
    expect(engagementScore({ metrics: { likes: 2, comments: 3, clicks: 4, reach: 999 } })).toBe(9)
    expect(engagementScore({ metrics: { reach: 999 } })).toBe(0)
    expect(engagementScore({})).toBe(0)
  })

  it('setEntryMetrics stores only finite numbers (coercing numeric strings) and never invents values', () => {
    const e = recordPublish({ text: 'metrics me', channel: 'manual' })
    setEntryMetrics(e.id, { likes: '12', comments: '', clicks: 'abc', reach: 3 })
    const stored = getLedger().find((x) => x.id === e.id)
    expect(stored.metrics.likes).toBe(12)
    expect(stored.metrics.reach).toBe(3)
    expect(stored.metrics).not.toHaveProperty('comments')
    expect(stored.metrics).not.toHaveProperty('clicks')
    expect(stored.metrics.fetchedAt).toBeTruthy()
  })
})

describe('publishLedger — percentile tiers', () => {
  it('fewer than 4 measured posts → all measured are unrated, unmeasured get no tier', () => {
    const entries = [
      measuredEntry('a', 10),
      measuredEntry('b', 5),
      measuredEntry('c', 1),
      { id: 'd', text: 'no metrics', channel: 'manual', publishedAt: '2026-07-01T12:00:00Z' },
    ]
    const tiered = computeTiers(entries)
    expect(tiered.find((e) => e.id === 'a').performanceTier).toBe('unrated')
    expect(tiered.find((e) => e.id === 'b').performanceTier).toBe('unrated')
    expect(tiered.find((e) => e.id === 'c').performanceTier).toBe('unrated')
    expect(tiered.find((e) => e.id === 'd').performanceTier).toBeUndefined()
  })

  it('exactly 4 measured → 1 top, 2 mid, 1 low', () => {
    const entries = [measuredEntry('a', 40), measuredEntry('b', 30), measuredEntry('c', 20), measuredEntry('d', 10)]
    const tiers = Object.fromEntries(computeTiers(entries).map((e) => [e.id, e.performanceTier]))
    expect(tiers).toEqual({ a: 'top', b: 'mid', c: 'mid', d: 'low' })
  })

  it('8 measured → top 25% (2) top, bottom 25% (2) low, rest mid', () => {
    const entries = [80, 70, 60, 50, 40, 30, 20, 10].map((score, i) => measuredEntry(`e${i}`, score))
    const tiers = Object.fromEntries(computeTiers(entries).map((e) => [e.id, e.performanceTier]))
    expect(tiers.e0).toBe('top')
    expect(tiers.e1).toBe('top')
    expect(tiers.e2).toBe('mid')
    expect(tiers.e5).toBe('mid')
    expect(tiers.e6).toBe('low')
    expect(tiers.e7).toBe('low')
  })

  it('zero measured posts → nobody gets a tier', () => {
    const entries = [{ id: 'a', text: 'x', channel: 'manual', publishedAt: '2026-07-01T12:00:00Z' }]
    expect(computeTiers(entries)[0].performanceTier).toBeUndefined()
  })

  it('stale tiers are dropped when an entry loses its measured cohort', () => {
    const entries = [{ ...measuredEntry('a', 10), metrics: undefined, performanceTier: 'top' }]
    expect(computeTiers(entries)[0].performanceTier).toBeUndefined()
  })

  it('setEntryMetrics re-tiers the whole ledger once 4 posts are measured', () => {
    const ids = []
    for (let i = 0; i < 4; i++) ids.push(recordPublish({ text: `p${i}`, channel: 'manual' }).id)
    ids.forEach((id, i) => setEntryMetrics(id, { likes: (i + 1) * 10 }))
    const ledger = getLedger()
    const byId = Object.fromEntries(ledger.map((e) => [e.id, e.performanceTier]))
    expect(byId[ids[3]]).toBe('top')   // likes 40
    expect(byId[ids[0]]).toBe('low')   // likes 10
    expect(ledger.filter((e) => e.performanceTier === 'mid')).toHaveLength(2)
  })
})
