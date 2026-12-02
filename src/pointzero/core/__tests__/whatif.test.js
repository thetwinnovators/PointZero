// What-if verdicts (CP-10) and Compare from Copilot (CP-11).
import { describe, it, expect } from 'vitest'
import { simulate, describeWhatIf, pillarKey } from '../whatif.js'
import { itemVerdict } from '../sprintFlow.js'
import { respond } from '../copilot/engine.js'

const NAMES = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']
const sprint = (scores = [8, 8, 4, 7, 7]) => ({ id: 's1', title: 'T', stage5: { pillars: Object.fromEntries(NAMES.map((n, i) => [n, { score: scores[i] }])) } })
const noChat = async function* () { yield ''; throw new Error('no model for code answers') }

describe('what if (CP-10)', () => {
  it('runs the real calculation on a copy and saves nothing', () => {
    const item = sprint()
    const frozen = JSON.stringify(item)
    const r = simulate(item, { Viability: 9 })
    expect(r.changed).toEqual([{ key: 'Viability', from: 4, to: 9 }])
    expect(r.after.score).toBeGreaterThan(r.before.score)
    expect(r.after.verdict).toEqual(itemVerdict({ ...item, stage5: { pillars: { ...item.stage5.pillars, Viability: { score: 9 } } } }))
    expect(JSON.stringify(item)).toBe(frozen)                                        // untouched
  })
  it('finds pillars spelled differently in the scorecard, clamps scores, ignores no-ops', () => {
    const item = { stage5: { pillars: { 'User Desirability': { score: 6 }, Feasibility: { score: 5 } } } }
    expect(pillarKey(item, 'Desirability')).toBe('User Desirability')
    expect(simulate(item, { Desirability: 14 }).changed[0].to).toBe(10)
    expect(simulate(item, { Feasibility: 5 }).changed).toEqual([])
    expect(simulate({}, { Viability: 3 })).toBeNull()
  })
  it('says it in words, as a simulation', () => {
    expect(describeWhatIf(simulate(sprint(), { Viability: 9 }))).toMatch(/^If Viability 4 → 9: the score would be \d+ \(now \d+\).*This is a simulation: nothing is saved\.$/)
  })
})

describe('Copilot', () => {
  it('/whatif answers from code', async () => {
    const out = await respond({ text: '/whatif Viability 9 Desirability 2', item: sprint(), chat: noChat })
    expect(out.source).toBe('code')
    expect(out.text).toMatch(/Viability 4 → 9, Desirability 8 → 2/)
  })
  it('/compare proposes opening Compare with this project', async () => {
    const out = await respond({ text: '/compare', item: sprint(), chat: noChat })
    expect(out.proposals[0]).toMatchObject({ action: 'navigate', args: { to: 'compare', ids: ['s1'] } })
  })
})

describe('CP-9: Build documents and the launch kit', () => {
  const doc = { ...sprint(), prdNotes: '# PRD\n\nGoals: retain members.' }
  it('/revise drafts a revised PRD for review, and asks for an instruction or a document first', async () => {
    const chat = async function* () { yield '# PRD\n\nGoals: retain members.\n\n## Pricing\nTo be decided.' }
    const out = await respond({ text: '/revise prd add a pricing section', item: doc, chat })
    expect(out.proposals[0]).toMatchObject({ action: 'updateField', args: { field: 'prdNotes', value: expect.stringContaining('## Pricing') } })
    expect((await respond({ text: '/revise spec tighten it', item: doc, chat })).text).toMatch(/no technical specification yet/i)
    expect((await respond({ text: '/revise prd', item: doc, chat })).text).toMatch(/Say what to change/)
  })
  it('/kit landing points at that section\'s own Generate button', async () => {
    const out = await respond({ text: '/kit landing', item: doc, chat: noChat })
    expect(out.showme).toEqual([{ anchor: 'build.kit.generate', entity: 'landing' }])
    expect(out.proposals[0]).toMatchObject({ action: 'navigate', args: { to: 'build' } })
  })
})
