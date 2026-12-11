// Phases 2 and 3 of a client project (Client Discovery update §3.2, §3.3,
// CD-6, CD-7, CD-20; D3): entries labelled with where they came from, drafts
// that count for nothing until accepted, links to the register, the intent
// map's gaps (test 9), conflicts you mark, and the screen inventory (Q6).
import { describe, it, expect } from 'vitest'
import {
  addEntry, updateEntry, removeEntry, acceptEntry, discardEntry, moveEntry, labelOf, sendToRegister, linkHypothesis,
  markConflict, conflicts, intentMap, connectedTo, screenInventory, inventoryMarkdown, inventoryCsv, COVER_NOTE,
  businessSummary, pendingByPhase, parseSection, addSectionDrafts, sectionMessages, hypothesisWording, discoveryFacts, entries,
} from '../discovery.js'
import { setStatus, addHypothesis, acceptDraft } from '../hypotheses.js'
import { nextClientAction } from '../clientFlow.js'
import { pendingCount } from '../review.js'

const base = (extra = {}) => ({
  id: 'c1', projectMode: 'client_discovery', title: 'Northwind: refills',
  clientProfile: { clientName: 'Northwind', problemYours: 'Northwind patients phone about repeat prescriptions.' },
  knownUnknown: {}, anonymize: { enabled: false, alias: '' }, hypotheses: [], ...extra,
})
const add = (item, section, fields) => addEntry(item, section, fields).item
const last = (item, section) => entries(item, section).at(-1)

describe('entries and their labels (CD-5)', () => {
  it('an entry is labelled from where it came from', () => {
    let it1 = add(base(), 'canvas', { block: 'revenue', text: 'Most revenue comes from prescription fees.', basis: { kind: 'client' } })
    it1 = add(it1, 'stakeholders', { text: 'Store managers' })
    expect(labelOf(it1, entries(it1, 'canvas')[0]).status).toBe('client-reported')
    expect(labelOf(it1, entries(it1, 'stakeholders')[0]).status).toBe('assumed')
    expect(entries(it1, 'stakeholders')[0]).toMatchObject({ group: 'other', influence: 'medium', heard: 'no' })
  })

  it('you can change an entry\'s status, from Hypothesis to Validated and back; it is in the history', () => {
    let it1 = add(base(), 'stakeholders', { text: 'Store managers' })
    const id = last(it1, 'stakeholders').id
    it1 = updateEntry(it1, 'stakeholders', id, { status: 'validated' })
    expect(labelOf(it1, last(it1, 'stakeholders'))).toEqual({ status: 'validated', via: 'you' })
    expect(last(it1, 'stakeholders').history.at(-1)).toMatchObject({ change: 'status', to: 'validated', by: 'you' })
    it1 = updateEntry(it1, 'stakeholders', id, { status: 'assumed' })
    expect(last(it1, 'stakeholders').status).toBeUndefined()
    expect(labelOf(it1, last(it1, 'stakeholders')).status).toBe('assumed')
    expect(last(updateEntry(it1, 'stakeholders', id, { status: 'nonsense' }), 'stakeholders')).toBe(last(it1, 'stakeholders'))
  })

  it('a canvas card with an unknown block falls back to a real block; text is trimmed', () => {
    const e = last(add(base(), 'canvas', { block: 'nonsense', text: '  Patients value speed.  ' }), 'canvas')
    expect(e.block).toBe('value')
    expect(e.text).toBe('Patients value speed.')
  })

  it('sent to the register, an entry stays linked and takes the label of the checked hypothesis', () => {
    let it1 = add(base(), 'canvas', { block: 'value', text: 'Patients choose the pharmacy for its location.' })
    const id = last(it1, 'canvas').id
    const r = sendToRegister(it1, 'canvas', id, { statement: hypothesisWording('canvas', last(it1, 'canvas')), type: 'business' })
    it1 = r.item
    expect(last(it1, 'canvas').hypothesisIds).toEqual([r.hypothesis.id])
    expect(labelOf(it1, last(it1, 'canvas'))).toEqual({ status: 'assumed', via: 'register' })
    it1 = setStatus(it1, r.hypothesis.id, 'validated', { by: 'you', note: 'Confirmed by the director.' })
    expect(labelOf(it1, last(it1, 'canvas'))).toEqual({ status: 'validated', via: 'register' })
  })

  it('an edit to a model draft marks it edited by you; moving steps reorders them', () => {
    let it1 = addSectionDrafts(base(), 'operations', [{ kind: 'operations', text: 'Request comes in', who: '', systems: '', bottleneck: '', fields: [] }, { kind: 'operations', text: 'Pharmacist checks it', who: '', systems: '', bottleneck: '', fields: [] }]).item
    const [a, b] = entries(it1, 'operations')
    it1 = acceptEntry(it1, 'operations', a.id)
    it1 = updateEntry(it1, 'operations', a.id, { text: 'Patient asks for a refill' })
    expect(entries(it1, 'operations')[0]).toMatchObject({ text: 'Patient asks for a refill', editedByYou: true })
    it1 = moveEntry(it1, 'operations', b.id, -1)
    expect(entries(it1, 'operations').map((e) => e.id)).toEqual([b.id, a.id])
  })
})

describe('model drafts (CD-20)', () => {
  it('drafts are Pending review, in Review, and count for nothing until accepted', () => {
    let it1 = addSectionDrafts(base(), 'stakeholders', [{ kind: 'stakeholders', text: 'Pharmacists', group: 'operator', goals: '', concerns: '', influence: 'high', heard: 'no', fields: [] }], { raw: '{"x":1}', model: 'm' }).item
    expect(pendingCount(it1)).toBe(1)
    expect(businessSummary(it1)).toMatchObject({ stakeholders: 0, pending: 1 })
    expect(pendingByPhase(it1).business).toBe(1)
    expect(it1.discoveryRuns[0]).toMatchObject({ section: 'stakeholders', raw: '{"x":1}', count: 1 })
    const id = entries(it1, 'stakeholders')[0].id
    it1 = acceptEntry(it1, 'stakeholders', id)
    expect(pendingCount(it1)).toBe(0)
    expect(businessSummary(it1)).toMatchObject({ stakeholders: 1, pending: 0, notHeard: [expect.objectContaining({ text: 'Pharmacists' })] })
  })

  it('rejecting a draft removes it and marks its review item rejected', () => {
    let it1 = addSectionDrafts(base(), 'canvas', [{ kind: 'canvas', block: 'costs', text: 'Staff time is the largest cost.', fields: [] }]).item
    it1 = discardEntry(it1, 'canvas', entries(it1, 'canvas')[0].id)
    expect(entries(it1, 'canvas')).toEqual([])
    expect(it1.reviewItems[0].state).toBe('rejected')
  })

  it('parses each section, dropping placeholders, repeats and unknown links', () => {
    const canvas = parseSection('canvas', '{"cards":[{"block":"Customer Segments","text":"Patients on repeat medication","basedOn":["industry","nope"]},{"block":"value","text":"..."},{"block":"x","text":"Something"}]}', { existing: [] })
    expect(canvas.drafts).toEqual([{ kind: 'canvas', block: 'segments', text: 'Patients on repeat medication', fields: ['industry'], files: [] }])
    const ops = parseSection('operations', '{"steps":[{"step":"Request comes in","who":"the role that does it","bottleneck":""},{"step":"Request comes in"}]}', {})
    expect(ops.drafts).toHaveLength(1)
    expect(ops.drafts[0].who).toBe('')
    const people = parseSection('stakeholders', '{"stakeholders":[{"who":"Regulator","group":"Regulator","influence":"HIGH"}]}', { existing: ['regulator'] })
    expect(people.drafts).toEqual([])
    const intents = parseSection('intents', JSON.stringify({
      business: [{ id: 'B1', intent: 'Cut refill calls', why: 'Staff time' }],
      user: [{ id: 'U1', segment: 'Patients', want: 'I want to know when it is ready', serves: ['B1', 'B9'] }],
      ui: [{ id: 'S1', screen: 'Status page', mustLet: 'see each item is ready', serves: ['U1'] }],
      conflicts: [{ a: 'B1', b: 'U1', note: 'Fewer calls versus patients wanting to talk' }, { a: 'B1', b: 'X', note: 'bad' }],
    }))
    expect(intents.drafts.map((d) => d.kind)).toEqual(['business', 'user', 'ui', 'conflict'])
    expect(intents.drafts[1]).toMatchObject({ text: 'know when it is ready', serves: ['B1'] })
    expect(parseSection('canvas', 'not json').problem).toMatch(/expected form/)
  })

  it('drafted intents keep their links as ids, and a suggested conflict is pending', () => {
    const { drafts } = parseSection('intents', JSON.stringify({
      business: [{ id: 'B1', intent: 'Cut refill calls' }], user: [{ id: 'U1', want: 'know when it is ready', serves: ['B1'] }],
      ui: [], conflicts: [{ a: 'B1', b: 'U1', note: 'Pull against each other' }],
    }))
    const it1 = addSectionDrafts(base(), 'intents', drafts).item
    const [b, u, c] = entries(it1, 'intents')
    expect(u.serves).toEqual([b.id])
    expect(c).toMatchObject({ kind: 'conflict', a: b.id, b: u.id, review: 'pending' })
    expect(conflicts(it1)).toEqual([])                 // pending: not counted
    expect(intentMap(it1).counts.intents).toBe(0)      // drafts are not on the map
  })

  it('the prompt is masked by the caller and asks for JSON with the facts as data', () => {
    const [sys, user] = sectionMessages('stakeholders', { facts: 'Problem: the client has refill calls', existing: ['Pharmacists'] })
    expect(sys.content).toMatch(/JSON only/)
    expect(sys.content).toMatch(/never a person's name/)
    expect(user.content).toMatch(/^<data>/)
    expect(user.content).toMatch(/do not repeat/)
  })
})

describe('the intent map (CD-7, test 9)', () => {
  function chain() {
    let it1 = add(base(), 'intents', { kind: 'business', text: 'Cut refill calls in half' })
    const b = last(it1, 'intents').id
    it1 = add(it1, 'intents', { kind: 'user', text: 'know when my prescription is ready', segment: 'Patients', serves: [b] })
    const u = last(it1, 'intents').id
    it1 = add(it1, 'intents', { kind: 'ui', screen: 'Status page', text: 'see whether each item is ready', serves: [u] })
    return { it1, b, u, s: last(it1, 'intents').id }
  }

  it('a linked chain has no gaps, only untested intents', () => {
    const m = intentMap(chain().it1)
    expect(m.counts).toEqual({ intents: 3, gaps: 0, untested: 3, conflicts: 0 })
    expect(m.edges.filter((e) => e.kind === 'serves')).toHaveLength(2)
  })

  it('detects every kind of unlinked intent', () => {
    let { it1 } = chain()
    it1 = add(it1, 'intents', { kind: 'business', text: 'Grow online orders' })
    it1 = add(it1, 'intents', { kind: 'user', text: 'order without visiting' })
    it1 = add(it1, 'intents', { kind: 'ui', screen: 'Basket', text: 'pay for an order' })
    const texts = intentMap(it1).gaps.filter((g) => g.severity === 'gap').map((g) => g.text)
    expect(texts).toEqual([
      'No user intent serves this business intent.',
      'This user intent serves no business intent.',
      'No screen or step lets users do this.',
      'This UI intent serves no user intent.',
    ])
  })

  it('an intent tested by an accepted hypothesis is no longer untested', () => {
    let { it1, s } = chain()
    const h = addHypothesis(it1, { statement: 'We believe the status page would cut calls.', type: 'ux' })
    it1 = linkHypothesis(h.item, 'intents', s, h.hypothesis.id)
    const m = intentMap(it1)
    expect(m.gaps.some((g) => g.intentId === s)).toBe(false)
    expect(m.hypotheses.map((x) => x.id)).toEqual([h.hypothesis.id])
    expect(connectedTo(m, s)).toEqual(new Set([s, h.hypothesis.id, m.user[0].id, m.business[0].id]))
  })

  it('a card traces its own line, not the screens beside it', () => {
    let { it1, b, u, s } = chain()
    it1 = add(it1, 'intents', { kind: 'ui', screen: 'Reminders', text: 'get a text when it is ready', serves: [u] })
    const s2 = last(it1, 'intents').id
    const m = intentMap(it1)
    expect(connectedTo(m, s)).toEqual(new Set([s, u, b]))
    expect(connectedTo(m, u)).toEqual(new Set([u, b, s, s2]))
    expect(connectedTo(m, b)).toEqual(new Set([b, u, s, s2]))
  })

  it('a pending hypothesis does not count as testing an intent', () => {
    let { it1, s } = chain()
    it1 = { ...it1, hypotheses: [{ id: 'hp', statement: 'Draft', type: 'ux', status: 'assumed', review: 'pending' }] }
    it1 = linkHypothesis(it1, 'intents', s, 'hp')
    expect(intentMap(it1).gaps.some((g) => g.intentId === s && g.severity === 'untested')).toBe(true)
    it1 = acceptDraft(it1, 'hp')
    expect(intentMap(it1).gaps.some((g) => g.intentId === s)).toBe(false)
  })

  it('you mark conflicts; a pair is marked once; deleting an intent removes its links and conflicts', () => {
    let { it1, b, u, s } = chain()
    it1 = markConflict(it1, b, u, 'Fewer calls, but patients want reassurance').item
    expect(markConflict(it1, u, b, 'again').entry).toBeNull()
    expect(intentMap(it1).counts.conflicts).toBe(1)
    it1 = removeEntry(it1, 'intents', u)
    expect(conflicts(it1)).toEqual([])
    expect(entries(it1, 'intents').find((e) => e.id === s).serves).toEqual([])
  })

  it('a UI intent cannot serve another UI intent', () => {
    const { it1, s } = chain()
    const e = addEntry(it1, 'intents', { kind: 'ui', screen: 'Home', text: 'find the status page', serves: [s] }).entry
    expect(e.serves).toEqual([])
  })
})

describe('the screen inventory (Q6)', () => {
  function project(extra) {
    let it1 = add(base(extra), 'intents', { kind: 'business', text: 'Cut Northwind refill calls' })
    const b = last(it1, 'intents').id
    it1 = add(it1, 'intents', { kind: 'user', text: 'know when it is ready', segment: 'Patients', serves: [b] })
    const u = last(it1, 'intents').id
    it1 = add(it1, 'intents', { kind: 'ui', screen: 'Status page', text: 'see "ready", item by item', communicate: '=SUM(1)', serves: [u] })
    return it1
  }

  it('one row per UI intent, with the user and business intents it serves (through the user intent)', () => {
    const [row] = screenInventory(project())
    expect(row).toMatchObject({ screen: 'Status page', userIntents: ['Patients: know when it is ready'], businessIntents: ['Cut Northwind refill calls'], label: 'Hypothesis' })
  })

  it('shows one row per screen and job when two draft runs gave the same UI intent (user, 2026-12-06)', () => {
    let it1 = project()
    it1 = add(it1, 'intents', { kind: 'user', text: 'see the history', segment: 'Care agents' })
    const u2 = last(it1, 'intents').id
    it1 = add(it1, 'intents', { kind: 'ui', screen: 'status page', text: 'See "ready", item by item.', serves: [u2] })
    const rows = screenInventory(it1)
    expect(rows).toHaveLength(1)
    expect(rows[0].userIntents).toEqual(['Patients: know when it is ready', 'Care agents: see the history'])
  })

  it('a second draft run does not repeat an intent worded with different punctuation or case', () => {
    const text = JSON.stringify({ ui: [{ screen: 'Status page', mustLet: 'See "ready", item by item.' }] })
    expect(parseSection('intents', text, { existing: [] }).drafts).toHaveLength(1)        // new: kept
    const { drafts } = parseSection('intents', text, { existing: ['Status page: see "ready", item by item'] })
    expect(drafts).toHaveLength(0)                                                       // a repeat: dropped
  })

  it('exports carry the cover note, mask the client and keep a spreadsheet from running formulas', () => {
    const it1 = project({ anonymize: { enabled: true, alias: 'the client' } })
    const md = inventoryMarkdown(it1)
    expect(md).toContain(COVER_NOTE)
    expect(md).not.toMatch(/Northwind/)
    expect(md).toContain('Cut the client refill calls')
    const csv = inventoryCsv(it1)
    expect(csv.split('\r\n')[0]).toBe(COVER_NOTE)
    expect(csv).not.toMatch(/Northwind/)
    expect(csv).toContain("'=SUM(1)")
    expect(csv).toContain('"see ""ready"", item by item"')
  })
})

describe('the next step and .0 (CD-2, CD-18)', () => {
  it('walks the phases: business model, intents, hypotheses, then gaps', () => {
    let it1 = base()
    expect(nextClientAction(it1)).toMatchObject({ id: 'draft-business', phase: 'business', onScreen: 'business' })
    it1 = add(it1, 'canvas', { block: 'value', text: 'Patients value speed.' })
    expect(nextClientAction(it1)).toMatchObject({ id: 'draft-intents', phase: 'research', part: 'intents' })
    it1 = add(it1, 'intents', { kind: 'business', text: 'Cut refill calls' })
    expect(nextClientAction(it1)).toMatchObject({ id: 'draft', phase: 'validate' })
    it1 = addHypothesis(it1, { statement: 'We believe that patients phone because they cannot see the status.' }).item
    expect(nextClientAction(it1)).toMatchObject({ id: 'gaps', label: 'Close 1 gap in the intent map' })
  })

  it('drafts waiting come first', () => {
    const it1 = addSectionDrafts(base(), 'canvas', [{ kind: 'canvas', block: 'value', text: 'Speed.', fields: [] }]).item
    expect(nextClientAction(it1)).toMatchObject({ id: 'review-business', label: 'Review 1 draft' })
  })

  it('.0 reads phases 2 and 3 labelled and masked', () => {
    let it1 = base({ anonymize: { enabled: true, alias: 'the client' } })
    it1 = add(it1, 'canvas', { block: 'revenue', text: 'Northwind earns most from fees.' })
    it1 = add(it1, 'stakeholders', { text: 'Store managers', influence: 'high' })
    const t = discoveryFacts(it1)
    expect(t).toMatch(/\[Hypothesis; Revenue streams\]/)
    expect(t).toMatch(/not heard from yet/)
    expect(t).not.toMatch(/Northwind/)
  })
})

describe('the 9-block Canvas and the Value Proposition Canvas (user, 2026-12-02)', () => {
  it('the Canvas has nine blocks in fill order, customer segments first and costs last', async () => {
    const { CANVAS } = await import('../discovery.js')
    expect(CANVAS.blocks.map((b) => b.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(CANVAS.blocks[0].key).toBe('segments')
    expect(CANVAS.blocks.find((b) => b.key === 'relationships')).toBeTruthy()
    expect(CANVAS.blocks.filter((b) => b.money).map((b) => b.key)).toEqual(['revenue', 'costs'])
  })

  it('costs and revenue are drafted only from the research; a figure only when its numbers are there', async () => {
    const { parseSection, statedFigure } = await import('../discovery.js')
    const source = 'Industry: retail pharmacy. Revenue: about £2.1m a year, 70% from NHS fees.'
    const answer = JSON.stringify({ cards: [
      { block: 'revenue', text: 'Most revenue comes from NHS fees', figure: '70%', basedOn: [] },
      { block: 'revenue', text: 'Shop sales bring in the rest', figure: '30%', basedOn: [] },
      { block: 'costs', text: 'Staff cost about £900k a year', figure: '', basedOn: ['industry'] },
      { block: 'costs', text: 'Rent is a big cost', figure: '', basedOn: ['industry'] },
      { block: 'segments', text: 'Patients on repeat medication', basedOn: [] },
    ] })
    const { drafts } = parseSection('canvas', answer, { source, known: ['industry'] })
    expect(drafts.map((d) => [d.block, d.text, d.figure ?? ''])).toEqual([
      ['revenue', 'Most revenue comes from NHS fees', '70%'],   // the figure is in the research
      ['costs', 'Rent is a big cost', ''],                       // backed by a filled fact, no number
      ['segments', 'Patients on repeat medication', ''],
    ])
    expect(statedFigure('£2.1m', source)).toBe('£2.1m')
    expect(statedFigure('£3m', source)).toBe('')
  })

  it('Value Proposition Canvas cards: drafted per block, typed by side, summed by code', async () => {
    const { parseSection, addSectionDrafts, addEntry, valueSummary, hypothesisTypeOf, hypothesisWording, pendingByPhase } = await import('../discovery.js')
    const { drafts } = parseSection('valueProp', JSON.stringify({ cards: [
      { block: 'Wants', text: 'To stop chasing the pharmacy' }, { block: 'substitutes', text: 'Phoning the store' }, { block: 'nope', text: 'Something' },
    ] }))
    expect(drafts.map((d) => d.block)).toEqual(['wants', 'substitutes'])
    let it1 = addSectionDrafts(base(), 'valueProp', drafts).item
    expect(pendingByPhase(it1).ideate).toBe(2)
    expect(valueSummary(it1).cards).toBe(0)
    it1 = addEntry(it1, 'valueProp', { block: 'benefits', text: 'Fewer wasted trips' }).item
    const s = valueSummary(it1)
    expect([s.cards, s.product, s.customer, s.pending]).toEqual([1, 1, 0, 2])
    expect(s.emptyBlocks.map((b) => b.key)).not.toContain('benefits')
    const card = it1.valueProposition.find((e) => e.block === 'benefits')
    expect(hypothesisTypeOf('valueProp', card)).toBe('business')
    expect(hypothesisTypeOf('valueProp', { block: 'fears' })).toBe('user')
    expect(hypothesisWording('valueProp', card)).toMatch(/value proposition: benefits/)
  })
})
