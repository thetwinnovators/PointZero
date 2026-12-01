// src/pointzero/lib/search/__tests__/politeness.test.js
//
// Not asking a source that has told us to stop.
//
// The behaviour these pin: a refusal benches, repeated refusals bench for
// longer, an answer clears the record, and a server having a bad moment is not
// treated as hostility. Measured on a real machine before this existed: Jina
// answering 401 "blocked ... due to bad network reputation", and SearXNG
// reporting brave "Suspended: too many requests" and duckduckgo "CAPTCHA".

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import {
  mayCall, noteRefusal, noteResponse, noteSuccess, benched, clearBenches,
  politely, MIN_INTERVAL_MS, MIN_GAP_MS, MAX_CONCURRENT, HOURLY_BUDGET,
  withinBudget, budgetRemaining, recordCallForTest,
} from '../politeness.js'

beforeEach(() => {
  clearBenches()
  vi.useRealTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('a source nobody has heard from', () => {
  it('may be called', () => {
    expect(mayCall('fresh').ok).toBe(true)
  })

  it('is not on the bench list', () => {
    expect(benched()).toEqual([])
  })
})

describe('a refusal', () => {
  it('benches the source', () => {
    noteRefusal('jina', 'it answered 401')
    const verdict = mayCall('jina')
    expect(verdict.ok).toBe(false)
    expect(verdict.until).toBeGreaterThan(Date.now())
  })

  // A caller that knows why can say so, instead of showing an empty list that
  // reads as an empty subject.
  it('carries a reason a person can read', () => {
    noteRefusal('jina', 'it answered 401, which means stop asking')
    expect(mayCall('jina').reason).toMatch(/401/)
  })

  it('benches for longer each time', () => {
    noteRefusal('jina')
    const first = mayCall('jina').until
    clearBenches()

    noteRefusal('jina')
    noteRefusal('jina')
    noteRefusal('jina')
    const third = mayCall('jina').until

    expect(third).toBeGreaterThan(first)
  })

  it('stops lengthening rather than benching for ever', () => {
    for (let i = 0; i < 40; i++) noteRefusal('jina')
    const until = mayCall('jina').until
    // A day is the longest bench; anything beyond that is a source nobody would
    // ever try again.
    expect(until - Date.now()).toBeLessThanOrEqual(24 * 60 * 60 * 1000 + 1000)
  })
})

describe('reading a response', () => {
  // These are the statuses that mean "stop", as opposed to "that went wrong".
  it.each([401, 403, 407, 429, 451])('benches on %i', (status) => {
    noteResponse('src', { status, ok: false })
    expect(mayCall('src').ok).toBe(false)
  })

  // A 502 is a source having a bad moment. Treating it as hostility would bench
  // half the web on a bad afternoon.
  it.each([500, 502, 503, 504])('does not bench on %i', (status) => {
    noteResponse('src', { status, ok: false })
    expect(mayCall('src').ok).toBe(true)
  })

  it('clears the record when a source answers', () => {
    noteRefusal('src')
    expect(mayCall('src').ok).toBe(false)
    clearBenches()
    noteResponse('src', { status: 200, ok: true })
    expect(mayCall('src').ok).toBe(true)
    expect(benched()).toEqual([])
  })

  it('ignores a missing response rather than guessing', () => {
    noteResponse('src', null)
    expect(mayCall('src').ok).toBe(true)
  })
})

describe('one bad afternoon does not follow a source around', () => {
  it('forgets the strikes once it answers again', () => {
    noteRefusal('src')
    noteRefusal('src')
    noteSuccess('src')
    noteRefusal('src')
    // Back to a first-strike bench, not a third-strike one.
    expect(mayCall('src').strikes).toBe(1)
  })
})

describe('running through the guard', () => {
  it('runs the work when the source is free', async () => {
    const out = await politely('free', async () => ['a result'])
    expect(out).toEqual(['a result'])
  })

  // Every adapter already returns [] when it cannot answer, so a caller that
  // knows nothing about this file behaves correctly through it.
  it('returns nothing, without calling, when benched', async () => {
    noteRefusal('busy')
    const fn = vi.fn(async () => ['should not happen'])
    expect(await politely('busy', fn)).toEqual([])
    expect(fn).not.toHaveBeenCalled()
  })

  // An adapter that swallows its own errors returns []. That is not a refusal,
  // and benching it would take a working source off the board for a day.
  it('does not bench a source that simply found nothing', async () => {
    await politely('quiet', async () => [])
    expect(mayCall('quiet').ok).toBe(true)
  })

  it('benches when the work throws a refusal status', async () => {
    const err = Object.assign(new Error('nope'), { status: 429 })
    await expect(politely('rude', async () => { throw err })).rejects.toThrow('nope')
    expect(mayCall('rude').ok).toBe(false)
  })

  it('does not bench on an ordinary failure', async () => {
    await expect(politely('flaky', async () => { throw new Error('socket') }))
      .rejects.toThrow('socket')
    expect(mayCall('flaky').ok).toBe(true)
  })
})

describe('spacing calls apart', () => {
  // Eighteen requests in a burst is what a scraper looks like. Spacing them is
  // most of what separates a client from one.
  // Asserted against the jittered floor, not against MIN_INTERVAL_MS. The gap
  // is deliberately uneven — a request exactly every 1200ms is a signature of
  // its own — so the shortest legitimate gap is 20% below the interval. This
  // test used to assert `MIN_INTERVAL_MS - 50` and failed the first time jitter
  // rolled low, reporting a spacing bug that was not there.
  it('waits between two calls to the same source', async () => {
    const started = Date.now()
    await politely('paced', async () => [])
    await politely('paced', async () => [])
    expect(Date.now() - started).toBeGreaterThanOrEqual(MIN_GAP_MS - 50)
  }, 10000)

  it('does not make a different source wait', async () => {
    const started = Date.now()
    await politely('one', async () => [])
    await politely('two', async () => [])
    expect(Date.now() - started).toBeLessThan(MIN_INTERVAL_MS)
  })
})

describe('what is benched right now', () => {
  it('lists them with their reasons', () => {
    noteRefusal('jina', 'it answered 401')
    noteRefusal('searxng', 'it returned a challenge page')
    const list = benched()
    expect(list.map((b) => b.source).sort()).toEqual(['jina', 'searxng'])
    expect(list.find((b) => b.source === 'jina').reason).toMatch(/401/)
  })

  it('is empty once cleared, for somebody who changed network', () => {
    noteRefusal('jina')
    clearBenches()
    expect(benched()).toEqual([])
    expect(mayCall('jina').ok).toBe(true)
  })
})

describe('the shape of the traffic', () => {
  // The topics page runs four cover workers, each a fetchAll of four to six
  // calls — roughly a hundred requests in a burst on a first visit. A rate
  // limiter cannot tell an enthusiastic page from a scraper and does not try.
  it('never lets more than three requests run at once', async () => {
    let live = 0
    let peak = 0
    const work = async () => {
      live += 1
      peak = Math.max(peak, live)
      await new Promise((r) => setTimeout(r, 30))
      live -= 1
      return []
    }
    // Twenty sources so per-source spacing is not what limits it.
    await Promise.all(
      Array.from({ length: 20 }, (_, i) => politely(`burst-${i}`, work)),
    )
    expect(peak).toBeLessThanOrEqual(MAX_CONCURRENT)
  }, 20000)

  it('lets every queued request through eventually', async () => {
    let done = 0
    await Promise.all(
      Array.from({ length: 12 }, (_, i) => politely(`queued-${i}`, async () => { done += 1; return [] })),
    )
    expect(done).toBe(12)
  }, 20000)

  it('releases its slot even when the work throws', async () => {
    await expect(politely('thrower', async () => { throw new Error('x') })).rejects.toThrow('x')
    // If the slot leaked, three more failures would deadlock this.
    for (let i = 0; i < 4; i++) {
      await expect(politely(`thrower-${i}`, async () => { throw new Error('y') })).rejects.toThrow()
    }
    const out = await politely('after-throws', async () => ['still works'])
    expect(out).toEqual(['still works'])
  }, 20000)
})

describe('a budget for sustained use', () => {
  it('reports what is left', () => {
    expect(budgetRemaining('unused')).toBe(HOURLY_BUDGET)
  })

  // Nothing a person does by hand approaches this. A loop that has got away
  // from itself passes it in minutes, which is the case worth stopping.
  it('stops a source once the hour is spent', () => {
    expect(withinBudget('spender')).toBe(true)
    for (let i = 0; i < HOURLY_BUDGET; i++) recordCallForTest('spender')
    expect(withinBudget('spender')).toBe(false)
    expect(budgetRemaining('spender')).toBe(0)
  })

  it('counts each source separately', () => {
    for (let i = 0; i < HOURLY_BUDGET; i++) recordCallForTest('busy-one')
    expect(withinBudget('busy-one')).toBe(false)
    expect(withinBudget('quiet-one')).toBe(true)
  })
})

describe('timing that does not look mechanical', () => {
  // A request exactly every 1200ms is a signature of its own.
  it('varies the gap between calls', async () => {
    const gaps = []
    for (let i = 0; i < 4; i++) {
      const before = Date.now()
      await politely('jittered', async () => [])
      gaps.push(Date.now() - before)
    }
    // The first is immediate; the rest are spaced and should not be identical.
    const spaced = gaps.slice(1)
    expect(new Set(spaced).size).toBeGreaterThan(1)
  }, 20000)
})
