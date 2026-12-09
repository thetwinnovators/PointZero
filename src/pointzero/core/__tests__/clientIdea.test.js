import { describe, it, expect } from 'vitest'
import { hasIdeaPhases, clientPhases, checkedFacts } from '../clientIdea.js'
import { homeOf, curatedTabs } from '../outputState.js'
import { outputsForIntents } from '../intents.js'
import { buildPath, pathPlanOf } from '../pathBuilder.js'
import { discoveryDone, phaseStates } from '../sprintFlow.js'
import { buildStageMessages } from '../prompts.js'

const client = (intents, extra = {}) => ({
  id: 'c1', projectMode: 'client_discovery', title: 'Northwind: refills', problemStatement: 'Northwind patients keep phoning about refills.',
  clientProfile: { clientName: 'Northwind', problemYours: 'Northwind patients keep phoning about refills.' },
  anonymize: { enabled: true, alias: 'Client A' },
  intakeAnswers: { intent: { value: intents } },
  // The path the intents chose at the start.
  pathPlan: pathPlanOf(buildPath(outputsForIntents(intents)), { by: 'you', change: 'chosen at the start', at: null }),
  hypotheses: [
    { id: 'h1', statement: 'We believe that Northwind patients phone because they cannot see refill status.', type: 'user', status: 'validated', outcome: '8 of 10 said so.', review: null },
    { id: 'h2', statement: 'We believe that staff answer most calls.', type: 'business', status: 'assumed', review: null },
  ],
  ...extra,
})

describe('the idea phases in a client project', () => {
  it('are curated to the intents: Define, then the tabs the path’s outputs are shown in, in order (user, 2026-12-07)', () => {
    expect(hasIdeaPhases(client(['client']))).toBe(true)
    expect(hasIdeaPhases({ id: 'i1' })).toBe(false)
    // The discovery and ideation process (user, 2026-12-08). Understand a client's needs: the interview, personas and
    // intents are all in Research; the business model and stakeholders are in Business context (user, 2026-12-09).
    expect(clientPhases(client(['client'])).map((p) => p.key)).toEqual(['frame', 'business', 'research', 'validate'])
    // Plus Solve a problem: the framing and pains (Problem definition, right after Define, user 2026-12-09), the concepts, feasibility (in Decide) and the PRD.
    expect(clientPhases(client(['client', 'problem'])).map((p) => p.key)).toEqual(['frame', 'define', 'business', 'research', 'ideate', 'validate', 'decide', 'build'])
    // Validate an idea: the scorecard in Decide and the report in Build.
    expect(clientPhases(client(['client', 'validate'])).map((p) => p.key)).toEqual(['frame', 'define', 'business', 'research', 'ideate', 'validate', 'decide', 'build'])
    expect(clientPhases(client(['client', 'problem'])).map((p) => p.label).slice(1, 7)).toEqual(['Problem definition', 'Business context', 'CX research', 'Ideate', 'Hypotheses & validation plan', 'Decide'])
  })

  it('call the research tab Research, and give a journey map a Problem definition tab (user, 2026-12-08)', () => {
    const withOutputs = (keys) => ({
      id: 'c2', projectMode: 'client_discovery', title: 'Northwind: refills',
      pathPlan: pathPlanOf(buildPath(keys.map((key) => ({ key }))), { by: 'you', change: 'chosen at the start', at: null }),
    })
    expect(clientPhases(withOutputs(['tracker', 'interviewGuide'])).find((p) => p.key === 'research').label).toBe('CX research')
    expect(clientPhases(withOutputs(['tracker', 'interviewGuide', 'journey'])).map((p) => p.key)).toContain('define')
  })

  it('keep a tab that holds work, even when the path does not need it', () => {
    const item = client(['client'], { businessModel: [{ id: 'b1', block: 'customers', text: 'Patients', status: 'assumed' }] })
    expect(clientPhases(item).map((p) => p.key)).toContain('business')
  })

  it('open the analysis on the client problem, and give its outputs a home', () => {
    const item = client(['client', 'problem'])
    expect(discoveryDone(item)).toBe(true)
    expect(phaseStates(item).analyse.state).not.toBe('locked')
    expect(homeOf(item, 'framing')).toBe('define')
    expect(homeOf(item, 'interviewGuide')).toBe('research')
    expect(homeOf(item, 'concepts')).toBe('ideate')
    expect(homeOf(item, 'feasibility')).toBe('decide')
    expect(homeOf(item, 'scorecard')).toBe('decide')
    expect(homeOf(item, 'prd')).toBe('build')
  })

  it('show every tab on a project with no path of its own (user, 2026-12-06: existing projects keep everything)', () => {
    const { pathPlan, ...old } = client(['client']) // eslint-disable-line no-unused-vars
    expect(clientPhases(old).map((p) => p.key)).toEqual(['frame', 'define', 'business', 'research', 'ideate', 'validate', 'decide', 'build'])
  })

  it('curate the sub-tabs to the outputs in use', () => {
    const tabs = [{ value: 'journeys' }, { value: 'heuristics' }, { value: 'plan' }]
    const map = { journeys: ['journey'], heuristics: ['usability'], plan: ['researchPlan'] }
    expect(curatedTabs(client(['client']), tabs, map).map((t) => t.value)).toEqual(['plan'])
    expect(curatedTabs(client(['client']), [{ value: 'heuristics' }], map).map((t) => t.value)).toEqual(['heuristics'])
  })

  it('tell the analysis what has been checked, masked', () => {
    const facts = checkedFacts(client(['client', 'problem']))
    expect(facts).toContain('[Validated]')
    expect(facts).toContain('8 of 10 said so.')
    expect(facts).not.toContain('staff answer most calls')
    const prompt = buildStageMessages(1, client(['client', 'problem'])).map((m) => m.content).join('\n')
    expect(prompt).toContain('What has been checked so far')
    expect(prompt).not.toMatch(/Northwind/)
  })
})
