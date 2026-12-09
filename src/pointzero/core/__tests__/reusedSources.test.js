// Sources from other projects offered for review, and a client document that
// disputes a validated hypothesis (user, 2026-12-08). Fake projects only.
import { describe, it, expect } from 'vitest'
import { offeredSources, acceptSource, dismissSource, removeReused, acceptedSources, unitsOf, differsFrom, ageText, keywordsOf } from '../reusedSources.js'
import { applyCheck, checkable, checkMessages } from '../conflictCheck.js'
import { openConflicts, sourceConflict, hypothesisConflict } from '../conflicts.js'
import { addHypothesis, setStatus, registerFacts } from '../hypotheses.js'
import { checkedFacts } from '../clientIdea.js'

const AT = '2026-12-08T10:00:00.000Z'
const NOW = new Date(AT)
const withChecked = (item, statement, { status = 'validated', at = AT, note = 'Checked with 9 patients.', basis } = {}) => {
  const r = addHypothesis(item, { statement, type: 'user', ...(basis ? { basis } : {}) }, { at })
  return { item: setStatus(r.item, r.hypothesis.id, status, { by: 'you', at, note }), id: r.hypothesis.id }
}
const here = () => ({
  id: 'here', projectMode: 'client_discovery', title: 'Northwind: refills', anonymize: { enabled: false }, hypotheses: [],
  clientProfile: { industry: 'Retail pharmacy', problemYours: 'Patients phone pharmacies about repeat prescription refills because they cannot see when a refill is ready.', volume: '' },
  knownUnknown: {},
})
const other = (id, title, statement, opts) => withChecked({ id, projectMode: 'client_discovery', title, anonymize: { enabled: false }, hypotheses: [], clientProfile: { industry: 'Pharmacy' } }, statement, opts).item

describe('sources from other projects', () => {
  it('offers a checked hypothesis from another project that shares keywords, never this project or an unrelated one', () => {
    const items = [
      here(),
      other('p1', 'Bayview: refills', 'Pharmacy patients phone about repeat prescription refills when they cannot see the status.', { note: '41% of patients said not knowing when a prescription is ready is their main frustration.' }),
      other('p2', 'Harbour gym: churn', 'Gym members cancel in January after the first month.'),
    ]
    const offers = offeredSources(here(), items, { now: NOW })
    expect(offers.map((o) => o.projectId)).toEqual(['p1'])
    expect(offers[0]).toMatchObject({ statusLabel: 'Validated', projectTitle: 'Bayview: refills', clientWork: true, stale: false })
    expect(offers[0].quote).toMatch(/^41% of patients/)
    expect(offers[0].shared.length).toBeGreaterThanOrEqual(3)
  })

  it('says when it is past the 24-month limit', () => {
    const old = other('p3', 'Corner Chemist', 'Pharmacy patients phone about repeat prescription refills often.', { at: '2024-03-02T10:00:00.000Z' })
    const [o] = offeredSources(here(), [old], { now: NOW })
    expect(o.ageMonths).toBe(33)
    expect(o.stale).toBe(true)
    expect(ageText(o.ageMonths)).toBe('33 months old, past your 24-month limit')
  })

  it('accepting copies it (the original is untouched); not relevant stops offering it', () => {
    const p1 = other('p1', 'Bayview', 'Pharmacy patients phone about repeat prescription refills.')
    const [o] = offeredSources(here(), [p1], { now: NOW })
    const { item, conflict } = acceptSource(here(), o, { at: AT })
    expect(conflict).toBeNull()
    expect(acceptedSources(item)[0]).toMatchObject({ key: o.key, from: { projectId: 'p1', projectTitle: 'Bayview' } })
    expect(offeredSources(item, [p1], { now: NOW })).toEqual([])
    expect(p1.reusedSources).toBeUndefined()
    expect(offeredSources(dismissSource(here(), o, { at: AT }), [p1], { now: NOW })).toEqual([])
  })

  it('a figure that counts the same thing and differs is flagged when accepted; removing it drops the conflict', () => {
    expect([...unitsOf('Independent pharmacies average 600 refill enquiries a week.')]).toEqual(['refill', 'enquiry'])
    const h = { ...here(), clientProfile: { ...here().clientProfile, size: '14 stores', problemClient: '1,000 to 1,100 refill enquiries a week' }, knownUnknown: { problemClient: { state: 'known-client', source: 'From "Store-operations-review.docx"' } } }
    expect(differsFrom(h, '14 pharmacies')).toBeNull()                        // stores vs pharmacies: not the same thing
    const d = differsFrom(h, 'Independent pharmacies average 600 refill enquiries a week.')
    expect(d).toMatchObject({ value: '1,000 to 1,100 refill enquiries a week', file: 'Store-operations-review.docx' })
    const p = other('p3', 'Corner Chemist', 'Pharmacy patients phone about repeat prescription refills.', { note: 'Independent pharmacies average 600 refill enquiries a week.' })
    const [o] = offeredSources(h, [p], { now: NOW })
    expect(o.differs).toBeTruthy()
    const { item, conflict } = acceptSource(h, o, { at: AT })
    expect(conflict.kind).toBe('source')
    expect(sourceConflict(item, o.key)).toBeTruthy()
    expect(openConflicts(removeReused(item, o.key))).toHaveLength(0)
  })

  it('common words are not keywords', () => {
    expect([...keywordsOf('The client wants their customers to see it')]).toEqual(['see'])
  })
})

describe('a client document that disputes a validated hypothesis', () => {
  const setup = () => withChecked(here(), 'We believe that most refill calls ask whether the prescription is ready.', { note: '7 of 9 interviewees' })
  const FILE = { id: 'f1', name: 'Store-operations-review.docx', text: 'October call logs. Most refill calls are about whether an item is in stock, not about timing. Staff answer most calls.' }

  it('asks only about checked hypotheses, with the file as data', () => {
    const { item } = setup()
    expect(checkable(item)).toHaveLength(1)
    const m = checkMessages(item, FILE)
    expect(m[1].content).toMatch(/<data>[\s\S]*H-01: We believe[\s\S]*Store-operations-review\.docx[\s\S]*<\/data>/)
  })

  it('flags it only when the quote is in the file word for word', () => {
    const { item, id } = setup()
    const invented = applyCheck(item, FILE, '{"conflicts":[{"id":"H-01","quote":"Nobody asks whether it is ready."}]}', { at: AT })
    expect(invented.added).toHaveLength(0)
    const wrongId = applyCheck(item, FILE, '{"conflicts":[{"id":"H-09","quote":"Most refill calls are about whether an item is in stock, not about timing."}]}', { at: AT })
    expect(wrongId.added).toHaveLength(0)
    const real = applyCheck(item, FILE, 'Sure: {"conflicts":[{"id":"h-01","quote":"“Most refill calls are about whether an item is in stock, not about timing.”"}]}', { at: AT })
    expect(real.added).toHaveLength(1)
    expect(hypothesisConflict(real.item, id).sides.map((s) => s.label)).toEqual(['Why it is Validated', 'Store-operations-review.docx'])
    expect(applyCheck(real.item, FILE, '{"conflicts":[]}').added).toHaveLength(0)
    expect(checkable(real.item)).toHaveLength(0)                              // not asked again while disputed
  })

  it('is left out of what the model is told as checked, and named as disputed in the register', () => {
    const { item } = setup()
    const real = applyCheck(item, FILE, '{"conflicts":[{"id":"H-01","quote":"Most refill calls are about whether an item is in stock, not about timing."}]}', { at: AT }).item
    expect(checkedFacts(item)).toMatch(/\[Validated\] We believe/)
    const told = checkedFacts(real)
    expect(told).not.toMatch(/\[Validated\] We believe/)
    expect(told).toMatch(/1 more is disputed by a client document/)
    expect(registerFacts(real)).toMatch(/Validated, disputed by a client document: do not rely on it/)
  })
})
