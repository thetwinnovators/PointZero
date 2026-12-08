import { vi, describe, it, expect, beforeEach } from 'vitest'

let showToast, dismissToast, subscribeToasts, _reset

beforeEach(async () => {
  vi.resetModules()
  const mod = await import('../toastStore.js')
  showToast       = mod.showToast
  dismissToast    = mod.dismissToast
  subscribeToasts = mod.subscribeToasts
  _reset          = mod._reset
})

describe('toastStore', () => {
  it('calls subscriber immediately with empty array on subscribe', () => {
    const fn = vi.fn()
    const unsub = subscribeToasts(fn)
    expect(fn).toHaveBeenCalledWith([])
    unsub()
  })

  it('showToast notifies subscribers with the new toast', () => {
    const fn = vi.fn()
    const unsub = subscribeToasts(fn)
    fn.mockClear()
    showToast({ severity: 'info', title: 'Test' })
    const lastArg = fn.mock.calls[fn.mock.calls.length - 1][0]
    expect(lastArg).toHaveLength(1)
    expect(lastArg[0]).toMatchObject({ severity: 'info', title: 'Test' })
    unsub()
  })

  it('showToast returns an id string', () => {
    const id = showToast({ severity: 'success', title: 'Hi' })
    expect(typeof id).toBe('string')
    expect(id.length).toBeGreaterThan(0)
  })

  it('dismissToast removes the toast and notifies subscribers', () => {
    const fn = vi.fn()
    const unsub = subscribeToasts(fn)
    fn.mockClear()
    const id = showToast({ severity: 'warning', title: 'Remove me' })
    dismissToast(id)
    const lastArg = fn.mock.calls[fn.mock.calls.length - 1][0]
    expect(lastArg.find((t) => t.id === id)).toBeUndefined()
    unsub()
  })

  it('unsubscribe stops receiving updates', () => {
    const fn = vi.fn()
    const unsub = subscribeToasts(fn)
    fn.mockClear()
    unsub()
    showToast({ severity: 'info', title: 'After unsub' })
    expect(fn).not.toHaveBeenCalled()
  })

  it('keeps a toast with a button long enough to use it (no dead ends)', () => {
    vi.useFakeTimers()
    try {
      const plain = showToast({ severity: 'info', title: 'Plain' })
      const withAction = showToast({ severity: 'error', title: 'Failed', actions: [{ label: 'Try again', onClick: () => {} }] })
      let list = []
      const unsub = subscribeToasts((l) => { list = l })
      vi.advanceTimersByTime(6_000)
      expect(list.map((t) => t.id)).toEqual([withAction])
      expect(list.some((t) => t.id === plain)).toBe(false)
      vi.advanceTimersByTime(6_500)
      expect(list).toHaveLength(0)
      unsub()
    } finally { vi.useRealTimers() }
  })

  it('_reset clears all toasts', () => {
    showToast({ severity: 'info', title: 'A' })
    showToast({ severity: 'info', title: 'B' })
    const fn = vi.fn()
    const unsub = subscribeToasts(fn)
    fn.mockClear()
    _reset()
    const lastArg = fn.mock.calls[fn.mock.calls.length - 1][0]
    expect(lastArg).toHaveLength(0)
    unsub()
  })
})
