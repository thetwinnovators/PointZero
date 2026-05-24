import { vi, describe, it, expect, afterEach } from 'vitest'

// Re-import fresh each test group to avoid module-level caching
describe('VOICE_CAPS constants', () => {
  afterEach(() => {
    vi.resetModules()
  })

  it('exports the three expected capability strings', async () => {
    const { VOICE_CAPS } = await import('./voiceCapability.js')
    expect(VOICE_CAPS.WAKE_WORD_SUPPORTED).toBe('wake_word_supported')
    expect(VOICE_CAPS.PUSH_TO_TALK_ONLY).toBe('push_to_talk_only')
    expect(VOICE_CAPS.VOICE_UNAVAILABLE).toBe('voice_unavailable')
  })
})

describe('getVoiceCapability', () => {
  afterEach(() => {
    vi.resetModules()
    delete window.__FLOWMAP_DESKTOP__
    delete window.electronAPI
    delete window.SpeechRecognition
    delete window.webkitSpeechRecognition
    // Restore navigator.mediaDevices if we made it configurable
    try {
      Object.defineProperty(navigator, 'mediaDevices', {
        value: undefined,
        configurable: true,
        writable: true,
      })
    } catch {}
  })

  it('returns push_to_talk_only when mediaDevices is present and no desktop flag', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn() },
      configurable: true, writable: true,
    })
    const { getVoiceCapability, VOICE_CAPS } = await import('./voiceCapability.js')
    expect(getVoiceCapability()).toBe(VOICE_CAPS.PUSH_TO_TALK_ONLY)
  })

  it('returns voice_unavailable when navigator.mediaDevices is absent', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: undefined,
      configurable: true, writable: true,
    })
    const { getVoiceCapability, VOICE_CAPS } = await import('./voiceCapability.js')
    expect(getVoiceCapability()).toBe(VOICE_CAPS.VOICE_UNAVAILABLE)
  })

  it('returns wake_word_supported when window.__FLOWMAP_DESKTOP__ is set', async () => {
    window.__FLOWMAP_DESKTOP__ = true
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn() },
      configurable: true, writable: true,
    })
    const { getVoiceCapability, VOICE_CAPS } = await import('./voiceCapability.js')
    expect(getVoiceCapability()).toBe(VOICE_CAPS.WAKE_WORD_SUPPORTED)
  })

  it('returns wake_word_supported when window.electronAPI is present', async () => {
    window.electronAPI = {}
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn() },
      configurable: true, writable: true,
    })
    const { getVoiceCapability, VOICE_CAPS } = await import('./voiceCapability.js')
    expect(getVoiceCapability()).toBe(VOICE_CAPS.WAKE_WORD_SUPPORTED)
    delete window.electronAPI
  })

  it('returns push_to_talk_only when SpeechRecognition is present in browser (no desktop flag)', async () => {
    // SpeechRecognition is one-shot, not always-listening — NOT wake-word capable.
    // Browser context without __FA_SHELL__ must be PUSH_TO_TALK_ONLY.
    window.SpeechRecognition = vi.fn()
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn() },
      configurable: true, writable: true,
    })
    const { getVoiceCapability, VOICE_CAPS } = await import('./voiceCapability.js')
    expect(getVoiceCapability()).toBe(VOICE_CAPS.PUSH_TO_TALK_ONLY)
  })

  it('returns push_to_talk_only when webkitSpeechRecognition is present (no desktop flag)', async () => {
    // Same reasoning — browser webkit SR is not a wake-word engine.
    window.webkitSpeechRecognition = vi.fn()
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn() },
      configurable: true, writable: true,
    })
    const { getVoiceCapability, VOICE_CAPS } = await import('./voiceCapability.js')
    expect(getVoiceCapability()).toBe(VOICE_CAPS.PUSH_TO_TALK_ONLY)
  })

  it('returns push_to_talk_only when no SR API and no desktop flag', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn() },
      configurable: true, writable: true,
    })
    // Ensure no SR API present (jsdom doesn't add it, but be explicit)
    delete window.SpeechRecognition
    delete window.webkitSpeechRecognition
    const { getVoiceCapability, VOICE_CAPS } = await import('./voiceCapability.js')
    expect(getVoiceCapability()).toBe(VOICE_CAPS.PUSH_TO_TALK_ONLY)
  })
})

describe('isWakeWordSupported', () => {
  afterEach(() => {
    vi.resetModules()
    delete window.__FLOWMAP_DESKTOP__
    delete window.SpeechRecognition
    delete window.webkitSpeechRecognition
    // Restore navigator.mediaDevices if we made it configurable
    try {
      Object.defineProperty(navigator, 'mediaDevices', {
        value: undefined,
        configurable: true,
        writable: true,
      })
    } catch {}
  })

  it('returns false in a plain browser without SpeechRecognition', async () => {
    // jsdom does not add SpeechRecognition; explicitly clear to be safe
    delete window.SpeechRecognition
    delete window.webkitSpeechRecognition
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn() },
      configurable: true, writable: true,
    })
    const { isWakeWordSupported } = await import('./voiceCapability.js')
    expect(isWakeWordSupported()).toBe(false)
  })

  it('returns true when __FLOWMAP_DESKTOP__ is set', async () => {
    window.__FLOWMAP_DESKTOP__ = true
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn() },
      configurable: true, writable: true,
    })
    const { isWakeWordSupported } = await import('./voiceCapability.js')
    expect(isWakeWordSupported()).toBe(true)
  })

  it('returns false when SpeechRecognition is present in browser (no desktop flag)', async () => {
    // Browser SR is not a wake-word engine — must return false in browser context.
    window.SpeechRecognition = vi.fn()
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn() },
      configurable: true, writable: true,
    })
    const { isWakeWordSupported } = await import('./voiceCapability.js')
    expect(isWakeWordSupported()).toBe(false)
  })
})
