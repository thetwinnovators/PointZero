import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { classifyBracketCloseReason } from '../positionClose.js'

describe('classifyBracketCloseReason', () => {
  // Regression: HOOD short — entry 107.13, stop 108.42, target 106.18 — covered
  // at ~108.14 (a small LOSS, never reached the 106.18 target). The old logic
  // tested only the stop side (108.14 < 108.42 → not stop → "target_hit") and
  // mislabeled this loss as a target hit.
  it('a short covered at a loss between entry and stop is stop_hit, not target_hit', () => {
    assert.equal(classifyBracketCloseReason(108.14, 108.42, 106.18), 'stop_hit')
  })

  it('a short covered near its target is target_hit', () => {
    assert.equal(classifyBracketCloseReason(106.25, 108.42, 106.18), 'target_hit')
  })

  it('a long stopped out below entry is stop_hit', () => {
    // entry 100, stop 98, target 104; filled ~97.9
    assert.equal(classifyBracketCloseReason(97.9, 98, 104), 'stop_hit')
  })

  it('a long hitting its target is target_hit', () => {
    assert.equal(classifyBracketCloseReason(104.1, 98, 104), 'target_hit')
  })

  it('classifies by proximity (slippage-tolerant), not exact level', () => {
    // Fill slipped past the target — still closer to target than to stop.
    assert.equal(classifyBracketCloseReason(105.9, 108.42, 106.18), 'target_hit')
  })

  it('a fill exactly on the stop is stop_hit (ties resolve to stop)', () => {
    assert.equal(classifyBracketCloseReason(108.42, 108.42, 106.18), 'stop_hit')
  })
})
