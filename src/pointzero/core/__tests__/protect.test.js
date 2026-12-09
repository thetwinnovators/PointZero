// PointZero NEVER overrides, deletes or edits validated, client-reported,
// human-entered or sourced information when it redrafts or regenerates
// (user, 2026-12-09). Fake data only.
import { describe, it, expect } from 'vitest'
import { isProtectedEntry, protectedField, protectedFields, isHumanOrigin } from '../protect.js'
import { discardEntry, entries } from '../discovery.js'
import { fillable } from '../briefFill.js'
import { addAssumptions } from '../assumptions.js'

describe('the protected rule', () => {
  it('a field you wrote or edited is protected; an AI field nobody touched is not', () => {
    const item = {
      prdNotes: 'Mine', techSpecNotes: 'AI, then me', aiConcept: 'AI only', userTestingNotes: '',
      provenance: { prdNotes: { by: 'you' }, techSpecNotes: { by: 'ai-edited' }, aiConcept: { by: 'ai' }, userTestingNotes: { by: 'you' } },
    }
    expect(protectedField(item, 'prdNotes')).toBe(true)
    expect(protectedField(item, 'techSpecNotes')).toBe(true)
    expect(protectedField(item, 'aiConcept')).toBe(false)
    expect(protectedField(item, 'userTestingNotes')).toBe(false)   // empty: nothing to keep
    expect(protectedFields(item, ['prdNotes', 'aiConcept', 'techSpecNotes'])).toEqual(['prdNotes', 'techSpecNotes'])
    expect(isHumanOrigin({ by: 'unknown' })).toBe(false)
  })

  it('validated, invalidated, client-reported and sourced entries are protected, and so is anything accepted or yours', () => {
    for (const status of ['validated', 'invalidated', 'client-reported', 'sourced']) expect(isProtectedEntry({ status, review: 'pending' })).toBe(true)
    expect(isProtectedEntry({ status: 'assumed', review: 'pending' })).toBe(false)
    expect(isProtectedEntry({ status: 'assumed' })).toBe(true)                       // accepted
    expect(isProtectedEntry({ review: 'pending', editedByYou: true })).toBe(true)
    expect(isProtectedEntry({ review: 'pending', origin: 'you' })).toBe(true)
    expect(isProtectedEntry(null)).toBe(false)
  })
})

describe('rejecting a drafted persona or stage', () => {
  const base = () => ({
    personas: [{ id: 'p1', text: 'Busy parent', review: 'pending' }],
    journeys: [
      { id: 's1', kind: 'stage', personaId: 'p1', text: 'Book', review: 'pending' },
      { id: 's2', kind: 'stage', personaId: 'p1', text: 'Arrive' },                       // accepted
      { id: 'c1', kind: 'cell', stageId: 's1', lane: 'pain', text: 'Drafted pain', review: 'pending' },
      { id: 'c2', kind: 'cell', stageId: 's1', lane: 'pain', text: 'A pain you accepted' },
      { id: 'c3', kind: 'cell', stageId: 's2', lane: 'pain', text: 'Drafted under a kept stage', review: 'pending' },
    ],
  })

  it('removes the draft and its drafts, never what you accepted under it', () => {
    const next = discardEntry(base(), 'personas', 'p1')
    expect(entries(next, 'personas')).toEqual([])
    expect(entries(next, 'journeys').map((j) => j.id).sort()).toEqual(['c2', 'c3', 's2'])
  })

  it('never rejects an entry you already accepted', () => {
    const item = base()
    expect(discardEntry(item, 'journeys', 's2')).toBe(item)
  })
})

describe('filling from a brief', () => {
  it('fills an empty field or the model\'s guess, never your value or Can\'t find out', () => {
    const item = {
      clientProfile: { sector: 'Physio', size: 'About 40 staff', budget: '' , region: '' },
      knownUnknown: { size: { state: 'assumed', by: 'model' }, budget: { state: 'unavailable' } },
    }
    expect(fillable(item, 'sector')).toBe(false)
    expect(fillable(item, 'size')).toBe(true)
    expect(fillable(item, 'budget')).toBe(false)
    expect(fillable(item, 'region')).toBe(true)
  })
})

describe('Do it for me assumptions', () => {
  it('a later run never replaces one you reviewed', () => {
    const item = { copilotAssumptions: [
      { id: 'a1', text: 'Corrected by you', reviewedAt: '2026-12-09T10:00:00Z', reviewedBy: 'you' },
      { id: 'a2', text: 'Old draft' },
    ] }
    const next = addAssumptions(item, [{ id: 'a1', text: 'New model text' }, { id: 'a2', text: 'New draft' }])
    expect(next.copilotAssumptions.find((a) => a.id === 'a1')).toMatchObject({ text: 'Corrected by you', reviewedBy: 'you' })
    expect(next.copilotAssumptions.find((a) => a.id === 'a2').text).toBe('New draft')
  })
})
