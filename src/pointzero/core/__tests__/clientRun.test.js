import { describe, it, expect } from 'vitest'
import { runPlan, journeyPersonas, shouldAutoRun, MAX_JOURNEYS } from '../clientRun.js'
import { addEntry, addSectionDrafts, draftContext } from '../discovery.js'
import { addHypothesis } from '../hypotheses.js'

const base = (extra = {}) => ({ id: 'p1', mode: 'client_discovery', problemStatement: 'Early churn is high in the first 90 days.', clientProfile: {}, ...extra })
const sections = (plan) => plan.todo.map((s) => s.section)

describe('one process for every output (user, 2026-12-07)', () => {
  it('drafts everything in dependency order; the usability review waits for the interface', () => {
    const plan = runPlan(base())
    expect(sections(plan)).toEqual(['canvas', 'operations', 'stakeholders', 'intents', 'valueProp', 'personas', 'hypotheses', 'journeys', 'questions'])
    expect(plan.needs.map((n) => n.section)).toEqual(['heuristics'])
  })

  it('runs the usability review when the interface is described', () => {
    expect(sections(runPlan(base({ uxSource: { text: 'A sign-up form in three steps.' } })))).toContain('heuristics')
  })

  it('a second run fills gaps only, and keeps to the outputs on the path', () => {
    let it2 = addEntry(base(), 'stakeholders', { text: 'CTO' }).item
    it2 = addHypothesis(it2, { statement: 'We believe that bills confuse new customers.', type: 'user' }).item
    expect(sections(runPlan(it2))).not.toContain('stakeholders')
    expect(sections(runPlan(it2))).not.toContain('hypotheses')
    const onPath = runPlan(base({ pathPlan: { steps: [{ key: 'personas' }, { key: 'researchPlan' }] } }))
    expect(sections(onPath)).toEqual(['personas', 'questions'])
  })

  it('journeys go to personas still waiting in Review, at most a few', () => {
    const drafts = Array.from({ length: 5 }, (_, i) => ({ kind: 'personas', text: `Persona ${i}` }))
    const { item } = addSectionDrafts(base(), 'personas', drafts, { raw: 'x', model: 'm' })
    expect(journeyPersonas(item)).toHaveLength(MAX_JOURNEYS)
  })

  it('later steps read earlier drafts in the run, not only what was accepted', () => {
    const { item } = addSectionDrafts(base(), 'intents', [{ kind: 'user', text: 'see when my install is booked' }], { raw: 'x', model: 'm' })
    expect(draftContext(item, 'personas').context).toBe('')
    expect(draftContext(item, 'personas', { withDrafts: true }).context).toMatch(/install is booked/)
  })

  it('starts on its own only for a new project with a problem', () => {
    expect(shouldAutoRun(base())).toBe(true)
    expect(shouldAutoRun(base({ problemStatement: '' }))).toBe(false)
    expect(shouldAutoRun(base({ clientRun: { startedAt: '2026-12-07' } }))).toBe(false)
    expect(shouldAutoRun(addEntry(base(), 'stakeholders', { text: 'CTO' }).item)).toBe(false)
  })
})
