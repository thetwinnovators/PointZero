// src/store/persistFailure.test.js
// Item 9 of the SQLite migration Phase 1: a failed localStorage persist must
// never be swallowed silently — it console.errors with the byte size and
// dispatches fm-persist-error so App.jsx can surface a visible toast.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

// Daemon/network calls are irrelevant here — everything degrades quietly.
vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))))

import { useStore } from './useStore.js'

describe('persist failure visibility (fm-persist-error)', () => {
  let events
  let onEvent

  beforeEach(() => {
    localStorage.clear()
    events = []
    onEvent = (e) => events.push(e.detail)
    window.addEventListener('fm-persist-error', onEvent)
    vi.useFakeTimers()
  })

  afterEach(() => {
    window.removeEventListener('fm-persist-error', onEvent)
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('quota-failed localStorage write logs the byte size and dispatches fm-persist-error', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { result } = renderHook(() => useStore())

    // Make every blob write fail like a full localStorage.
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError')
    })

    act(() => { result.current.addDocument({ title: 'Doc', plainText: 'some body text' }) })
    act(() => { vi.advanceTimersByTime(400) })  // flush the 300 ms debounced persist

    expect(events.length).toBe(1)
    expect(events[0].kind).toBe('localStorage')
    expect(events[0].bytes).toBeGreaterThan(0)
    expect(events[0].error).toBeInstanceOf(DOMException)
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringMatching(/localStorage persist failed \(\d+ bytes\)/),
      expect.anything(),
    )
    setItemSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('successful persists dispatch nothing', () => {
    const { result } = renderHook(() => useStore())
    act(() => { result.current.addDocument({ title: 'Fine', plainText: 'saves normally' }) })
    act(() => { vi.advanceTimersByTime(400) })
    expect(events.length).toBe(0)
  })
})
