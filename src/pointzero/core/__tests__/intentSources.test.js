import { describe, it, expect } from 'vitest'
import { resolveIntentSources, intentSources, parseIntents, formatIntents, INTENT_SOURCE_KINDS } from '../intentDiscovery.js'

// Fake data only.
const files = [{ id: 'a1', name: 'fake-brief.pdf' }, { id: 'a2', name: 'fake-interviews.docx' }]
const section = [
  '## Intents', '', '### Intent 1: Faster orders',
  '- **Intent statement:** "When I order, I want it quick, so I can get back to baking."',
  '- **Sources:** F2, BRIEF, F9, NONSENSE', '',
  '### Intent 2: Delivery slots',
  '- **Intent statement:** "When I plan, I want slots, so I can plan."',
  '- **Sources:** SIMULATED', '',
  '### Intent 3: Loyalty',
  '- **Intent statement:** "When I return, I want a reward, so I can save."',
  '- **Sources:** NONE',
].join('\n')

describe('intent sources', () => {
  const resolved = resolveIntentSources(section, files)
  const list = parseIntents(resolved).intents

  it('keeps only files that were sent, by name, and known kinds', () => {
    expect(list[0].sources).toBe('File "fake-interviews.docx"; Problem as recorded')
    const s = intentSources(list[0])
    expect(s.files.map((f) => f.name)).toEqual(['fake-interviews.docx'])
    expect(s.hypothesis).toBe(false)
  })

  it('flags an intent only the simulated interview or .0 backs as a hypothesis', () => {
    expect(intentSources(list[1]).hypothesis).toBe(true)
    expect(list[2].sources).toBe('None')
    expect(intentSources(list[2]).hypothesis).toBe(true)
  })

  it('says sources were not recorded on an intent drafted before', () => {
    expect(intentSources({ statement: 'x' })).toMatchObject({ recorded: false, hypothesis: false })
  })

  it('keeps sources through an edit on the page, and marks a new intent as yours', () => {
    const doc = parseIntents(resolved)
    const again = parseIntents(formatIntents({ ...doc, intents: [...doc.intents, { name: 'Mine', statement: 's', sources: INTENT_SOURCE_KINDS.YOU }] }))
    expect(again.intents[0].sources).toBe(list[0].sources)
    expect(intentSources(again.intents[3])).toMatchObject({ recorded: true, hypothesis: false, kinds: ['Written by you'] })
  })
})
