import { describe, it, expect } from 'vitest'
import { executiveSummary, splitStep } from '../executiveSummary.js'

const item = {
  shortSummary: 'Tracks decisions from meetings.',
  stage1: { what: 'Decisions get lost.', who: { primary: 'Team leads' }, whyHow: { rootCause: 'No shared record.' } },
  stage2: [
    { title: 'Minor gripe', severity: 'minor' },
    { title: 'Lost actions', severity: 'critical', description: 'Nobody follows up.' },
    { title: 'Rework', severity: 'significant' },
    { title: 'Noise', severity: 'moderate' },
  ],
  stage3: [{ title: 'DecisionLog', pitch: 'One log.', v1Scope: ['Capture', 'Remind'], successSignal: '10% more on time' }, { title: 'Other' }],
  stage4: [
    { name: 'Ease of build', modelScore: 8, rationale: 'Simple stack.' },
    { name: 'Integration complexity', modelScore: 3, userScore: 4, rationale: 'Many tools.' },
  ],
  stage5: { pillars: { Desirability: { score: 8 }, Feasibility: { score: 6 }, Viability: { score: 4 } } },
  stage6: { conceptTitle: 'DecisionLogPro', next30Days: ['Validate X by Y — success = Z', 'Build the thing'], assumptions: ['A holds'] },
}

describe('executiveSummary', () => {
  it('pulls the story together from the stages', () => {
    const x = executiveSummary(item)
    expect(x.title).toBe('DecisionLogPro')
    expect(x.problem).toEqual({ what: 'Decisions get lost.', who: 'Team leads', rootCause: 'No shared record.' })
    expect(x.pains.map((p) => p.title)).toEqual(['Lost actions', 'Rework', 'Noise'])
    expect(x.solution).toMatchObject({ title: 'DecisionLog', scope: ['Capture', 'Remind'], others: 1 })
    expect(x.feasibility.best.name).toBe('Ease of build')
    expect(x.feasibility.worst).toMatchObject({ name: 'Integration complexity', score: 4 })
    expect(x.verdict.strongest.name).toBe('Desirability')
    expect(x.verdict.weakest.name).toBe('Viability')
    expect(x.next).toEqual([{ action: 'Validate X by Y', success: 'Z' }, { action: 'Build the thing', success: '' }])
    expect(x.assumptions).toEqual(['A holds'])
  })

  it('leads with a recommendation and the decision needed (user, 2026-12-05)', () => {
    const x = executiveSummary(item)
    expect(x.recommendation.headline).toBeTruthy()
    expect(x.recommendation.ask).toMatch(/\.$/)
    expect(x.recommendation.why).toMatch(/Viability/i)
    const own = executiveSummary({ ...item, stage6: { ...item.stage6, recommendation: 'Validate first.', decisionNeeded: 'Approve two weeks.', executiveSummary: 'For leaders.', keyRisks: ['Low uptake'] } })
    expect(own.recommendation).toMatchObject({ why: 'Validate first.', ask: 'Approve two weeks.' })
    expect(own.summary).toBe('For leaders.')
    expect(own.risks).toEqual(['Low uptake'])
  })

  it('copes with an empty project', () => {
    const x = executiveSummary({})
    expect(x.verdict).toBeNull()
    expect(x.pains).toEqual([])
    expect(x.solution).toBeNull()
    expect(x.feasibility).toBeNull()
  })

  it('splits a step on its success clause', () => {
    expect(splitStep('Measure it via a pilot - success: 10% up')).toEqual({ action: 'Measure it via a pilot', success: '10% up' })
  })
})
