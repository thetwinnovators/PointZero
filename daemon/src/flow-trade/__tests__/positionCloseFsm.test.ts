import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { canRequestClose, CLOSE_RETRY_AFTER_MS } from '../positionCloseFsm.js'

const NOW = 1_700_000_000_000
const closing = (source: string, agoMs: number) => ({
  close_state: 'closing', close_source: source,
  close_requested_at: new Date(NOW - agoMs).toISOString(),
})

describe('positionCloseFsm — one close at a time, human wins', () => {
  it('a fresh position accepts any close request', () => {
    assert.equal(canRequestClose({}, 'ai', NOW).ok, true)
    assert.equal(canRequestClose({ close_state: null }, 'human', NOW).ok, true)
  })

  it('a second AI request while one is in flight is rejected', () => {
    const r = canRequestClose(closing('ai', 5_000), 'ai', NOW)
    assert.equal(r.ok, false)
    assert.match((r as any).reason, /in flight/)
  })

  it('system cannot supersede a human close in flight', () => {
    assert.equal(canRequestClose(closing('human', 5_000), 'system', NOW).ok, false)
  })

  it('HUMAN supersedes an in-flight AI close (PRD §4.3 priority)', () => {
    const r = canRequestClose(closing('ai', 5_000), 'human', NOW)
    assert.equal(r.ok, true)
    assert.match((r as any).note, /human override/)
  })

  it('a duplicate human request (double-click) is rejected', () => {
    assert.equal(canRequestClose(closing('human', 2_000), 'human', NOW).ok, false)
  })

  it('a stale in-flight close is retryable — a crashed attempt cannot wedge the position', () => {
    const r = canRequestClose(closing('ai', CLOSE_RETRY_AFTER_MS + 1_000), 'ai', NOW)
    assert.equal(r.ok, true)
    assert.match((r as any).note, /stale/)
  })

  it('closed rejects, error retries', () => {
    assert.equal(canRequestClose({ close_state: 'closed' }, 'human', NOW).ok, false)
    assert.equal(canRequestClose({ close_state: 'error' }, 'ai', NOW).ok, true)
  })
})
