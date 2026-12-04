// The project name Agent .0 proposes on the start (user, 2026-12-04).
import { describe, it, expect } from 'vitest'
import { titleMessages, parseTitle, fixCase, TITLE_MAX } from '../titleSuggest.js'

describe('the name Agent .0 proposes', () => {
  it('asks for "Organisation: topic" for a client, and never names the client when Anonymize is on', () => {
    const open = titleMessages({ statement: 'Brightwater Home Care misses care visits.', client: true })
    expect(open[0].content).toMatch(/Organisation: what the problem is about/)
    const anon = titleMessages({ statement: 'Brightwater misses care visits.', client: true, clientName: 'Brightwater', anonymize: { enabled: true, alias: 'Client A' } })
    expect(anon[0].content).toMatch(/call it Client A/)
    expect(anon[1].content).not.toContain('Brightwater')
  })

  it('tidies the answer and turns down what is not a name', () => {
    expect(parseTitle('{"title":"\\"Brightwater Home Care: missed care visits.\\""}')).toBe('Brightwater Home Care: missed care visits')
    expect(parseTitle('not json')).toBe('')
    expect(parseTitle('{"title":"ok"}')).toBe('')
    expect(parseTitle(JSON.stringify({ title: 'word '.repeat(20) }))).toBe('')
    expect(parseTitle(JSON.stringify({ title: 'Brightwater Home Care: why carers miss and shorten visits in rural areas' })).length).toBeLessThanOrEqual(TITLE_MAX + 1)
  })

  it('masks the client in the answer when Anonymize is on', () => {
    expect(parseTitle('{"title":"Brightwater: missed visits"}', { clientName: 'Brightwater', anonymize: { enabled: true, alias: 'Client A' } })).toBe('Client A: missed visits')
  })
  it('uses sentence case but keeps names as the problem writes them', () => {
    expect(fixCase('brightwater home care: missed visits', 'Brightwater Home Care misses visits.')).toBe('Brightwater Home Care: missed visits')
    expect(fixCase('Gym Retention Loss', 'gym owners lose members')).toBe('Gym retention loss')
    expect(fixCase('NHS clinic no-shows', '')).toBe('NHS clinic no-shows')
  })
})
