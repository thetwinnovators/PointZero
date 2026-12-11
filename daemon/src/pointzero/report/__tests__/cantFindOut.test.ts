// Can't find out in the client report (user, 2026-12-08). Made-up data.
import { describe, expect, it } from 'vitest'
import { briefFacts, cantFindOut } from '../clientStory.js'
import { briefChart } from '../charts.js'

const item = {
  clientProfile: { clientName: 'Brightwater Bikes', size: 'Not specified in the document', problemYours: '', geography: 'Leeds' },
  knownUnknown: { size: { state: 'unavailable' }, problemYours: { state: 'unavailable' }, geography: { state: 'unavailable' } },
}

describe("Can't find out in the report", () => {
  it('holds while there is no answer, never on the problem in your words', () => {
    const state = Object.fromEntries(briefFacts(item).map((f) => [f.key, f.state]))
    expect(state['size']).toBe('unavailable')
    expect(state['problemYours']).toBe('unknown')
    expect(state['geography']).toBe('assumed')   // a real answer was written
    expect(cantFindOut('size', '', 'unavailable')).toBe(true)
    expect(cantFindOut('size', 'About 12 staff', 'unavailable')).toBe(false)
  })

  it('gets its own row in the brief chart only when used', () => {
    expect(briefChart(item).takeaway).toMatch(/nobody can find out 1\.$/)
    expect(briefChart(item).table?.rows).toContainEqual(['Size', "Can't find out"])
    expect(briefChart({ clientProfile: {}, knownUnknown: {} }).takeaway).not.toMatch(/find out/)
  })
})
