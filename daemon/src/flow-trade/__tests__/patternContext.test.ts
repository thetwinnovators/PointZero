import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { patternContext, CONTEXT_WINDOW_MS } from '../patternContext.js'

const NOW = 1_700_000_000_000
const read = (type: string, isBullish: boolean, agoMin: number, confirmed = true) =>
  ({ type, isBullish, confirmed, at: NOW - agoMin * 60_000 })

describe('patternContext — multi-pattern structure, measured not gating', () => {
  it('a hammer after three black crows reads as a REVERSAL', () => {
    const ctx = patternContext([read('three_black_crows', false, 3), read('hammer', true, 1)], NOW)
    assert.equal(ctx?.kind, 'reversal')
    assert.equal(ctx?.streak, 1)
    assert.equal(ctx?.seq, 'three_black_crows>hammer')
    assert.equal(ctx?.isBullish, true)
  })

  it('back-to-back same-direction reads are a CONTINUATION streak', () => {
    const ctx = patternContext(
      [read('marubozu_bull', true, 5), read('inside_bar_bull', true, 3), read('hammer', true, 1)], NOW)
    assert.equal(ctx?.kind, 'continuation')
    assert.equal(ctx?.streak, 3)
  })

  it('one read alone is SINGLE — no structure claimed', () => {
    const ctx = patternContext([read('doji', true, 2)], NOW)
    assert.equal(ctx?.kind, 'single')
    assert.equal(ctx?.streak, 1)
  })

  it('stale reads outside the window are not structure', () => {
    const ctx = patternContext(
      [read('three_black_crows', false, 40), read('hammer', true, 1)], NOW)
    assert.equal(ctx?.kind, 'single') // the crows read aged out
    assert.equal(patternContext([read('doji', true, CONTEXT_WINDOW_MS / 60_000 + 5)], NOW), null)
  })

  it('sequence signature keeps at most the last three reads, oldest first', () => {
    const ctx = patternContext(
      [read('a', true, 8), read('b', true, 6), read('c', true, 4), read('d', true, 2)], NOW)
    assert.equal(ctx?.seq, 'b>c>d')
  })
})
