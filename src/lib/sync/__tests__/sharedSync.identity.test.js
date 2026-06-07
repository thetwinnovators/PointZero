import { describe, it, expect, beforeEach, vi } from 'vitest'
import { getInstance } from '../sharedSync.js'

describe('sharedSync getInstance', () => {
  beforeEach(() => { localStorage.clear(); vi.unstubAllEnvs() })

  it('uses the chosen username over the env default', () => {
    vi.stubEnv('VITE_INSTANCE_ID', 'jeno')
    localStorage.setItem('flowagent.share.username', 'bro')
    expect(getInstance()).toBe('bro')
  })

  it('falls back to the env default when no username is set', () => {
    vi.stubEnv('VITE_INSTANCE_ID', 'jeno')
    expect(getInstance()).toBe('jeno')
  })
})
