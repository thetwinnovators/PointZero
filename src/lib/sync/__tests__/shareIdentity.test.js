import { describe, it, expect, beforeEach, vi } from 'vitest'
import { getUsername, setUsername, getDeviceKey, isUsernameTaken } from '../shareIdentity.js'

describe('shareIdentity', () => {
  beforeEach(() => { localStorage.clear(); vi.unstubAllEnvs() })

  it('falls back to env instance id when no username is set', () => {
    vi.stubEnv('VITE_INSTANCE_ID', 'jeno')
    expect(getUsername()).toBe('jeno')
  })

  it('falls back to "local" when nothing is set', () => {
    vi.stubEnv('VITE_INSTANCE_ID', '')   // hermetic: ignore any .env.local value
    expect(getUsername()).toBe('local')
  })

  it('persists a set username and reads it back', () => {
    setUsername('  Bro  ')
    expect(getUsername()).toBe('Bro')               // trimmed
    expect(localStorage.getItem('flowagent.share.username')).toBe('Bro')
  })

  it('creates a stable device key once and reuses it', () => {
    const a = getDeviceKey()
    const b = getDeviceKey()
    expect(a).toBe(b)
    expect(a).toMatch(/^[a-z0-9]{8,}$/)
  })

  it('detects a username already used by a peer (case-insensitive)', () => {
    const peers = [{ instance: 'jeno' }, { instance: 'cousin' }]
    expect(isUsernameTaken('JENO', peers)).toBe(true)
    expect(isUsernameTaken('newname', peers)).toBe(false)
  })
})
