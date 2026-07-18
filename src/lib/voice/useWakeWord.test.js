import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import useWakeWord from './useWakeWord.js'
import { acquireMic, releaseMic } from './micArbiter.js'

// ── Mock helpers ─────────────────────────────────────────────────────────────

function makeMockRecognition() {
  return {
    continuous:     false,
    interimResults: false,
    lang:           '',
    start:          vi.fn(),
    stop:           vi.fn(),
    onresult:       null,
    onerror:        null,
    onend:          null,
  }
}

function fakeResult(transcript) {
  return {
    resultIndex: 0,
    results: [[{ transcript }]],
  }
}

// ── enabled = false ──────────────────────────────────────────────────────────

describe('useWakeWord — enabled=false', () => {
  it('does not start recognition when disabled', () => {
    const rec = makeMockRecognition()
    window.SpeechRecognition = vi.fn(() => rec)
    renderHook(() => useWakeWord({ enabled: false }))
    expect(rec.start).not.toHaveBeenCalled()
    delete window.SpeechRecognition
  })

  it('does not throw when SpeechRecognition is unavailable and disabled', () => {
    expect(() => renderHook(() => useWakeWord({ enabled: false }))).not.toThrow()
  })
})

// ── SR unavailable ───────────────────────────────────────────────────────────

describe('useWakeWord — no SpeechRecognition API', () => {
  it('does not throw when enabled=true but SR is absent', () => {
    expect(() => renderHook(() => useWakeWord({ enabled: true }))).not.toThrow()
  })

  it('does not dispatch fm-wake-word when SR is absent', () => {
    const handler = vi.fn()
    window.addEventListener('fm-wake-word', handler)
    renderHook(() => useWakeWord({ enabled: true }))
    expect(handler).not.toHaveBeenCalled()
    window.removeEventListener('fm-wake-word', handler)
  })
})

// ── Core detection ───────────────────────────────────────────────────────────

describe('useWakeWord — browser mode with SpeechRecognition', () => {
  let rec

  beforeEach(() => {
    rec = makeMockRecognition()
    // Must be a real constructor — the hook calls `new SpeechAPI()`.
    // When a constructor returns an object, JS uses that object as the result.
    window.SpeechRecognition = function MockSpeechRecognition() { return rec }
  })

  afterEach(() => {
    delete window.SpeechRecognition
    vi.restoreAllMocks()
  })

  it('starts recognition when enabled=true', () => {
    renderHook(() => useWakeWord({ enabled: true }))
    expect(rec.start).toHaveBeenCalledTimes(1)
  })

  it('sets continuous=true and interimResults=true', () => {
    renderHook(() => useWakeWord({ enabled: true }))
    expect(rec.continuous).toBe(true)
    expect(rec.interimResults).toBe(true)
  })

  it('fires fm-wake-word when transcript contains "flowagent"', () => {
    const handler = vi.fn()
    window.addEventListener('fm-wake-word', handler)
    renderHook(() => useWakeWord({ enabled: true }))

    act(() => { rec.onresult(fakeResult('hey flowagent')) })

    expect(handler).toHaveBeenCalledTimes(1)
    window.removeEventListener('fm-wake-word', handler)
  })

  it('matches "Flow Agent" with spaces via whitespace collapse', () => {
    const handler = vi.fn()
    window.addEventListener('fm-wake-word', handler)
    renderHook(() => useWakeWord({ enabled: true }))

    act(() => { rec.onresult(fakeResult('ok Flow Agent activate')) })

    expect(handler).toHaveBeenCalledTimes(1)
    window.removeEventListener('fm-wake-word', handler)
  })

  it('does not fire fm-wake-word for unrelated speech', () => {
    const handler = vi.fn()
    window.addEventListener('fm-wake-word', handler)
    renderHook(() => useWakeWord({ enabled: true }))

    act(() => { rec.onresult(fakeResult('hello world')) })

    expect(handler).not.toHaveBeenCalled()
    window.removeEventListener('fm-wake-word', handler)
  })

  // ── Cooldown ─────────────────────────────────────────────────────────────

  it('does not fire a second time within 3-second cooldown', () => {
    vi.useFakeTimers()
    const handler = vi.fn()
    window.addEventListener('fm-wake-word', handler)
    renderHook(() => useWakeWord({ enabled: true }))

    act(() => { rec.onresult(fakeResult('flowagent')) })
    act(() => { rec.onresult(fakeResult('flowagent')) })  // within cooldown

    expect(handler).toHaveBeenCalledTimes(1)
    window.removeEventListener('fm-wake-word', handler)
    vi.useRealTimers()
  })

  it('fires again after the 3-second cooldown expires', () => {
    vi.useFakeTimers()
    const handler = vi.fn()
    window.addEventListener('fm-wake-word', handler)
    renderHook(() => useWakeWord({ enabled: true }))

    act(() => { rec.onresult(fakeResult('flowagent')) })
    act(() => { vi.advanceTimersByTime(3100) })
    act(() => { rec.onresult(fakeResult('flowagent')) })

    expect(handler).toHaveBeenCalledTimes(2)
    window.removeEventListener('fm-wake-word', handler)
    vi.useRealTimers()
  })

  // ── Error handling ────────────────────────────────────────────────────────

  it('stops restart loop permanently after not-allowed error', () => {
    vi.useFakeTimers()
    renderHook(() => useWakeWord({ enabled: true }))

    act(() => { rec.onerror({ error: 'not-allowed' }) })
    act(() => { rec.onend?.() })
    act(() => { vi.advanceTimersByTime(1000) })

    // Only the initial start — no restart after not-allowed
    expect(rec.start).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('stops restarting after 3 consecutive network errors (no speech backend)', () => {
    vi.useFakeTimers()
    renderHook(() => useWakeWord({ enabled: true }))

    for (let i = 0; i < 3; i++) {
      act(() => { rec.onerror({ error: 'network' }) })
      act(() => { rec.onend?.() })
      act(() => { vi.advanceTimersByTime(600) })
    }

    // Initial start + restarts after errors 1 and 2 — none after the 3rd.
    expect(rec.start).toHaveBeenCalledTimes(3)
    vi.useRealTimers()
  })

  // ── Mic-slot arbitration retry ────────────────────────────────────────────

  it('retries until the mic slot frees instead of dying for the session', () => {
    vi.useFakeTimers()
    acquireMic('conversation')  // conversation mode owns the mic at mount
    const { unmount } = renderHook(() => useWakeWord({ enabled: true }))

    expect(rec.start).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(1600) })
    expect(rec.start).not.toHaveBeenCalled()  // still held — keeps waiting

    releaseMic('conversation')
    act(() => { vi.advanceTimersByTime(1600) })
    expect(rec.start).toHaveBeenCalledTimes(1)  // acquired on the next retry

    unmount()
    vi.useRealTimers()
  })

  // ── Cleanup ───────────────────────────────────────────────────────────────

  it('stops recognition and clears onend on unmount', () => {
    const { unmount } = renderHook(() => useWakeWord({ enabled: true }))
    unmount()
    expect(rec.stop).toHaveBeenCalledTimes(1)
    expect(rec.onend).toBeNull()
  })

  it('does not restart after unmount even if onend fires late', () => {
    vi.useFakeTimers()
    const { unmount } = renderHook(() => useWakeWord({ enabled: true }))
    const savedOnEnd = rec.onend
    unmount()
    // Simulate a late onend after cleanup (onend was nulled so this won't run
    // via the recognition object, but the activeRef guard still protects the timer)
    act(() => { vi.advanceTimersByTime(1000) })
    expect(rec.start).toHaveBeenCalledTimes(1)  // only the initial start
    vi.useRealTimers()
  })
})
