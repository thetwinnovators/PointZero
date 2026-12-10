// Every output's Show me opens a tab and sub-tab that exist (user, 2026-12-09:
// "make sure all of the links are working and the outputs are discoverable").
import { describe, it, expect } from 'vitest'
import { CATALOG } from '../outputs.js'
import { homeOf, partOf } from '../outputState.js'
import { partsFor, partLabel } from '../navigation.js'

const BUSINESS = ['canvas', 'operations', 'stakeholders']
const inUse = new Set(CATALOG.map((o) => o.key))
const TYPES = { client: { projectMode: 'client_discovery', projectType: 'client' }, idea: { projectType: 'idea' } }

describe('Outputs: every Show me has a real destination', () => {
  for (const [type, item] of Object.entries(TYPES)) {
    it(`${type} projects: the sub-tab exists and has a name`, () => {
      const bad = []
      for (const o of CATALOG) {
        const home = homeOf(item, o.key)
        if (!home) continue
        const part = partOf(item, o.key)
        const parts = home === 'business' ? BUSINESS : partsFor(home, { inUse, client: type === 'client' }).map((p) => p.id)
        if (parts.length && !parts.includes(part)) bad.push(`${o.key}: ${home}/${part}`)
        if (part && !partLabel(home, part)) bad.push(`${o.key}: no name for ${home}/${part}`)
      }
      expect(bad).toEqual([])
    })
  }

  it('the journey map opens Problem definition, Journey maps', () => {
    expect([homeOf(TYPES.client, 'journey'), partOf(TYPES.client, 'journey')]).toEqual(['define', 'journeys'])
    expect(partLabel('define', 'journeys')).toBe('Journey maps')
  })

  // An idea project could put Journey map on its path and then had nowhere to
  // make it (no dead ends). Its personas are the journey's only input.
  it('an idea project with Journey map on its path gets the Journey maps sub-tab', () => {
    expect([homeOf(TYPES.idea, 'journey'), partOf(TYPES.idea, 'journey')]).toEqual(['define', 'journeys'])
    const ids = (keys) => partsFor('define', { inUse: new Set(keys), client: false }).map((p) => p.id)
    expect(ids(['framing', 'painMap', 'journey'])).toContain('journeys')
    expect(ids(['framing', 'painMap'])).not.toContain('journeys')
  })

  it('the evidence panel opens the Decision page, where Pillars and evidence is; an idea register opens Hypotheses', () => {
    expect([homeOf(TYPES.idea, 'evidence'), partOf(TYPES.idea, 'evidence')]).toEqual(['decide', 'decision'])
    expect([homeOf(TYPES.idea, 'register'), partOf(TYPES.idea, 'register')]).toEqual(['validate', 'register'])
  })
})
