/**
 * The two decisions Build makes in code rather than in a prompt.
 *
 * Gate 0's arithmetic and the Architecture exit criterion are both places where
 * a model supplies the evidence and this code supplies the judgement. Leaving
 * either to the model would mean asking the thing being judged whether it
 * passed.
 */
import { describe, it, expect } from 'vitest'
import { Gate0Verdict, scoreGate0, unmappedFlows, Blueprint } from '../contracts.js'

const verdict = (scores: Record<string, number>, over: Record<string, unknown> = {}) => Gate0Verdict.parse({
  scores: { distinctiveness: 1, interaction: 1, states: 1, system: 1, architecture: 1, ...scores },
  critique: ['something specific'],
  ...over,
})

describe('the Gate 0 decision', () => {
  it('passes a total of 7 or more with no zero', () => {
    const r = scoreGate0(verdict({ distinctiveness: 2, interaction: 2, states: 1, system: 1, architecture: 1 }))
    expect(r).toMatchObject({ total: 7, passed: true })
  })

  it('fails below the pass mark, and says the number', () => {
    const r = scoreGate0(verdict({ distinctiveness: 1, interaction: 1, states: 1, system: 1, architecture: 1 }))
    expect(r.passed).toBe(false)
    expect(r.reason).toMatch(/total 5\/10 is below the pass mark of 7/)
  })

  it('fails on any zero even when the total would pass', () => {
    const r = scoreGate0(verdict({ distinctiveness: 0, interaction: 2, states: 2, system: 2, architecture: 2 }))
    expect(r.total).toBe(8)
    expect(r.passed).toBe(false)
    expect(r.reason).toMatch(/distinctiveness scored 0/)
  })

  it('names every dimension that scored zero', () => {
    const r = scoreGate0(verdict({ distinctiveness: 0, interaction: 0 }))
    expect(r.reason).toMatch(/distinctiveness, interaction/)
  })

  it('lets a deliberately tiny scope through — small is not generic', () => {
    const r = scoreGate0(verdict({ distinctiveness: 1, interaction: 0, states: 0, system: 1, architecture: 0 }, { scopeMinimal: true }))
    expect(r.passed).toBe(true)
    expect(r.reason).toMatch(/scope: minimal/)
  })

  it('refuses a score outside the 0-2 scale rather than trusting it', () => {
    expect(Gate0Verdict.safeParse({
      scores: { distinctiveness: 9, interaction: 1, states: 1, system: 1, architecture: 1 },
      critique: ['x'],
    }).success).toBe(false)
  })

  it('refuses a verdict with no critique at all', () => {
    expect(Gate0Verdict.safeParse({
      scores: { distinctiveness: 1, interaction: 1, states: 1, system: 1, architecture: 1 },
      critique: [],
    }).success).toBe(false)
  })
})

describe('the Architecture exit criterion', () => {
  const blueprint = (flowMapping: unknown[]) => Blueprint.parse({
    stack: { name: 'vite-react', rationale: 'because' },
    components: {},
    flowMapping,
  })

  it('passes when every flow is carried by something named', () => {
    const bp = blueprint([
      { flow: 'Book a session', features: ['BookingForm'], components: ['Calendar'], contracts: ['Booking'] },
    ])
    expect(unmappedFlows(['Book a session'], bp)).toEqual([])
  })

  it('catches a flow the blueprint forgot', () => {
    const bp = blueprint([{ flow: 'Book a session', features: ['BookingForm'] }])
    expect(unmappedFlows(['Book a session', 'Cancel a session'], bp)).toEqual(['Cancel a session'])
  })

  it('counts a named-but-empty row as unmapped — it says the flow has nowhere to live', () => {
    const bp = blueprint([{ flow: 'Book a session', features: [], components: [], contracts: ['Booking'] }])
    expect(unmappedFlows(['Book a session'], bp)).toEqual(['Book a session'])
  })

  it('matches flows across punctuation and case, not byte for byte', () => {
    const bp = blueprint([{ flow: 'book a session!', features: ['X'] }])
    expect(unmappedFlows(['Book a  session'], bp)).toEqual([])
  })

  it('reports everything unmapped when the model omitted the mapping entirely', () => {
    const bp = blueprint([])
    expect(unmappedFlows(['A', 'B'], bp)).toEqual(['A', 'B'])
  })
})
