import { vi, describe, it, expect, beforeEach } from 'vitest'

// Re-import the module fresh for each test so WAKE_WORD_CONFIG re-reads localStorage
beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
})

describe('WAKE_WORD_CONFIG', () => {
  it('defaults to false when localStorage is empty', async () => {
    const { WAKE_WORD_CONFIG } = await import('./wakeWordConfig.js')
    expect(WAKE_WORD_CONFIG.enabled).toBe(false)
  })

  it('reads a persisted true from localStorage', async () => {
    localStorage.setItem('flowagent.voice.wakeWord', 'true')
    const { WAKE_WORD_CONFIG } = await import('./wakeWordConfig.js')
    expect(WAKE_WORD_CONFIG.enabled).toBe(true)
  })
})

describe('setWakeWordEnabled', () => {
  it('mutates WAKE_WORD_CONFIG.enabled', async () => {
    const { WAKE_WORD_CONFIG, setWakeWordEnabled } = await import('./wakeWordConfig.js')
    setWakeWordEnabled(true)
    expect(WAKE_WORD_CONFIG.enabled).toBe(true)
  })

  it('writes "true" to localStorage', async () => {
    const { setWakeWordEnabled } = await import('./wakeWordConfig.js')
    setWakeWordEnabled(true)
    expect(localStorage.getItem('flowagent.voice.wakeWord')).toBe('true')
  })

  it('writes "false" to localStorage', async () => {
    const { setWakeWordEnabled } = await import('./wakeWordConfig.js')
    setWakeWordEnabled(false)
    expect(localStorage.getItem('flowagent.voice.wakeWord')).toBe('false')
  })
})
