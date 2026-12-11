// "Guess the rest" in Define (user, 2026-12-02): the model fills only empty
// fields, never the name, the client's words or links, and every guess is
// Assumed and marked as the model's.
import { describe, it, expect } from 'vitest'
import { guessableFields, guessMessages, parseGuess, applyGuess, isGuess } from '../intakeGuess.js'
import { basisOf, trackerSummary } from '../clientDiscovery.js'
import { createItem } from '../storage.js'

const client = (profile = {}, ku = {}, anonymize = null) => ({
  ...createItem('Okehi Care: patients drop out', profile.problemYours ?? 'x', { mode: 'client_discovery' }),
  clientProfile: profile, knownUnknown: ku, anonymize,
})
const base = () => client({ clientName: 'Okehi Care', problemYours: 'Patients at a three-location physical therapy clinic stop doing their home exercises.', industry: 'Physical therapy' }, { industry: { state: 'known-client' } })

describe('guessableFields', () => {
  it('skips filled fields, the name, the client\'s words and links', () => {
    const keys = guessableFields(base()).map((f) => f.key)
    expect(keys).toEqual(['size', 'geography', 'asked', 'success', 'deadlines', 'stakeholders', 'channels'])
  })
})

describe('guessMessages', () => {
  it('sends the facts and asks only for the empty fields', () => {
    const [sys, user] = guessMessages(base())
    expect(sys.content).toMatch(/"size":"\.\.\."/)
    expect(sys.content).not.toMatch(/"industry"/)
    expect(user.content).toMatch(/home exercises/)
  })
  it('keeps the name out when Anonymize is on', () => {
    const item = { ...base(), anonymize: { enabled: true, alias: 'the clinic' } }
    const text = guessMessages(item).map((m) => m.content).join('\n')
    expect(text).not.toMatch(/Okehi/)
  })
})

describe('parseGuess', () => {
  it('keeps usable guesses and drops placeholders, links and fields it may not fill', () => {
    const raw = JSON.stringify({ fields: { size: 'About 25 staff across three clinics', geography: 'n/a', deadlines: 'No specific deadlines mentioned', channels: 'See https://example.com', industry: 'Retail', clientName: 'X', success: '' } })
    const { values, problem } = parseGuess(raw, base())
    expect(values).toEqual({ size: 'About 25 staff across three clinics' })
    expect(problem).toBeNull()
  })
  it('says so when the answer is not JSON or has nothing usable', () => {
    expect(parseGuess('sorry', base()).problem).toMatch(/expected shape/)
    expect(parseGuess('{"fields":{}}', base()).problem).toMatch(/no usable/)
  })
})

describe('applyGuess', () => {
  it('fills empty fields as Assumed, marked as the model\'s, and does not raise Known', () => {
    const item = base()
    const before = trackerSummary(item).completeness
    const { item: next, filled } = applyGuess(item, { size: 'About 25 staff', success: 'Fewer patients dropping out' }, { at: 't' })
    expect(filled).toEqual(['size', 'success'])
    expect(basisOf(next, 'size')).toBe('assumed')
    expect(isGuess(next, 'size')).toBe(true)
    expect(isGuess(next, 'industry')).toBe(false)
    expect(trackerSummary(next).completeness).toBe(before)
  })
  it('never overwrites something typed meanwhile', () => {
    const item = base()
    item.clientProfile.size = 'Mine'
    const { item: next, filled } = applyGuess(item, { size: 'Guess' })
    expect(next.clientProfile.size).toBe('Mine')
    expect(filled).toEqual([])
  })
  it('replaces the client\'s name with the alias when Anonymize is on', () => {
    const item = { ...base(), anonymize: { enabled: true, alias: 'the clinic' } }
    const { item: next } = applyGuess(item, { stakeholders: 'Okehi Care owner, physiotherapists' })
    expect(next.clientProfile.stakeholders).not.toMatch(/Okehi/)
  })
})
