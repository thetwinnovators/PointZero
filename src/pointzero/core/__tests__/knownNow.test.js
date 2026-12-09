// What you now know on Decide (user, 2026-12-09): computed from statuses. Made-up data.
import { describe, it, expect } from 'vitest'
import { whatYouNowKnow } from '../knownNow.js'
import { addHypothesis, setStatus } from '../hypotheses.js'
import { addEntry } from '../discovery.js'

function project() {
  let item = { id: 'vf_fake_ferry', title: 'Ferry kiosk', projectMode: 'client_discovery', problemStatement: 'Islanders queue at a ticket kiosk.' }
  const a = addHypothesis(item, { statement: 'Advance booking would cut missed crossings.', type: 'user', basis: { kind: 'you' } })
  item = a.item
  item = addHypothesis(item, { statement: 'Islanders would pay a booking fee.', type: 'user', basis: { kind: 'you' } }).item
  item = addEntry(item, 'stakeholders', { text: 'Kiosk staff', basis: { kind: 'client' } }).item
  return { item, first: item.hypotheses[0].id }
}

describe('whatYouNowKnow', () => {
  it('lists backed items strongest first and counts the rest as assumed', () => {
    let { item, first } = project()
    item = setStatus(item, first, 'validated', { by: 'you' })
    const k = whatYouNowKnow(item)
    expect(k.known[0]).toMatchObject({ status: 'validated', text: 'Advance booking would cut missed crossings.' })
    expect(k.counts.validated).toBe(1)
    expect(k.known.some((r) => r.text === 'Kiosk staff' && r.status === 'client-reported')).toBe(true)
    expect(k.assumed).toBe(1)
    expect(k.intake).toMatchObject({ known: expect.any(Number), total: expect.any(Number) })
  })

  it('knows nothing on a new idea project', () => {
    const k = whatYouNowKnow({ id: 'vf_fake_new', title: 'New idea', problemStatement: 'Something.' })
    expect(k.known).toHaveLength(0)
    expect(k.assumed).toBe(0)
    expect(k.intake).toBeNull()
  })
})
