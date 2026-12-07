import { describe, it, expect } from 'vitest'
import { hasIdeaPhases, clientPhases, checkedFacts } from '../clientIdea.js'
import { homeOf } from '../outputState.js'
import { discoveryDone, phaseStates } from '../sprintFlow.js'
import { buildStageMessages } from '../prompts.js'

const client = (intents, extra = {}) => ({
  id: 'c1', projectMode: 'client_discovery', title: 'Northwind: refills', problemStatement: 'Northwind patients keep phoning about refills.',
  clientProfile: { clientName: 'Northwind', problemYours: 'Northwind patients keep phoning about refills.' },
  anonymize: { enabled: true, alias: 'Client A' },
  intakeAnswers: { intent: { value: intents } },
  hypotheses: [
    { id: 'h1', statement: 'We believe that Northwind patients phone because they cannot see refill status.', type: 'user', status: 'validated', outcome: '8 of 10 said so.', review: null },
    { id: 'h2', statement: 'We believe that staff answer most calls.', type: 'business', status: 'assumed', review: null },
  ],
  ...extra,
})

describe('the idea phases in a client project', () => {
  it('come after the client phases only when the intents include a problem or an idea', () => {
    expect(hasIdeaPhases(client(['client']))).toBe(false)
    expect(hasIdeaPhases(client(['client', 'problem']))).toBe(true)
    expect(clientPhases(client(['client', 'validate'])).map((p) => p.key)).toEqual(['frame', 'business', 'users', 'research', 'validate', 'analyse', 'decide', 'build'])
  })

  it('open Analyse on the client problem, and give the analysis outputs a home', () => {
    const item = client(['client', 'problem'])
    expect(discoveryDone(item)).toBe(true)
    expect(phaseStates(item).analyse.state).not.toBe('locked')
    expect(homeOf(item, 'concepts')).toBe('analyse')
    expect(homeOf(item, 'scorecard')).toBe('decide')
    expect(homeOf(item, 'prd')).toBe('build')
    expect(homeOf(client(['client']), 'concepts')).toBeNull()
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
