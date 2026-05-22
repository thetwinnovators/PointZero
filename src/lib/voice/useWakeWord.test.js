import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import useWakeWord from './useWakeWord.js'

// Build a fresh mock recognition object for each test.
// MockSpeechRecognition is defined once outside so it can be spied on.
let mockRecognition
const MockSpeechRecognition = vi.fn(function () {
  return mockRecognition
})

beforeEach(() => {
  mockRecognition = {
    continuous: false,
    interimResults: false,
    lang: '',
    start: vi.fn(),
    stop: vi.fn(),
    onresult: null,
    onerror: null,
    onend: null,
  }
  MockSpeechRecognition.mockClear()
  // Inject mock into jsdom global so the hook can read it inside useEffect
  window.SpeechRecognition = MockSpeechRecognition
})

afterEach(() => {
  delete window.SpeechRecognition
})

// Helper — builds the minimal event shape that onresult expects
function fakeResultEvent(transcript) {
  return { resultIndex: 0, results: [[{ transcript }]] }
}

describe('useWakeWord', () => {
  it('does not start recognition when enabled is false', () => {
    renderHook(() => useWakeWord({ enabled: false }))
    expect(mockRecognition.start).not.toHaveBeenCalled()
  })

  it('starts recognition with correct settings when enabled', () => {
    renderHook(() => useWakeWord({ enabled: true }))
    expect(mockRecognition.start).toHaveBeenCalledTimes(1)
    expect(mockRecognition.continuous).toBe(true)
    expect(mockRecognition.interimResults).toBe(true)
    expect(mockRecognition.lang).toBe('en-US')
  })

  it('dispatches fm-wake-word when transcript contains "flowagent"', () => {
    renderHook(() => useWakeWord({ enabled: true }))
    const handler = vi.fn()
    window.addEventListener('fm-wake-word', handler)
    act(() => { mockRecognition.onresult(fakeResultEvent('hey FlowAgent open up')) })
    expect(handler).toHaveBeenCalledTimes(1)
    window.removeEventListener('fm-wake-word', handler)
  })

  it('does NOT dispatch fm-wake-word for unrelated speech', () => {
    renderHook(() => useWakeWord({ enabled: true }))
    const handler = vi.fn()
    window.addEventListener('fm-wake-word', handler)
    act(() => { mockRecognition.onresult(fakeResultEvent('hello world')) })
    expect(handler).not.toHaveBeenCalled()
    window.removeEventListener('fm-wake-word', handler)
  })

  it('does NOT fire a second event within the 3s cooldown window', () => {
    vi.useFakeTimers()
    renderHook(() => useWakeWord({ enabled: true }))
    const handler = vi.fn()
    window.addEventListener('fm-wake-word', handler)
    act(() => { mockRecognition.onresult(fakeResultEvent('FlowAgent')) })
    act(() => { mockRecognition.onresult(fakeResultEvent('FlowAgent')) })
    expect(handler).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
    window.removeEventListener('fm-wake-word', handler)
  })

  it('nulls onend and stops recognition on unmount', () => {
    const { unmount } = renderHook(() => useWakeWord({ enabled: true }))
    unmount()
    expect(mockRecognition.stop).toHaveBeenCalledTimes(1)
    expect(mockRecognition.onend).toBeNull()     // prevents restart loop after unmount
    expect(mockRecognition.start).toHaveBeenCalledTimes(1)  // only the initial start
  })

  it('auto-restarts when recognition ends without error', () => {
    renderHook(() => useWakeWord({ enabled: true }))
    act(() => { mockRecognition.onend() })
    // initial start + restart from onend
    expect(mockRecognition.start).toHaveBeenCalledTimes(2)
  })

  it('does NOT restart after not-allowed permission error', () => {
    renderHook(() => useWakeWord({ enabled: true }))
    act(() => { mockRecognition.onerror({ error: 'not-allowed' }) })
    act(() => { mockRecognition.onend() })
    // only the initial start — onend did not restart because errorRef is set
    expect(mockRecognition.start).toHaveBeenCalledTimes(1)
  })

  it('does nothing when SpeechRecognition is unavailable (e.g. Firefox)', () => {
    delete window.SpeechRecognition
    expect(() => renderHook(() => useWakeWord({ enabled: true }))).not.toThrow()
    expect(MockSpeechRecognition).not.toHaveBeenCalled()
  })
})
