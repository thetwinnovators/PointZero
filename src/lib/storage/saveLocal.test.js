// A failed write is loud for work and quiet for preferences.
//
// Twenty-one sites wrote `try { localStorage.setItem(...) } catch {}`, and a
// Flow Reports scan was right about all of them — but they are not the same
// fault. Losing "the sidebar is collapsed" costs nothing. Losing a content
// draft costs the work somebody just did, while the screen goes on showing it
// as saved. A helper that reported both would be noise; one that reported
// neither is what was already there.

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { saveLocal, readLocal, dropLocal } from './saveLocal.js'
import { listSignals, __resetForTest } from '../telemetry/signals.js'

let store

beforeEach(() => {
  __resetForTest()
  store = {}
  vi.stubGlobal('localStorage', {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = v },
    removeItem: (k) => { delete store[k] },
  })
})

const refuseWrites = (name = 'QuotaExceededError') => {
  localStorage.setItem = () => { const e = new Error(name); e.name = name; throw e }
}

describe('when the write succeeds', () => {
  it('stores it and says so', () => {
    expect(saveLocal('k', { a: 1 })).toBe(true)
    expect(JSON.parse(store.k)).toEqual({ a: 1 })
  })

  it('passes a string through without double-encoding it', () => {
    saveLocal('k', 'plain')
    expect(store.k).toBe('plain')
  })

  it('reports nothing', () => {
    saveLocal('k', 1, { matters: true, what: 'A thing' })
    expect(listSignals()).toHaveLength(0)
  })
})

describe('when the browser refuses', () => {
  // The case the helper exists for. Three real causes — quota, blocked site
  // data, private window — and all three leave the app running happily while
  // keeping nothing.
  it('says so for something a person typed', () => {
    refuseWrites()
    expect(saveLocal('drafts', [1], { matters: true, what: 'Your content draft' })).toBe(false)
    const s = listSignals()[0]
    expect(s.level).toBe('error')
    expect(s.title).toBe('Your content draft was not saved')
    expect(s.detail).toMatch(/gone on reload/)
  })

  it('stays quiet for a preference', () => {
    refuseWrites()
    expect(saveLocal('fm_nav_collapsed', '1')).toBe(false)
    expect(listSignals()).toHaveLength(0)
  })

  // Both answers are "false" — the caller can always check. What differs is
  // whether anybody is told, and that is the decision the call site makes.
  it('returns false either way', () => {
    refuseWrites()
    expect(saveLocal('a', 1)).toBe(false)
    expect(saveLocal('b', 1, { matters: true })).toBe(false)
  })

  it('names the cause it was given', () => {
    refuseWrites('SecurityError')
    saveLocal('k', 1, { matters: true, what: 'X' })
    expect(listSignals()[0].detail).toMatch(/SecurityError/)
  })
})

describe('reading', () => {
  // The opposite answer on purpose: absent and corrupt both mean "use the
  // default", and there is nothing a person would do with the news.
  it('falls back when there is nothing', () => {
    expect(readLocal('missing', 'fallback')).toBe('fallback')
  })

  it('falls back when what is there is not JSON', () => {
    store.k = '{ not json'
    expect(readLocal('k', [])).toEqual([])
    expect(listSignals()).toHaveLength(0)
  })

  it('returns what was stored', () => {
    saveLocal('k', { a: 1 })
    expect(readLocal('k')).toEqual({ a: 1 })
  })
})

describe('removing', () => {
  it('removes, and survives a browser that refuses', () => {
    saveLocal('k', 1)
    expect(dropLocal('k')).toBe(true)
    localStorage.removeItem = () => { throw new Error('nope') }
    expect(dropLocal('k')).toBe(false)
  })
})
