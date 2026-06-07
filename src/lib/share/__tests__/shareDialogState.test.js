import { describe, it, expect, vi } from 'vitest'
import { openShareDialog, SHARE_OPEN_EVENT } from '../shareDialogState.js'

describe('openShareDialog', () => {
  it('dispatches a window event carrying item + slice', () => {
    const spy = vi.fn()
    window.addEventListener(SHARE_OPEN_EVENT, spy)
    openShareDialog({ item: { id: 'doc_1' }, slice: 'documents' })
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy.mock.calls[0][0].detail).toEqual({ item: { id: 'doc_1' }, slice: 'documents' })
    window.removeEventListener(SHARE_OPEN_EVENT, spy)
  })
})
