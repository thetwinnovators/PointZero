import { describe, it, expect } from 'vitest'
import { pillarBenchmark, BUILD_LINE } from '../decision.js'

const scored = (id, s) => ({ id, stage5: { pillars: { Desirability: { score: s[0] }, Feasibility: { score: s[1] }, Viability: { score: s[2] }, Defensibility: { score: s[3] }, Responsibility: { score: s[4] } } } })

describe('pillarBenchmark', () => {
  it('the Build line is 7 on every pillar and a score of exactly 70', () => {
    const b = pillarBenchmark('build')
    expect(Object.values(b.scores)).toEqual([BUILD_LINE, BUILD_LINE, BUILD_LINE, BUILD_LINE, BUILD_LINE])
    expect(b.score).toBe(70)
  })

  it('averages the other fully scored projects, leaving out this one and partial ones', () => {
    const items = [
      scored('a', [6, 8, 6, 4, 7]), scored('b', [8, 6, 7, 6, 8]), scored('me', [1, 1, 1, 1, 1]),
      { id: 'c', stage5: { pillars: { Desirability: { score: 9 } } } }, { id: 'd' },
    ]
    const b = pillarBenchmark('average', { items, excludeId: 'me' })
    expect(b.count).toBe(2)
    expect(b.scores).toEqual({ Desirability: 7, Feasibility: 7, Viability: 6.5, Defensibility: 5, Responsibility: 7.5 })
  })

  it('gives nothing to compare with under two other projects', () => {
    expect(pillarBenchmark('average', { items: [scored('a', [6, 6, 6, 6, 6])] })).toBeNull()
    expect(pillarBenchmark('average')).toBeNull()
  })
})
