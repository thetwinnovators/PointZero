import { describe, it, expect } from 'vitest'
import { claimOf, researchPrompt } from '../researchPrompt.js'

const item = { clientProfile: { clientName: 'Acme Fibre', industry: 'Telecoms' }, problemStatement: 'Customers leave in the first 90 days.' }

describe('researchPrompt', () => {
  it('strips the hypothesis wording down to the claim', () => {
    expect(claimOf('We believe that installs run late, because crews are short.')).toBe('installs run late')
  })

  it('lists every item and asks for sources', () => {
    const p = researchPrompt(item, { title: 'Register', items: [{ text: 'Installs run late', kind: 'Hypothesis' }, { text: 'Support is slow', kind: 'Pain points' }] })
    expect(p).toContain('1. [Hypothesis] Installs run late')
    expect(p).toContain('2. [Pain points] Support is slow')
    expect(p).toContain('Industry: Telecoms')
    expect(p).toMatch(/never invent a number or a citation/)
  })
})
