// Conflicting data is flagged (user, 2026-12-08; mockup approved:
// docs/pointzero/mockups/conflicts-and-reused-sources.html). Fake client and files.
import { describe, it, expect } from 'vitest'
import { figuresOf, figuresClash, apart, quoteIn, addConflict, resolveConflict, askAboutConflict, openConflicts, factConflict, conflictedFacts, disputedHypotheses, conflictTitle } from '../conflicts.js'
import { mergeFiles, sentenceWith, applyBrief } from '../briefFill.js'
import { addHypothesis, setStatus, register, confidenceOf, priorityOf, readiness, registerFacts } from '../hypotheses.js'
import { questionsOf } from '../questions.js'
import { clientFacts } from '../clientDiscovery.js'

const AT = '2026-12-08T10:00:00.000Z'
const BRIEF = 'Northwind runs 14 stores with about 220 staff. Most patients phone about refills.'
const REVIEW = 'The chain now has 22 stores across the region. Staff answer most calls.'
const client = (extra = {}) => ({ id: 'c1', projectMode: 'client_discovery', title: 'Northwind: refills', clientProfile: { problemYours: 'Patients phone about refills.' }, knownUnknown: {}, anonymize: { enabled: false }, hypotheses: [], ...extra })
const SIDES = [
  { label: 'brief.pdf', file: 'brief.pdf', value: '14 stores, about 220 staff', quote: 'Northwind runs 14 stores with about 220 staff.' },
  { label: 'review.docx', file: 'review.docx', value: '22 stores', quote: 'The chain now has 22 stores across the region.' },
]

describe('figures', () => {
  it('reads numbers, thousands and ranges', () => {
    expect(figuresOf('about 1,900 calls')).toEqual([[1900, 1900]])
    expect(figuresOf('1,000 to 1,100 a week')).toEqual([[1000, 1100]])
    expect(figuresOf('2.5k members')).toEqual([[2500, 2500]])
    expect(figuresOf('no figures here')).toEqual([])
  })

  it('calls a clash only when no figure is near another (10%)', () => {
    expect(figuresClash('About 1,900 calls a week', '1,000 to 1,100 calls a week')).toBe(true)
    expect(figuresClash('About 1,050 calls', '1,000 to 1,100 calls')).toBe(false)     // inside the range
    expect(figuresClash('14 stores', '15 stores')).toBe(false)                          // within 10%
    expect(figuresClash('Retail pharmacy', 'Independent pharmacy chain')).toBe(false)   // words are not judged by code
    expect(apart('About 1,900', '1,000 to 1,100')).toBe(45)
  })

  it('checks a quote word for word', () => {
    expect(quoteIn(BRIEF, '“Northwind runs 14 stores with about 220 staff”')).toBe(true)
    expect(quoteIn(BRIEF, 'Northwind runs 15 stores')).toBe(false)
    expect(quoteIn(BRIEF, 'Northwind')).toBe(false)                                     // too short to prove anything
  })
})

describe('two files that disagree', () => {
  it('each figure is quoted from its own file, by code', () => {
    expect(sentenceWith(BRIEF, '14 stores, about 220 staff')).toBe('Northwind runs 14 stores with about 220 staff.')
    expect(sentenceWith(REVIEW, '22 stores')).toBe('The chain now has 22 stores across the region.')
    expect(sentenceWith(BRIEF, 'no figure')).toBeNull()
  })

  it('a clash fills nothing and comes back as a conflict; agreeing files merge; long answers are not judged', () => {
    const r = mergeFiles([
      { name: 'brief.pdf', text: BRIEF, values: { size: '14 stores, about 220 staff', industry: 'Retail pharmacy', problemClient: 'Phones ring 40 times an hour.' }, problem: 'Patients phone.' },
      { name: 'review.docx', text: REVIEW, values: { size: '22 stores', industry: 'Retail pharmacy, 14 stores', problemClient: 'Staff lose 3 hours a day.' } },
    ])
    expect(r.values.industry).toBe('Retail pharmacy, 14 stores')
    expect(r.values.size).toBeUndefined()
    expect(r.values.problemClient).toBe('Phones ring 40 times an hour.; Staff lose 3 hours a day.')
    expect(r.conflicts).toHaveLength(1)
    expect(r.conflicts[0].key).toBe('size')
    expect(r.conflicts[0].sides.map((s) => s.quote)).toEqual([SIDES[0].quote, SIDES[1].quote])
    expect(r.problem).toBe('Patients phone.')
  })

  it('applying flags the fact, fills the rest, and the flagged fact is left out of what the model is told', () => {
    const { item, filled, flagged } = applyBrief(client(), { values: { industry: 'Retail pharmacy' }, problem: '', conflicts: [{ key: 'size', sides: SIDES }] }, ['brief.pdf', 'review.docx'], { at: AT })
    expect(filled).toEqual(['industry'])
    expect(flagged).toEqual(['size'])
    expect(factConflict(item, 'size')).toMatchObject({ kind: 'fact', found: 'code', state: 'open' })
    expect(item.clientProfile.size).toBeUndefined()
    expect(conflictedFacts(item).has('size')).toBe(true)
  })

  it('a new file that disagrees with a fact taken from another file flags it and keeps the fact', () => {
    const before = client({ clientProfile: { problemYours: 'x', size: '14 stores, about 220 staff' }, knownUnknown: { size: { state: 'known-client', source: 'From "brief.pdf" (read 2026-12-03)' } } })
    const { item, flagged } = applyBrief(before, { values: { size: '22 stores' }, problem: '' }, ['brief.pdf', 'review.docx'], { at: AT, texts: { 'brief.pdf': BRIEF, 'review.docx': REVIEW } })
    expect(flagged).toEqual(['size'])
    expect(item.clientProfile.size).toBe('14 stores, about 220 staff')
    expect(factConflict(item, 'size').sides[1].quote).toBe(SIDES[1].quote)
  })
})

describe('resolving', () => {
  const flaggedItem = () => addConflict(client(), { kind: 'fact', key: 'size', about: 'Size', sides: SIDES }, { at: AT }).item

  it('the same conflict is not added twice', () => {
    expect(addConflict(flaggedItem(), { kind: 'fact', key: 'size', sides: [...SIDES].reverse() }, { at: AT }).added).toBe(false)
  })

  it('choosing a side uses that value, From client with its file; the conflict is closed', () => {
    const it0 = flaggedItem()
    const { item, error } = resolveConflict(it0, openConflicts(it0)[0].id, 'side-1', { at: AT })
    expect(error).toBeNull()
    expect(item.clientProfile.size).toBe('22 stores')
    expect(item.knownUnknown.size).toMatchObject({ state: 'known-client' })
    expect(item.knownUnknown.size.source).toMatch(/review\.docx/)
    expect(openConflicts(item)).toHaveLength(0)
    expect(item.conflicts[0].resolution).toMatchObject({ choice: 'side-1', by: 'you' })
  })

  it('both are right needs a note on how they differ, and keeps both labelled', () => {
    const it0 = flaggedItem()
    const id = openConflicts(it0)[0].id
    expect(resolveConflict(it0, id, 'both').error).toMatch(/how the two differ/)
    const { item } = resolveConflict(it0, id, 'both', { note: 'The review counts the 8 stores opened this year.', at: AT })
    expect(item.clientProfile.size).toMatch(/14 stores.*brief\.pdf.*22 stores.*review\.docx.*opened this year/)
  })

  it('ask the client adds a linked clarification with both quotes; the conflict stays open', () => {
    const it0 = flaggedItem()
    const { item, question } = askAboutConflict(it0, openConflicts(it0)[0].id, { at: AT })
    expect(question).toMatchObject({ type: 'clarification', supportsIds: [{ kind: 'fact', key: 'size' }] })
    expect(question.text).toBe('Which figure is right for size?')
    expect(question.why).toMatch(/14 stores.*22 stores/)
    expect(questionsOf(item)).toHaveLength(1)
    expect(openConflicts(item)[0].asked.questionId).toBe(question.id)
  })
})

describe('a validated hypothesis a document disputes', () => {
  const withH = () => {
    const { item, hypothesis } = addHypothesis(client(), { statement: 'We believe that most refill calls ask whether the prescription is ready.', type: 'user' }, { at: AT })
    return { item: setStatus(item, hypothesis.id, 'validated', { by: 'you', at: AT, note: '7 of 9 interviewees' }), id: hypothesis.id }
  }
  const dispute = (item, id) => addConflict(item, { kind: 'hypothesis', key: id, about: 'H-01', found: 'agent', sides: [
    { label: 'Why it was validated', value: '7 of 9 interviewees' },
    { label: 'review.docx', file: 'review.docx', value: 'Mostly stock questions', quote: 'Most refill calls are about whether an item is in stock, not about timing.' },
  ] }, { at: AT }).item

  it('keeps its status, is listed as disputed, and is named in the registry', () => {
    const { item: i0, id } = withH()
    const item = dispute(i0, id)
    expect(register(item)[0].status).toBe('validated')
    expect(disputedHypotheses(item).has(id)).toBe(true)
    expect(conflictTitle(item, openConflicts(item)[0])).toBe('H-01 is disputed by review.docx')
  })

  it('keep it validated needs a reason and records it; changing its status quotes the document', () => {
    const { item: i0, id } = withH()
    const item = dispute(i0, id)
    const cid = openConflicts(item)[0].id
    expect(resolveConflict(item, cid, 'keep').error).toMatch(/why it stays validated/)
    const kept = resolveConflict(item, cid, 'keep', { note: 'The review predates the new ordering screen.', at: AT }).item
    expect(register(kept)[0].history.at(-1).change).toMatch(/Kept Validated despite a conflicting document: The review predates/)
    const changed = resolveConflict(item, cid, 'invalidated', { at: AT }).item
    expect(register(changed)[0].status).toBe('invalidated')
  })

  it('counts as Low confidence and open again while disputed, and as before once settled', () => {
    const { item: i0, id } = withH()
    const h0 = register(i0)[0]
    expect(confidenceOf(h0).level).toBe('High')
    expect(readiness(i0)).toMatchObject({ open: 0, resolved: 1, disputed: 0, byStatus: { validated: 1 } })

    const item = dispute(i0, id)
    const conf = confidenceOf(register(item)[0], undefined, true)
    expect(conf).toMatchObject({ level: 'Low', n: 1, disputed: true })
    expect(conf.reason).toMatch(/Disputed: a client document says otherwise.*\(High without it\)/)
    expect(priorityOf(register(item)[0], undefined, true).level).toBe('High')
    const r = readiness(item)
    expect(r).toMatchObject({ total: 1, open: 1, resolved: 0, disputed: 1, high: 1, byStatus: { validated: 0 } })
    expect(r.text).toMatch(/1 disputed by a client document$/)
    expect(registerFacts(item)).toMatch(/H-01 \[Validated, disputed by a client document: do not rely on it; User; confidence Low; priority High\]/)

    const kept = resolveConflict(item, openConflicts(item)[0].id, 'keep', { note: 'The review predates the new ordering screen.', at: AT }).item
    expect(readiness(kept)).toMatchObject({ open: 0, resolved: 1, disputed: 0, byStatus: { validated: 1 } })
  })
})

describe('left out while open', () => {
  it('a conflicted fact is not told to the model as known', () => {
    const item = addConflict(client({ clientProfile: { problemYours: 'x', size: '14 stores, about 220 staff' }, knownUnknown: { size: { state: 'known-client' } } }), { kind: 'fact', key: 'size', sides: SIDES }, { at: AT }).item
    const text = clientFacts(item)
    expect(text).not.toMatch(/220 staff/)
    expect(text).toMatch(/Size: in conflict, two sources disagree/)
  })
})
