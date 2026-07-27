import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { activeBlackout, BLACKOUT_WINDOW } from '../newsBlackout.js'

// The July 2026 FOMC decision: 2026-07-29 14:00 ET = 18:00Z (built in).
const FOMC = Date.parse('2026-07-29T18:00:00Z')

describe('activeBlackout — no new real entries around scheduled releases', () => {
  it('blocks from 5 minutes before through 15 minutes after the release', () => {
    assert.equal(activeBlackout(FOMC - 5 * 60_000)?.name, 'FOMC decision')
    assert.equal(activeBlackout(FOMC)?.name,              'FOMC decision')
    assert.equal(activeBlackout(FOMC + 15 * 60_000)?.name, 'FOMC decision')
  })

  it('clear tape outside the window', () => {
    assert.equal(activeBlackout(FOMC - 6 * 60_000), null)
    assert.equal(activeBlackout(FOMC + 16 * 60_000), null)
    assert.equal(activeBlackout(Date.parse('2026-07-27T18:00:00Z')), null) // ordinary Monday
  })

  it('settings-provided extra events are honoured', () => {
    const extra = [{ name: 'NVDA earnings', at: '2026-08-26T20:05:00Z' }]
    const t = Date.parse('2026-08-26T20:00:00Z') // 5 min before
    assert.equal(activeBlackout(t, extra)?.name, 'NVDA earnings')
  })

  it('malformed extra events are ignored, never fatal', () => {
    const junk = [{ name: 'bad', at: 'not-a-date' }, { name: 'worse' } as any]
    assert.equal(activeBlackout(Date.parse('2026-07-27T18:00:00Z'), junk), null)
  })

  it('window constants match the doc: 5 before (§2), longer after (§5 stabilization)', () => {
    assert.equal(BLACKOUT_WINDOW.beforeMin, 5)
    assert.ok(BLACKOUT_WINDOW.afterMin >= 5)
  })
})
