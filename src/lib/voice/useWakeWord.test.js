import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import useWakeWord from './useWakeWord.js'

// ── Helpers ──────────────────────────────────────────────────────────────────

function withoutDesktopShell(fn) {
  const hadDesktop = '__FLOWMAP_DESKTOP__' in window
  delete window.__FLOWMAP_DESKTOP__
  try { return fn() } finally {
    if (hadDesktop) window.__FLOWMAP_DESKTOP__ = true
  }
}

function withDesktopShell(fn) {
  window.__FLOWMAP_DESKTOP__ = true
  try { return fn() } finally { delete window.__FLOWMAP_DESKTOP__ }
}

// ── Browser-mode tests (always the case today) ───────────────────────────────

describe('useWakeWord — browser mode (no desktop shell)', () => {
  it('does not throw when enabled=false', () => {
    withoutDesktopShell(() => {
      expect(() => renderHook(() => useWakeWord({ enabled: false }))).not.toThrow()
    })
  })

  it('does not throw when enabled=true', () => {
    withoutDesktopShell(() => {
      expect(() => renderHook(() => useWakeWord({ enabled: true }))).not.toThrow()
    })
  })

  it('never starts SpeechRecognition even when enabled=true', () => {
    withoutDesktopShell(() => {
      const mockStart = vi.fn()
      const MockSpeech = vi.fn(() => ({ start: mockStart, stop: vi.fn() }))
      window.SpeechRecognition = MockSpeech
      renderHook(() => useWakeWord({ enabled: true }))
      expect(mockStart).not.toHaveBeenCalled()
      expect(MockSpeech).not.toHaveBeenCalled()
      delete window.SpeechRecognition
    })
  })

  it('never dispatches fm-wake-word events', () => {
    withoutDesktopShell(() => {
      const handler = vi.fn()
      window.addEventListener('fm-wake-word', handler)
      renderHook(() => useWakeWord({ enabled: true }))
      expect(handler).not.toHaveBeenCalled()
      window.removeEventListener('fm-wake-word', handler)
    })
  })

  it('does not start SpeechRecognition when SpeechRecognition API is available', () => {
    withoutDesktopShell(() => {
      const mockStart = vi.fn()
      window.SpeechRecognition = vi.fn(() => ({ start: mockStart, stop: vi.fn() }))
      renderHook(() => useWakeWord({ enabled: true }))
      expect(mockStart).not.toHaveBeenCalled()
      delete window.SpeechRecognition
    })
  })
})

// ── Desktop-mode tests (future Electron build) ───────────────────────────────

describe('useWakeWord — desktop mode (future)', () => {
  it('does not throw when __FLOWMAP_DESKTOP__ is set and enabled=true', () => {
    withDesktopShell(() => {
      expect(() => renderHook(() => useWakeWord({ enabled: true }))).not.toThrow()
    })
  })

  it('does not throw when __FLOWMAP_DESKTOP__ is set and enabled=false', () => {
    withDesktopShell(() => {
      expect(() => renderHook(() => useWakeWord({ enabled: false }))).not.toThrow()
    })
  })
})
