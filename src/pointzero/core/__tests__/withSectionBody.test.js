import { describe, it, expect } from 'vitest'
import { withSectionBody, discoverySections } from '../intentDiscovery.js'

const DOC = '# Discovery\n\n## Request as Stated\n\nOld request.\n\n## 1. Intent Ladder\n\nLadder text.\n\n## 2. Anti-Goals and Guardrails\n\nOld pairs.\n\n## Discovery Verdict\n\nVerdict text.'

describe('withSectionBody', () => {
  it('replaces only the named section', () => {
    const out = withSectionBody(DOC, '2. Anti-Goals and Guardrails', 'New pairs.')
    expect(out).toContain('## 2. Anti-Goals and Guardrails\n\nNew pairs.')
    expect(out).not.toContain('Old pairs.')
    expect(out).toContain('Ladder text.')
    expect(out).toContain('Verdict text.')
    expect(out.startsWith('# Discovery')).toBe(true)
  })

  it('matches the heading without regard to case', () => {
    expect(withSectionBody(DOC, 'request as stated', 'New request.')).toContain('## Request as Stated\n\nNew request.')
  })

  it('adds a missing section at the end', () => {
    expect(withSectionBody(DOC, 'Assumptions', 'An assumption.').endsWith('## Assumptions\n\nAn assumption.')).toBe(true)
  })

  it('round-trips through the tab sections', () => {
    const out = withSectionBody(DOC, '1. Intent Ladder', 'Edited ladder.')
    expect(discoverySections(out).find((s) => s.id === 'ladder').body).toBe('Edited ladder.')
  })
})
