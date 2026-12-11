// The Decision page for leadership (user, 2026-12-09: "build the new decision
// page"): what the project has compiled and the honest read, by code. Fake data.
import { describe, it, expect } from 'vitest'
import { compiled, honestRead } from '../decisionSummary.js'

const NOW = new Date('2026-12-09T10:00:00Z')
const pillars = (scores) => Object.fromEntries(Object.entries(scores).map(([name, score]) => [name, { score, evidence: [] }]))
const base = {
  id: 'ds1', problemStatement: 'Riders wait days for a call back.',
  stage5: { pillars: pillars({ Desirability: 8, Feasibility: 5, Viability: 7, Defensibility: 6, Responsibility: 7 }) },
  hypotheses: [
    { id: 'h1', statement: 'Riders would book online.', status: 'assumed', risk: 'high', createdAt: '2026-12-01' },
    { id: 'h2', statement: 'The shop misses calls at lunch.', status: 'client-reported', risk: 'medium', createdAt: '2026-12-01' },
  ],
}
const row = (rows, key) => rows.find((r) => r.key === key)

describe('what the project has compiled', () => {
  it('says what is backed, what is the model\'s and what is missing, row by row', () => {
    const rows = compiled(base, { files: 2, now: NOW })
    expect(rows.map((r) => r.key)).toEqual(['brief', 'interviews', 'people', 'hypotheses', 'evidence', 'score'])
    expect(row(rows, 'brief')).toMatchObject({ detail: 'The problem in your words, 2 files read by .0', tag: { tone: 'ok' } })
    expect(row(rows, 'interviews').tag).toEqual({ tone: 'none', text: 'None yet' })
    expect(row(rows, 'hypotheses')).toMatchObject({ detail: '2 in all: 1 checked, 1 still assumed (1 high priority)', tag: { tone: 'ok', text: '1 of 2 checked' } })
    expect(row(rows, 'evidence').detail).toBe('No confirmed sources.')
    expect(row(rows, 'score')).toMatchObject({ detail: 'All 5 pillars are the model\'s estimates; none is backed', tag: { tone: 'ai', text: 'Estimated' } })
  })

  it('an empty project reads as None yet, never as something it is not', () => {
    const rows = compiled({ id: 'ds2' }, { now: NOW })
    expect(rows.every((r) => r.tag.tone === 'none')).toBe(true)
  })
})

describe('the honest read', () => {
  it('names the strongest and weakest pillar, what is not known, and what would change the decision', () => {
    const r = honestRead(base, { now: NOW })
    expect(r.strongest).toEqual({ name: 'Desirability', score: 8, backed: false })
    expect(r.weakest).toEqual({ name: 'Feasibility', score: 5, backed: false })
    expect(r.unknown).toEqual(['Riders would book online.'])
    expect(r.change[0]).toMatch(/Build needs a score of 70 or more/)
  })

  it('with no scores there is no strongest or weakest to name', () => {
    const r = honestRead({ id: 'ds3' }, { now: NOW })
    expect(r.strongest).toBeNull()
    expect(r.weakest).toBeNull()
    expect(r.change).toEqual([])
  })
})
