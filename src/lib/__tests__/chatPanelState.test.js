/**
 * The panel's remembered position.
 *
 * These tests exist because the first version of this looked correct and did
 * not work: the mode was written on every change and read back as the default
 * every time, so the panel silently re-docked itself on each reload. Nothing
 * threw, nothing logged, and the value was sitting in storage the whole time.
 *
 * The round trip is therefore the thing under test, not the write.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { loadPanelPrefs, savePanelPrefs } from '../chatPanelState.js'

const KEYS = {
  open: 'flowagent.chat.open',
  minimized: 'flowagent.chat.minimized',
  mode: 'flowagent.chat.mode',
}

describe('panel preferences', () => {
  beforeEach(() => { localStorage.clear() })

  it('defaults to docked and open when nothing is stored', () => {
    expect(loadPanelPrefs()).toEqual({ open: true, minimized: false, mode: 'side' })
  })

  it('round-trips every field', () => {
    for (const prefs of [
      { open: true, minimized: false, mode: 'floating' },
      { open: false, minimized: true, mode: 'side' },
      { open: true, minimized: true, mode: 'floating' },
    ]) {
      savePanelPrefs(prefs)
      expect(loadPanelPrefs()).toEqual(prefs)
    }
  })

  it('keeps a floating panel floating — the case that was broken', () => {
    savePanelPrefs({ open: true, minimized: false, mode: 'floating' })
    expect(loadPanelPrefs().mode).toBe('floating')
  })

  it('reads a bare token written by an earlier build', () => {
    // saveLocal used to store the string unchanged, which readLocal could not
    // parse. A preference saved then still has to survive the upgrade.
    localStorage.setItem(KEYS.mode, 'floating')
    expect(loadPanelPrefs().mode).toBe('floating')
  })

  it('falls back to docked for a value it does not recognise', () => {
    localStorage.setItem(KEYS.mode, JSON.stringify('sideways'))
    expect(loadPanelPrefs().mode).toBe('side')
  })

  it('leaves untouched fields alone', () => {
    savePanelPrefs({ open: false, minimized: true, mode: 'floating' })
    savePanelPrefs({ minimized: false })
    expect(loadPanelPrefs()).toEqual({ open: false, minimized: false, mode: 'floating' })
  })

  it('survives a browser that refuses storage', () => {
    const real = Storage.prototype.setItem
    Storage.prototype.setItem = () => { throw new DOMException('quota', 'QuotaExceededError') }
    try {
      expect(() => savePanelPrefs({ open: true, minimized: true, mode: 'floating' })).not.toThrow()
    } finally {
      Storage.prototype.setItem = real
    }
  })
})
