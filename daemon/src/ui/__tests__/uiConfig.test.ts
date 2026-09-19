// daemon/src/ui/__tests__/uiConfig.test.ts
//
// The port is a data address, not a preference. These tests exist so that a
// future reader who sees a hardcoded 5273 and wants to tidy it finds out why
// it is there before they succeed.

import { describe, it, expect } from 'vitest'
import { uiMode, UI_PORT, portConflictMessage } from '../uiConfig.js'

describe('the pinned UI port', () => {
  it('is 5273, because that is where the data is', () => {
    expect(UI_PORT).toBe(5273)
  })

  it('is off unless explicitly turned on, so development is untouched', () => {
    expect(uiMode({}).serveUi).toBe(false)
    expect(uiMode({ FLOWAGENT_SERVE_UI: '1' }).serveUi).toBe(true)
  })

  it('binds the pinned port when serving the UI', () => {
    expect(uiMode({ FLOWAGENT_SERVE_UI: '1' }).port).toBe(5273)
  })

  it('leaves the port to the caller when not serving the UI', () => {
    expect(uiMode({}).port).toBeNull()
  })

  it('allows an override, for a second machine or a port clash', () => {
    expect(uiMode({ FLOWAGENT_SERVE_UI: '1', FLOWAGENT_UI_PORT: '6000' }).port).toBe(6000)
  })

  // The message is the whole mitigation for the worst failure mode, so it is
  // tested like a feature.
  it('explains what a port conflict would cost, not just that it happened', () => {
    const m = portConflictMessage(5273)
    expect(m).toMatch(/5273/)
    expect(m).toMatch(/documents|data/i)
    expect(m).toMatch(/FlowAgentDaemon/)
  })
})
