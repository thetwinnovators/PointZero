import { describe, it, expect } from 'vitest'
import { canonicalPillar, mapPillars, normalisePillarNames, nameKey } from '../pillars.js'
import { pillarCoverage } from '../coverage.js'
import { extractStage5 } from '../stages/stage5Scorecard.js'

describe('pillar names (FR-11)', () => {
  it('maps spelling variants and qualified names; refuses other concepts', () => {
    expect(nameKey('WillingnessToPay')).toBe('willingness to pay')
    for (const [n, p] of [['desirability', 'Desirability'], ['FEASIBILITY', 'Feasibility'], ['Technical-Feasibility', 'Feasibility'], ['commercial viability', 'Viability'], ['Competitive Defensibility', 'Defensibility'], ['Social_Responsibility', 'Responsibility']]) {
      expect(canonicalPillar(n), n).toBe(p)
    }
    for (const n of ['WillingnessToPay', 'CompetitivePressure', 'ProblemSeverity', 'Impact', 'Moat', 'Feasible', '']) expect(canonicalPillar(n), n).toBeNull()
  })

  it('reports unknown and duplicate names; renames the rest', () => {
    const pillars = { 'Customer Desirability': { score: 4 }, Desirability: { score: 8 }, Impact: { score: 6 }, 'technical feasibility': { score: 7 } }
    expect(mapPillars(pillars).unmapped).toEqual([{ name: 'Customer Desirability', reason: 'duplicate' }, { name: 'Impact', reason: 'unknown' }])
    expect(Object.keys(normalisePillarNames(pillars))).toEqual(['Desirability', 'Feasibility', 'Customer Desirability', 'Impact'])
    expect(pillarCoverage(pillars)).toEqual({ scored: 2, total: 5, unmapped: ['Customer Desirability', 'Impact'] })
  })

  it('a parsed scorecard stores canonical names, lists the unmapped, and scores the five only', () => {
    const raw = JSON.stringify({ compositeScore: 99, pillars: {
      desirability: { score: 8 }, Feasibility: { score: 8 }, 'Business Viability': { score: 8 }, Defensibility: { score: 8 }, Responsibility: { score: 8 }, Impact: { score: 1 },
    } })
    const { data } = extractStage5(raw)
    expect(Object.keys(data.pillars)).toEqual(['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility', 'Impact'])
    expect(data.unmappedPillars).toEqual([{ name: 'Impact', reason: 'unknown' }])
    expect(data.compositeScore).toBe(80)
  })
})
