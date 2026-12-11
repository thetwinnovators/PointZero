// Pain points and solutions matched to the BRD and PRD by their words
// (user, 2026-12-09). Fake data only.
import { describe, it, expect } from 'vitest'
import { requirementDoc, words, bestPassage, requirementLinks, MIN_SHARED } from '../requirementMatch.js'

const BRD = [
  'Purpose. This document sets out what the business needs from the new planning tool.',
  'BR-3 Planners must rebuild the weekly press schedule in minutes after a machine breakdown, instead of by hand in spreadsheets.',
  'BR-7 Customers receive a confirmed ship date for every order.',
]
const PRD = [
  'FR 12 The scheduler shows live machine status from every plant on one dashboard for supervisors.',
  'Out of scope: payroll.',
]

describe('requirementDoc', () => {
  it('knows a BRD and a PRD from the file name', () => {
    expect(requirementDoc('03_BRD.docx')).toBe('BRD')
    expect(requirementDoc('Harbour Business Requirements v2.pdf')).toBe('BRD')
    expect(requirementDoc('04_PRD.docx')).toBe('PRD')
    expect(requirementDoc('product-requirements.md')).toBe('PRD')
    expect(requirementDoc('05_Workflow_and_Operational_Data.docx')).toBeNull()
    expect(requirementDoc('birds.txt')).toBeNull()
  })
})

describe('words', () => {
  it('drops short and common words and meets plurals and -ing forms', () => {
    expect([...words('The schedules are scheduling late shipments')]).toEqual(['schedul', 'lat', 'shipment'])
    expect(words('a shipment').has('shipment')).toBe(true)
    expect(words('the and with').size).toBe(0)
  })
})

describe('bestPassage', () => {
  it('finds the passage sharing the most words, with its requirement number', () => {
    const m = bestPassage('Manual schedule rebuilds: planners rebuild the weekly schedule by hand in spreadsheets after breakdowns', BRD)
    expect(m.n).toBe(1)
    expect(m.ref).toBe('BR-3')
    expect(m.shared.length).toBeGreaterThanOrEqual(MIN_SHARED)
  })
  it('gives nothing when too few words are shared', () => {
    expect(bestPassage('Scrap rates are high', BRD)).toBeNull()
    expect(bestPassage('Hi', BRD)).toBeNull()
  })
})

describe('requirementLinks', () => {
  it('links a solution to each document it matches, BRD first, with "FR 12" as FR-12', () => {
    const solution = { title: 'Scheduling and visibility platform', pitch: 'Live machine status for supervisors on one dashboard; planners rebuild the weekly schedule in minutes.' }
    const links = requirementLinks(solution, [{ doc: 'PRD', id: 'at_2', name: '04_PRD.docx', passages: PRD }, { doc: 'BRD', id: 'at_1', name: '03_BRD.docx', passages: BRD }])
    expect(links.map((l) => [l.doc, l.ref, l.n])).toEqual([['BRD', 'BR-3', 1], ['PRD', 'FR-12', 0]])
  })
})
