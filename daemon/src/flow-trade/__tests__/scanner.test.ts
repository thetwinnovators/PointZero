import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { Scanner } from '../scanner.js'
import type { Bar } from '../indicators.js'

function bars(n: number, start = 1_700_000_000_000): Bar[] {
  return Array.from({ length: n }, (_, i) => ({
    symbol: 'AAPL', open: 100 + i, high: 101 + i, low: 99 + i, close: 100.5 + i,
    volume: 1000 + i, timestamp: start + i * 60_000,
  }))
}

describe('Scanner.restoreBars (warm-start seeding)', () => {
  it('seeds completed bars the scanner can read back', () => {
    const s = new Scanner()
    s.restoreBars('AAPL', bars(25))
    assert.equal(s.getBars('AAPL').length, 25)
  })

  it('caps restored bars at the aggregator max (25)', () => {
    const s = new Scanner()
    s.restoreBars('AAPL', bars(40))
    assert.equal(s.getBars('AAPL').length, 25)
    // keeps the most-recent bars (last timestamp preserved)
    const kept = s.getBars('AAPL')
    assert.equal(kept.at(-1)!.timestamp, bars(40).at(-1)!.timestamp)
  })

  it('is a no-op for an empty bar set', () => {
    const s = new Scanner()
    s.restoreBars('AAPL', [])
    assert.equal(s.getBars('AAPL').length, 0)
  })
})
