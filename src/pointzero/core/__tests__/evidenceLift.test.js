import { describe, it, expect } from 'vitest'
import { pillarLift, liftsScore, EVIDENCE_KINDS } from '../evidenceLift.js'
import { computeCompositeScore, computeVerdict } from '../shared.js'
import { pillarRows } from '../decision.js'
import { addDiscoveryEvidence, checkEvidence, uncheckEvidence, recompute } from '../evidenceOps.js'

// Made-up data only.
const NOW = new Date('2026-12-10T12:00:00Z')
const BY = { id: 'owner', name: 'Test Person', role: 'owner' }
const checked = (o) => ({
  id: o.id ?? `e_${Math.random().toString(36).slice(2, 7)}`, source: 'user_discovery', claim: 'A figure', date: '2026-10-24',
  sourceFile: 'trial.docx', checkedBy: { ...BY, at: '2026-12-01T00:00:00Z' }, ...o,
})
const item = (scores, evidence = {}) => ({
  id: 'p1',
  stage5: { pillars: Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, { score: v, evidence: evidence[k] ?? [] }])) },
})
const FIVE = { Desirability: 8, Feasibility: 6, Viability: 7, Defensibility: 6, Responsibility: 7 }

describe('pillarLift', () => {
  it('keeps the model score when nothing is checked', () => {
    expect(pillarLift({ score: 6, evidence: [] }, NOW)).toMatchObject({ model: 6, score: 6, floor: null, ceiling: null, mixed: false })
  })

  it('an interview, survey or waitlist sets a floor of 7', () => {
    for (const kind of ['interview', 'survey', 'waitlist']) {
      expect(pillarLift({ score: 5, evidence: [checked({ kind })] }, NOW)).toMatchObject({ model: 5, score: 7, floor: 7 })
    }
  })

  it('a trial, commitment, budget or pre-sale sets a floor of 8', () => {
    for (const kind of ['trial', 'commitment', 'budget', 'pre-sale']) {
      expect(pillarLift({ score: 6, evidence: [checked({ kind })] }, NOW).score).toBe(8)
    }
  })

  it('two direct items from different sources set a floor of 9; the same source twice does not', () => {
    const two = [checked({ kind: 'trial' }), checked({ kind: 'budget', sourceFile: 'budget.xlsx' })]
    expect(pillarLift({ score: 6, evidence: two }, NOW).score).toBe(9)
    const same = [checked({ kind: 'trial' }), checked({ kind: 'budget' })]
    expect(pillarLift({ score: 6, evidence: same }, NOW).score).toBe(8)
  })

  it('never adds on top: a pillar above its floor stays where it is', () => {
    expect(pillarLift({ score: 8, evidence: [checked({ kind: 'interview' })] }, NOW)).toMatchObject({ score: 8, floor: 7 })
  })

  it('a note changes nothing', () => {
    expect(pillarLift({ score: 5, evidence: [checked({ kind: 'note' })] }, NOW).score).toBe(5)
  })

  it('weakening evidence sets a ceiling of 5, 4 or 3', () => {
    expect(pillarLift({ score: 8, evidence: [checked({ kind: 'interview', direction: 'weakens' })] }, NOW).score).toBe(5)
    expect(pillarLift({ score: 8, evidence: [checked({ kind: 'trial', direction: 'weakens' })] }, NOW).score).toBe(4)
    const two = [checked({ kind: 'trial', direction: 'weakens' }), checked({ kind: 'budget', direction: 'weakens', url: 'https://example.com/b', sourceFile: null })]
    expect(pillarLift({ score: 8, evidence: two }, NOW).score).toBe(3)
    expect(pillarLift({ score: 2, evidence: [checked({ kind: 'trial', direction: 'weakens' })] }, NOW).score).toBe(2)
  })

  it('evidence both ways keeps the model score and asks for review', () => {
    const both = [checked({ kind: 'trial' }), checked({ kind: 'interview', direction: 'weakens' })]
    expect(pillarLift({ score: 6, evidence: both }, NOW)).toMatchObject({ score: 6, mixed: true })
  })

  it('only checked, sourced, dated and fresh evidence moves a score', () => {
    const base = { kind: 'trial' }
    expect(liftsScore(checked({ ...base, checkedBy: null }), NOW)).toBe(false)
    expect(liftsScore(checked({ ...base, sourceFile: null }), NOW)).toBe(false)
    expect(liftsScore(checked({ ...base, sourceFile: null, url: 'https://example.com' }), NOW)).toBe(true)
    expect(liftsScore(checked({ ...base, date: null }), NOW)).toBe(false)
    expect(liftsScore(checked({ ...base, date: '2019-01-01' }), NOW)).toBe(false)
    expect(liftsScore(checked({ ...base, rejectedAt: '2026-12-01' }), NOW)).toBe(false)
    expect(liftsScore(checked({ ...base, excludedAt: { at: '2026-12-01' } }), NOW)).toBe(false)
    expect(liftsScore(checked({ ...base, source: 'llm' }), NOW)).toBe(false)
    expect(liftsScore(checked(base), NOW)).toBe(true)
  })

  it('lists the kinds the form offers', () => {
    expect(EVIDENCE_KINDS).toEqual(['note', 'interview', 'survey', 'waitlist', 'trial', 'commitment', 'budget', 'pre-sale'])
  })
})

describe('the score with checked evidence', () => {
  const ev = {
    Desirability: [checked({ kind: 'interview' })],
    Feasibility: [checked({ kind: 'trial' })],
    Viability: [checked({ kind: 'budget', sourceFile: 'budget.xlsx' })],
    Responsibility: [checked({ kind: 'commitment', sourceFile: 'agreement.pdf' })],
  }
  const it5 = item(FIVE, ev)

  it('the composite uses the lifted pillars; the model score stays available', () => {
    expect(computeCompositeScore(it5.stage5.pillars, { now: NOW })).toBe(77)
    expect(computeCompositeScore(it5.stage5.pillars, { evidence: false })).toBe(69)
  })

  it('the model scores are never changed', () => {
    expect(Object.values(it5.stage5.pillars).map((p) => p.score)).toEqual([8, 6, 7, 6, 7])
  })

  it('the verdict reads the lifted score and says what the model gave', () => {
    const v = computeVerdict(it5, { now: NOW })
    expect(v.verdict).toBe('BUILD')
    expect(v.rationale).toMatch(/77/)
    expect(v.rationale).toMatch(/69/)
  })

  it('pillar rows carry the model score, the score with evidence and why', () => {
    const rows = pillarRows(it5, NOW)
    const f = rows.find((r) => r.name === 'Feasibility')
    expect(f).toMatchObject({ modelScore: 6, score: 8, lift: { floor: 8, mixed: false } })
    expect(rows.find((r) => r.name === 'Defensibility')).toMatchObject({ modelScore: 6, score: 6 })
  })
})

describe('evidence actions', () => {
  it('adding evidence records who checked it, its source, date and direction', () => {
    const { item: next } = addDiscoveryEvidence(item(FIVE), 'Feasibility',
      { claim: 'On time rose from 80% to 87%', kind: 'trial', date: '2026-10-24', sourceFile: 'trial.docx', direction: 'supports' }, NOW, BY)
    const e = next.stage5.pillars.Feasibility.evidence[0]
    expect(e).toMatchObject({ kind: 'trial', sourceFile: 'trial.docx', direction: 'supports', checkedBy: { name: 'Test Person' } })
    expect(next.stage5.pillars.Feasibility.score).toBe(6)
    expect(next.compositeScore).toBe(74)
  })

  it('only accepts web links as a source', () => {
    const add = (url) => addDiscoveryEvidence(item(FIVE), 'Feasibility', { claim: 'x', kind: 'trial', url }, NOW, BY)
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'not a link']) expect(() => add(bad)).toThrow(/http/)
    expect(add('https://example.com/report').item.stage5.pillars.Feasibility.evidence[0].url).toBe('https://example.com/report')
  })

  it('unticking keeps the item and takes it out of the score; ticking puts it back', () => {
    const start = item(FIVE, { Feasibility: [checked({ id: 'f1', kind: 'trial' })] })
    const off = uncheckEvidence(start, 'Feasibility', 'f1', NOW, BY).item
    expect(off.stage5.pillars.Feasibility.evidence).toHaveLength(1)
    expect(off.stage5.pillars.Feasibility.evidence[0].excludedAt).toMatchObject({ by: { name: 'Test Person' } })
    expect(computeCompositeScore(off.stage5.pillars, { now: NOW })).toBe(69)
    const on = checkEvidence(off, 'Feasibility', 'f1', NOW, BY).item
    expect(on.stage5.pillars.Feasibility.evidence[0].excludedAt).toBeNull()
    expect(computeCompositeScore(on.stage5.pillars, { now: NOW })).toBe(74)
  })

  it('ticking an older item without a checker records who checked it', () => {
    const start = item(FIVE, { Feasibility: [checked({ id: 'f1', kind: 'trial', checkedBy: null })] })
    const on = checkEvidence(start, 'Feasibility', 'f1', NOW, BY).item
    expect(on.stage5.pillars.Feasibility.evidence[0].checkedBy).toMatchObject({ name: 'Test Person' })
  })

  it('the verdict history says when evidence moved the score', () => {
    const before = recompute(item(FIVE, { Desirability: [checked({ kind: 'interview' })], Viability: [checked({ kind: 'budget' })] }), item(FIVE, { Desirability: [checked({ kind: 'interview' })], Viability: [checked({ kind: 'budget' })] }), NOW).item
    const { change } = addDiscoveryEvidence(before, 'Feasibility',
      { claim: 'Trial result', kind: 'trial', date: '2026-10-24', sourceFile: 'trial.docx' }, NOW, BY)
    expect(change?.to).toBe('BUILD')
    expect(change.note).toMatch(/score/)
  })
})
