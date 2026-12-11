import { describe, it, expect } from 'vitest'
import { projectFacts, problemOf, briefLines } from '../projectBrief.js'

const client = {
  projectMode: 'client_discovery',
  problemStatement: 'Brightwell Dental patients miss appointments.',
  clientProfile: {
    clientName: 'Brightwell Dental',
    problemYours: 'Brightwell Dental patients miss appointments.',
    asked: 'Fewer no-shows.',
    industry: 'Not specified in the document',
    size: '12 practices',
  },
  knownUnknown: { asked: { state: 'known-client' } },
  intakeAnswers: { outputs: { value: 'clientNeeds', by: 'you' } },
}

describe('project brief', () => {
  it('gives a client project its company, kind, path and owner', () => {
    expect(projectFacts(client)).toEqual([
      { label: 'Company', value: 'Brightwell Dental' },
      { label: 'Kind', value: 'Client discovery' },
      { label: 'Path', value: "Understand a client's needs" },
      { label: 'Owner', value: 'Chech A.' },
    ])
  })

  it('masks the client’s name when Anonymize is on', () => {
    const anon = { ...client, anonymize: { enabled: true, alias: 'the clinic' } }
    expect(projectFacts(anon)[0].value).toBe('The clinic')
    expect(problemOf(anon)).toBe('The clinic patients miss appointments.')
  })

  it('briefs from known facts, skips missing ones and marks an assumption', () => {
    expect(briefLines(client)).toEqual([
      { text: 'What the client has asked for: Fewer no-shows.', assumed: false },
      { text: 'Size: 12 practices', assumed: true },
    ])
  })

  it('briefs an idea from its start answers, and says nothing it does not hold', () => {
    const idea = { problemStatement: 'Bakery rotas take hours.', intakeAnswers: { known: { value: 'Five owners said so.', by: 'you' }, audience: { value: 'team', by: 'copilot' } } }
    expect(projectFacts(idea).map((f) => f.label)).toEqual(['Kind', 'Path', 'Owner'])
    expect(briefLines(idea)).toEqual([
      { text: 'What you already know: Five owners said so.', assumed: false },
      { text: 'Who will see the result: My team', assumed: true },
    ])
    expect(briefLines({})).toEqual([])
    expect(problemOf({})).toBe('')
  })
})
