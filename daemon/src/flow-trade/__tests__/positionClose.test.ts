import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { classifyBracketCloseReason, isSyncCloseCandidate, shadowResolution } from '../positionClose.js'

describe('isSyncCloseCandidate — the broker-sync close guard', () => {
  // Regression: QQQ short 2026-07-24 — limit entry submitted at 16:28:01, the
  // 10-second sync ran before the fill, saw no broker position, and closed the
  // local row. The filled short then ran at the broker with no stop leg and no
  // local management: books said flat, remediation (open rows only) was blind.
  const NOW    = Date.parse('2026-07-24T16:28:08.000Z')
  const GRACE  = 30_000
  const qqq    = { symbol: 'QQQ', opened_at: '2026-07-24T16:28:01.216Z' }
  const none   = new Set<string>()

  it('a row whose entry order is still working is NEVER a close (the QQQ case)', () => {
    const workingOrders = new Set(['QQQ'])
    assert.equal(isSyncCloseCandidate(qqq, none, workingOrders, NOW, GRACE), false)
    // …even long past the grace window — an open order means in-flight, full stop.
    assert.equal(isSyncCloseCandidate(qqq, none, workingOrders, NOW + 10 * 60_000, GRACE), false)
  })

  it('pure fill-report lag is absorbed by the grace window', () => {
    // No position, no orders visible yet, 7 s after submit → too young to call.
    assert.equal(isSyncCloseCandidate(qqq, none, none, NOW, GRACE), false)
  })

  it('a position still live at the broker is not a close', () => {
    assert.equal(isSyncCloseCandidate(qqq, new Set(['QQQ']), none, NOW + 60 * 60_000, GRACE), false)
  })

  it('genuinely gone — no position, no working orders, past grace → close', () => {
    assert.equal(isSyncCloseCandidate(qqq, none, none, NOW + 60_000, GRACE), true)
  })
})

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

describe('shadowResolution', () => {
  // long: entry ~100, stop 98, target 104
  it('long resolves to target when price reaches the target', () => {
    assert.equal(shadowResolution('long', 104.0, 98, 104), 'target_hit')
  })
  it('long resolves to stop when price falls to the stop', () => {
    assert.equal(shadowResolution('long', 97.5, 98, 104), 'stop_hit')
  })
  it('long is unresolved between stop and target', () => {
    assert.equal(shadowResolution('long', 101.0, 98, 104), null)
  })

  // short: entry ~100, stop 102, target 96
  it('short resolves to target when price falls to the target', () => {
    assert.equal(shadowResolution('short', 96.0, 102, 96), 'target_hit')
  })
  it('short resolves to stop when price rises to the stop', () => {
    assert.equal(shadowResolution('short', 102.5, 102, 96), 'stop_hit')
  })
  it('short is unresolved between target and stop', () => {
    assert.equal(shadowResolution('short', 99.0, 102, 96), null)
  })

  it('a through-gap hitting both levels resolves to stop (conservative)', () => {
    // Long gapped below stop AND above target in one print → stop wins.
    assert.equal(shadowResolution('long', 97.0, 98, 96), 'stop_hit')
  })
})
