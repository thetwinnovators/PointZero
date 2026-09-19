// daemon/src/ui/__tests__/uiConfig.test.ts
//
// The port is a data address, not a preference. These tests exist so that a
// future reader who sees a hardcoded 5273 and wants to tidy it finds out why
// it is there before they succeed.

import { describe, it, expect } from 'vitest'
import { uiMode, UI_PORT, portConflictMessage, portToBind, isPinnedPortConflict } from '../uiConfig.js'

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

  // Only a positive, finite number is a usable override. Anything else is
  // far more likely a blank, unset, or malformed env var than a deliberate
  // "bind to 0" — and silently honoring it would defeat the whole point of
  // pinning. Every one of these must fall back to 5273.
  it('falls back to 5273 when the override is not a usable port', () => {
    expect(uiMode({ FLOWAGENT_SERVE_UI: '1', FLOWAGENT_UI_PORT: 'abc' }).port).toBe(5273)
    expect(uiMode({ FLOWAGENT_SERVE_UI: '1', FLOWAGENT_UI_PORT: '-1' }).port).toBe(5273)
    expect(uiMode({ FLOWAGENT_SERVE_UI: '1', FLOWAGENT_UI_PORT: '0' }).port).toBe(5273)
    expect(uiMode({ FLOWAGENT_SERVE_UI: '1', FLOWAGENT_UI_PORT: '' }).port).toBe(5273)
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

// server.ts calls portToBind() and isPinnedPortConflict() rather than
// inlining their logic, precisely so that a mutation — `mode.port` and
// `configuredPort` swapping precedence, or the conflict check's `&&`
// flipping to `||` — fails a test here instead of only showing up as
// silently-wrong behaviour in a running daemon.
describe('portToBind — which port actually gets bound', () => {
  it('uses the configured port when not serving the UI, unchanged from before this module existed', () => {
    expect(portToBind(uiMode({}), 53438)).toBe(53438)
  })

  it('falls back to 0 (the OS picks) when not serving the UI and nothing is configured', () => {
    expect(portToBind(uiMode({}), 0)).toBe(0)
  })

  it('uses the pinned port when serving the UI, even though a configured port was also passed in', () => {
    expect(portToBind(uiMode({ FLOWAGENT_SERVE_UI: '1' }), 53438)).toBe(5273)
  })

  it('uses the override over the configured port when serving the UI', () => {
    expect(portToBind(uiMode({ FLOWAGENT_SERVE_UI: '1', FLOWAGENT_UI_PORT: '6000' }), 53438)).toBe(6000)
  })
})

describe('isPinnedPortConflict — is this the conflict we came to catch', () => {
  const addrInUse = Object.assign(new Error('listen EADDRINUSE: address already in use'), { code: 'EADDRINUSE' })

  it('is true for EADDRINUSE while serving the UI — the case the daemon must catch', () => {
    expect(isPinnedPortConflict(uiMode({ FLOWAGENT_SERVE_UI: '1' }), addrInUse)).toBe(true)
  })

  // This is the one that matters: plain-mode behaviour (no UI serving) must
  // be completely unchanged, including whatever it already did on
  // EADDRINUSE, which is not this module's concern.
  it('is false for EADDRINUSE when NOT serving the UI', () => {
    expect(isPinnedPortConflict(uiMode({}), addrInUse)).toBe(false)
  })

  it('is false for a different error while serving the UI', () => {
    const other = Object.assign(new Error('permission denied'), { code: 'EACCES' })
    expect(isPinnedPortConflict(uiMode({ FLOWAGENT_SERVE_UI: '1' }), other)).toBe(false)
  })

  it('is false for a non-error value, rather than throwing', () => {
    expect(isPinnedPortConflict(uiMode({ FLOWAGENT_SERVE_UI: '1' }), 'boom')).toBe(false)
    expect(isPinnedPortConflict(uiMode({ FLOWAGENT_SERVE_UI: '1' }), null)).toBe(false)
  })
})
