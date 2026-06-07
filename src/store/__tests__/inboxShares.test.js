import { describe, it, expect } from 'vitest'
import { pendingShareCount } from '../useStore.js'

describe('pendingShareCount', () => {
  it('counts only pending entries', () => {
    const inbox = {
      a: { status: 'pending' },
      b: { status: 'accepted' },
      c: { status: 'pending' },
      d: { status: 'dismissed' },
    }
    expect(pendingShareCount(inbox)).toBe(2)
  })
  it('handles an empty/undefined inbox', () => {
    expect(pendingShareCount()).toBe(0)
    expect(pendingShareCount({})).toBe(0)
  })
})
