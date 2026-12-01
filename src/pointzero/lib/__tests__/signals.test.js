// Nothing fails quietly — and nothing drowns out anything else either.

import { describe, it, expect, beforeEach } from 'vitest'
import {
  signal, listSignals, signalCounts, markSeen, clearSignals, onSignals,
  signalResponse, signalEmpty, __resetForTest,
} from '../signals.js'

beforeEach(() => { __resetForTest() })

describe('recording something that did not work', () => {
  it('keeps it, newest first', () => {
    signal({ level: 'error', source: 'daemon', title: 'first' })
    signal({ level: 'error', source: 'daemon', title: 'second' })
    expect(listSignals().map((s) => s.title)).toEqual(['second', 'first'])
  })

  it('refuses a signal with nothing to say', () => {
    expect(signal({ level: 'error' })).toBeNull()
    expect(signal({ title: 'no source' })).toBeNull()
    expect(listSignals()).toHaveLength(0)
  })

  it('treats an unknown level as information rather than dropping it', () => {
    signal({ level: 'catastrophe', source: 'x', title: 'y' })
    expect(listSignals()[0].level).toBe('info')
  })
})

describe('a retry loop', () => {
  // Forty identical rows is a different way of hiding everything else. The
  // task driver really did retry one blocked task fifty times.
  it('folds into one row with a count', () => {
    for (let i = 0; i < 50; i++) {
      signal({ level: 'refused', source: 'search:searxng', title: 'brave refused' })
    }
    expect(listSignals()).toHaveLength(1)
    expect(listSignals()[0].count).toBe(50)
  })

  it('moves the repeat back to the top, because it is the newest thing', () => {
    signal({ level: 'error', source: 'a', title: 'old' })
    signal({ level: 'error', source: 'b', title: 'new' })
    signal({ level: 'error', source: 'a', title: 'old' })
    expect(listSignals().map((s) => s.title)).toEqual(['old', 'new'])
  })

  // The detail changes between attempts — "16 fetched" then "8 fetched" — and
  // the newest one is the one worth keeping.
  it('keeps the latest detail', () => {
    signal({ level: 'refused', source: 'a', title: 't', detail: 'first go' })
    signal({ level: 'refused', source: 'a', title: 't', detail: 'second go' })
    expect(listSignals()[0].detail).toBe('second go')
  })

  it('does not fold two different kinds of the same failure', () => {
    signal({ level: 'refused', source: 'a', title: 't' })
    signal({ level: 'error', source: 'a', title: 't' })
    expect(listSignals()).toHaveLength(2)
  })
})

describe('what the badge needs', () => {
  it('counts what has not been looked at', () => {
    signal({ level: 'error', source: 'a', title: '1' })
    signal({ level: 'degraded', source: 'b', title: '2' })
    expect(signalCounts().unseen).toBe(2)
    markSeen()
    expect(signalCounts().unseen).toBe(0)
  })

  it('reports the worst unread level, not the newest', () => {
    signal({ level: 'error', source: 'a', title: 'bad' })
    signal({ level: 'info', source: 'b', title: 'fine' })
    expect(signalCounts().worst).toBe('error')
  })

  it('has no worst when everything has been seen', () => {
    signal({ level: 'error', source: 'a', title: 'x' })
    markSeen()
    expect(signalCounts().worst).toBeNull()
  })

  // A repeat is news again. Somebody who dismissed "brave refused" an hour ago
  // should know it is still happening.
  it('marks a folded repeat unread again', () => {
    signal({ level: 'refused', source: 'a', title: 't' })
    markSeen()
    signal({ level: 'refused', source: 'a', title: 't' })
    expect(signalCounts().unseen).toBe(1)
  })
})

describe('subscribers', () => {
  it('hear about every signal', () => {
    const seen = []
    onSignals((all) => seen.push(all.length))
    signal({ level: 'info', source: 'a', title: '1' })
    signal({ level: 'info', source: 'a', title: '2' })
    expect(seen).toEqual([1, 2])
  })

  it('carry on when one of them throws', () => {
    const good = []
    onSignals(() => { throw new Error('bad listener') })
    onSignals((all) => good.push(all.length))
    signal({ level: 'info', source: 'a', title: '1' })
    expect(good).toEqual([1])
  })

  it('hear about a clear', () => {
    let last = null
    signal({ level: 'info', source: 'a', title: '1' })
    onSignals((all) => { last = all })
    clearSignals()
    expect(last).toEqual([])
  })
})

describe('the helpers, which exist so reporting is shorter than not reporting', () => {
  it.each([401, 403, 429, 451])('calls %i a refusal, not an error', (status) => {
    signalResponse('search:jina', { ok: false, status }, 'Jina')
    expect(listSignals()[0].level).toBe('refused')
    __resetForTest()
  })

  // A 502 is worth retrying and a 401 is not. Folding them together is how a
  // client earns a reputation.
  it.each([500, 502, 503])('calls %i an error', (status) => {
    signalResponse('daemon', { ok: false, status }, 'The daemon')
    expect(listSignals()[0].level).toBe('error')
    __resetForTest()
  })

  it('says nothing about a response that worked', () => {
    expect(signalResponse('a', { ok: true, status: 200 }, 'x')).toBeNull()
    expect(listSignals()).toHaveLength(0)
  })

  it('has a name for the case that has no natural place to be noticed', () => {
    signalEmpty('search:searxng', 'The general lane', '5 engines unresponsive')
    const s = listSignals()[0]
    expect(s.level).toBe('degraded')
    expect(s.title).toMatch(/answered with nothing/)
  })
})
