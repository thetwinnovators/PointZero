// Can't find out (user, 2026-12-08: "When I click this it keeps me on the same
// page... how can I report that this is unknown so the system can ignore it?").
// A fact marked Can't find out leaves the percentage, the next step, the facts
// worth finding out, the guesses and the questions to ask. Made-up data.
import { describe, expect, it } from 'vitest'
import { basisOf, canBeUnavailable, trackerSummary, factUnits } from '../clientDiscovery.js'
import { guessableFields } from '../intakeGuess.js'
import { findGaps } from '../questions.js'

const profile = {
  clientName: 'Brightwater Bikes', industry: 'Bike repair', geography: 'Leeds',
  problemYours: 'Riders cannot book a repair slot online, so the workshop phone never stops ringing.',
  problemClient: 'Our phones never stop.', asked: 'A booking review.', success: 'Fewer calls.', deadlines: 'Spring.',
  stakeholders: 'The owner.', channels: 'Phone and a basic website.', links: 'https://example.com',
  size: 'Not specified in the document',
}
const known = Object.fromEntries(Object.keys(profile).map((k) => [k, { state: 'known-client' }]))
const base = { kind: 'client', clientProfile: profile, knownUnknown: known }
const cant = (it, key) => ({ ...it, knownUnknown: { ...it.knownUnknown, [key]: { state: 'unavailable' } } })

describe("Can't find out", () => {
  it('holds only while the field has no answer, and never on the required problem', () => {
    expect(basisOf(base, 'size')).toBe('unknown')
    expect(basisOf(cant(base, 'size'), 'size')).toBe('unavailable')
    expect(basisOf(cant({ ...base, clientProfile: { ...profile, size: '' } }, 'size'), 'size')).toBe('unavailable')
    // Writing a real answer makes it a fact again, Assumed until you say where it came from.
    expect(basisOf(cant({ ...base, clientProfile: { ...profile, size: 'About 12 staff' } }, 'size'), 'size')).toBe('assumed')
    expect(canBeUnavailable('size')).toBe(true)
    expect(canBeUnavailable('problemYours')).toBe(false)
    expect(basisOf(cant({ ...base, clientProfile: { ...profile, problemYours: '' } }, 'problemYours'), 'problemYours')).toBe('unknown')
  })

  it('leaves the fact out of the percentage and of what is worth finding out', () => {
    const before = trackerSummary(base)
    expect(before.worthFindingOut.map((w) => w.key)).toEqual(['size'])
    expect(before.completeness).toBeLessThan(100)
    const after = trackerSummary(cant(base, 'size'))
    expect(after.worthFindingOut).toEqual([])
    expect(after.completeness).toBe(100)
    expect(after.counts.unavailable).toBe(1)
    expect(after.unavailable).toEqual([{ key: 'size', label: 'Size' }])
    // The meter still shows its square, last.
    expect(factUnits(cant(base, 'size')).at(-1)).toMatchObject({ key: 'size', state: 'unavailable', title: "Size: Can't find out" })
  })

  it('is not guessed by Agent .0 and raises no question to ask', () => {
    const empty = { ...base, clientProfile: { ...profile, size: '' } }
    expect(guessableFields(empty).map((f) => f.key)).toContain('size')
    expect(guessableFields(cant(empty, 'size')).map((f) => f.key)).not.toContain('size')
    expect(findGaps(base).some((g) => g.key === 'fact:size')).toBe(true)
    expect(findGaps(cant(base, 'size')).some((g) => g.key === 'fact:size')).toBe(false)
  })
})
