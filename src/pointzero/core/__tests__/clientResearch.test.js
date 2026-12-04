import { describe, it, expect } from 'vitest'
import {
  canResearchClient, clientQueries, pickResults, researchMessages, parseResearch, applySuggestion, dismissSuggestion, researchRecord,
} from '../clientResearch.js'
import { clientSources } from '../researchSources.js'
import { trackerSummary } from '../clientDiscovery.js'

const base = {
  id: 'c', projectMode: 'client_discovery',
  clientProfile: { clientName: 'Northgate Gyms', industry: 'Independent fitness clubs', geography: 'Two neighbouring towns', size: '' },
  knownUnknown: {}, anonymize: { enabled: false, alias: '' },
}
const results = pickResults([
  { query: 'q1', results: [
    { url: 'https://northgate.example/about', title: 'About Northgate', domain: 'northgate.example', snippet: 'Five gyms, 4,000 members.' },
    { url: 'javascript:alert(1)', title: 'bad' },
  ] },
  { query: 'q2', results: [{ url: 'https://northgate.example/about/', title: 'dup' }, { url: 'https://news.example/a', title: 'News', domain: 'news.example', snippet: 'Opened a sixth site.', publishedDate: '2026-03-01' }] },
])

describe('Research the client: when it is allowed', () => {
  it('needs a name and Anonymize off', () => {
    expect(canResearchClient(base).ok).toBe(true)
    expect(canResearchClient({ ...base, anonymize: { enabled: true } })).toMatchObject({ ok: false, reason: expect.stringMatching(/Anonymize is on/) })
    expect(canResearchClient({ ...base, clientProfile: { clientName: ' ' } })).toMatchObject({ ok: false, reason: expect.stringMatching(/client's name/) })
  })
  it('proposes searches with the name in quotes, the industry and the place', () => {
    expect(clientQueries(base)).toEqual(['"Northgate Gyms"', '"Northgate Gyms" Independent fitness clubs', '"Northgate Gyms" Two neighbouring towns', '"Northgate Gyms" customers reviews'])
  })
})

describe('Research the client: results and suggestions', () => {
  it('keeps each web address once and numbers them', () => {
    expect(results.map((r) => [r.id, r.url])).toEqual([['R1', 'https://northgate.example/about'], ['R2', 'https://news.example/a']])
  })
  it('the prompt carries the results as data', () => {
    const m = researchMessages(base, results)
    expect(m[1].content).toContain('[R1] About Northgate')
    expect(m[1].content.startsWith('<data>')).toBe(true)
  })
  it('keeps only facts for known fields that cite returned results; links must be a cited address', () => {
    const raw = JSON.stringify({ facts: [
      { field: 'size', value: 'Five gyms and about 4,000 members.', sources: ['R1'] },
      { field: 'size', value: 'Huge', sources: ['R9'] },
      { field: 'clientName', value: 'x', sources: ['R1'] },
      { field: 'geography', value: 'see https://x.com', sources: ['R2'] },
      { field: 'links', value: 'https://northgate.example', sources: ['R1'] },
      { field: 'links', value: 'https://made-up.example', sources: ['R2'] },
    ] })
    const { suggestions, problem } = parseResearch(raw, results)
    expect(problem).toBeNull()
    expect(suggestions.map((x) => [x.field, x.value, x.sources])).toEqual([
      ['size', 'Five gyms and about 4,000 members.', ['R1']],
      ['links', 'https://northgate.example', ['R1']],
    ])
  })
  it('says so when nothing usable came back', () => {
    expect(parseResearch('not json', results).problem).toMatch(/expected shape/)
    expect(parseResearch('{"facts":[]}', results).problem).toMatch(/nothing/)
  })
})

describe('Research the client: Use and Dismiss', () => {
  const at = '2026-12-04T10:00:00.000Z'
  const { suggestions } = parseResearch(JSON.stringify({ facts: [
    { field: 'size', value: 'Five gyms and about 4,000 members.', sources: ['R1', 'R2'] },
    { field: 'industry', value: 'Gyms', sources: ['R1'] },
  ] }), results)
  const item = { ...base, clientResearch: researchRecord({ queries: ['q1', 'q2'], searches: [{ results: [1] }, { results: [] }], results, suggestions, at }) }

  it('Use fills the field as Public source with the pages and date, and the tracker counts it as known', () => {
    const next = applySuggestion(item, 'cr1', { at })
    expect(next.clientProfile.size).toBe('Five gyms and about 4,000 members.')
    expect(next.knownUnknown.size.state).toBe('known-public')
    expect(next.knownUnknown.size.source).toBe('About Northgate https://northgate.example/about; News https://news.example/a (read 2026-12-04)')
    expect(next.clientResearch.suggestions[0].status).toBe('used')
    expect(trackerSummary(next).counts['known-public']).toBe(1)
  })
  it('never replaces a field the client told you', () => {
    const told = { ...item, knownUnknown: { industry: { state: 'known-client' } } }
    expect(applySuggestion(told, 'cr2', { at })).toBe(told)
  })
  it('Dismiss keeps the suggestion on record', () => {
    expect(dismissSuggestion(item, 'cr2', { at }).clientResearch.suggestions[1].status).toBe('dismissed')
  })
  it('the project\'s sources list the used pages, then every other page the research read', () => {
    const list = clientSources(applySuggestion(item, 'cr1', { at }))
    expect(list.map((s) => [s.url, s.title, s.date])).toEqual([
      ['https://northgate.example/about', 'About Northgate', '2026-12-04'],
      ['https://news.example/a', 'News', '2026-12-04'],
    ])
    expect(list[0].fact).toBe('Size: Five gyms and about 4,000 members.')
  })
})
