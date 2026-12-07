import { describe, it, expect } from 'vitest'
import { flagUnsourced, UNSOURCED_NOTE } from '../engine.js'

describe('sources before validating', () => {
  it('flags a validation claim with no source', () => {
    expect(flagUnsourced('Slow installs are confirmed as the main cause.')).toContain(UNSOURCED_NOTE)
  })
  it('leaves a claim with a file citation or a link alone', () => {
    expect(flagUnsourced('Confirmed by the churn survey [F1].', 1)).not.toContain(UNSOURCED_NOTE)
    expect(flagUnsourced('Validated: https://example.org/report (Ofcom, 2025).')).not.toContain(UNSOURCED_NOTE)
  })
  it('leaves "not yet validated" alone', () => {
    expect(flagUnsourced('This is not yet validated; check it with the client.')).not.toContain(UNSOURCED_NOTE)
  })
})
