// The hypothesis register, D2 (Client Discovery update §3.5; tests 2, 3, 4
// and 6 of §7): labels, code-computed confidence, priority and readiness,
// drafts pending review that add nothing, and only you validate.
import { describe, it, expect } from 'vitest'
import {
  addHypothesis, updateHypothesis, setStatus, removeHypothesis, acceptDraft, discardDraft, addDrafts, parseDrafts, draftMessages,
  confidenceOf, priorityOf, readiness, sortedRegister, register, isPending, STATUS, STATUS_ORDER, registerFacts, basisText, statusForBasis,
} from '../hypotheses.js'
import { pendingCount, queue } from '../review.js'
import { nextClientAction } from '../clientFlow.js'
import { addEntry } from '../discovery.js'

const NOW = new Date('2026-12-02T12:00:00Z')
const client = (extra = {}) => ({
  id: 'c', projectMode: 'client_discovery', title: 'Northwind: refills', problemStatement: 'Refills are slow.',
  clientProfile: { clientName: 'Northwind', problemYours: 'Patients keep phoning Northwind about refills.' }, knownUnknown: {},
  anonymize: { enabled: true, alias: '' }, hypotheses: [], reviewItems: [], ...extra,
})
const h = (fields) => ({ status: 'assumed', review: null, ...fields })

describe('labels (CD-5, test 2)', () => {
  it('every status has a word and an icon; an assumed one is called a Hypothesis', () => {
    for (const s of STATUS_ORDER) expect(STATUS[s].label && STATUS[s].icon).toBeTruthy()
    expect(STATUS.assumed.label).toBe('Hypothesis')
  })
  it('the starting status follows where it came from', () => {
    expect([statusForBasis('client'), statusForBasis('public'), statusForBasis('you'), statusForBasis('attachment')]).toEqual(['client-reported', 'sourced', 'assumed', 'assumed'])
  })
})

describe('confidence, computed by code (test 3)', () => {
  it('follows the evidence status', () => {
    expect(confidenceOf(h({ status: 'assumed' }), NOW).level).toBe('Low')
    expect(confidenceOf(h({ status: 'client-reported' }), NOW).level).toBe('Medium')
    expect(confidenceOf(h({ status: 'validated' }), NOW).level).toBe('High')
    expect(confidenceOf(h({ status: 'invalidated' }), NOW).level).toBe('Low')
  })
  it('a public source counts by its freshness, and an undated one is Low', () => {
    const src = (date) => h({ status: 'sourced', basis: { kind: 'public', source: { name: 'ONS', date } } })
    expect(confidenceOf(src('2026-06-01'), NOW)).toMatchObject({ level: 'Medium', reason: expect.stringMatching(/fresh/) })
    expect(confidenceOf(src('2023-01-01'), NOW)).toMatchObject({ level: 'Low', reason: expect.stringMatching(/ageing/) })
    expect(confidenceOf(src('2015-01-01'), NOW)).toMatchObject({ level: 'Low', reason: expect.stringMatching(/out of date/) })
    expect(confidenceOf(src(null), NOW)).toMatchObject({ level: 'Low', reason: expect.stringMatching(/no date/) })
  })
  it('a draft pending review adds no confidence, whatever it claims (test 4)', () => {
    const c = confidenceOf(h({ status: 'validated', review: 'pending' }), NOW)
    expect(c).toMatchObject({ level: 'Low', counted: false })
  })
})

describe('priority and readiness', () => {
  it('high risk and low confidence come first; an unset risk counts as Medium and says so', () => {
    expect(priorityOf(h({ risk: 'high' }), NOW)).toMatchObject({ score: 9, level: 'High' })
    expect(priorityOf(h({ risk: 'low', status: 'client-reported' }), NOW)).toMatchObject({ score: 2, level: 'Low' })
    expect(priorityOf(h({ risk: null }), NOW)).toMatchObject({ score: 6, level: 'High', riskSet: false, note: 'Risk not set; counted as Medium.' })
    expect(priorityOf(h({ risk: 'high', status: 'validated' }), NOW).level).toBe('Done')
  })
  it('readiness counts accepted hypotheses, high priority, and areas with none', () => {
    const item = client({ hypotheses: [
      h({ id: '1', type: 'business', risk: 'high' }), h({ id: '2', type: 'user', status: 'client-reported', risk: 'low' }),
      h({ id: '3', type: 'market', review: 'pending' }), h({ id: '4', type: 'ux', status: 'validated' }),
    ] })
    const r = readiness(item, NOW)
    expect(r).toMatchObject({ total: 3, open: 2, high: 1, pending: 1, resolved: 1 })
    expect(r.gaps.map((g) => g.value)).toEqual(['operations', 'stakeholder', 'market'])
    expect(r.text).toBe('Readiness to validate: 3 hypotheses, 1 high priority, 3 areas with no information')
  })
  it('drafts to review come first, then by priority', () => {
    const item = client({ hypotheses: [h({ id: 'low', risk: 'low', status: 'client-reported' }), h({ id: 'hi', risk: 'high' }), h({ id: 'd', review: 'pending' })] })
    expect(sortedRegister(item, NOW).map((x) => x.id)).toEqual(['d', 'hi', 'low'])
  })
})

describe('changing the register', () => {
  it('adds what you wrote, with its status from the basis and a history', () => {
    const { item, hypothesis } = addHypothesis(client(), { statement: 'We believe that pharmacists lose an hour a day to calls because there is no status page.', type: 'operations', basis: { kind: 'client' }, risk: 'high' })
    expect(hypothesis).toMatchObject({ origin: 'you', status: 'client-reported', risk: 'high', review: null })
    expect(register(item)).toHaveLength(1)
    const edited = updateHypothesis(item, hypothesis.id, { method: 'Ask the store managers.' })
    expect(register(edited)[0]).toMatchObject({ method: 'Ask the store managers.', history: [{ change: 'added' }, { change: 'edited', fields: ['method'] }] })
  })
  it('only you can validate or invalidate, never a pending draft (invariant 2)', () => {
    const { item, hypothesis } = addHypothesis(client(), { statement: 'We believe that the app is wanted by patients because they ask.', type: 'user' })
    expect(setStatus(item, hypothesis.id, 'validated', { by: 'copilot' })).toBe(item)
    const v = setStatus(item, hypothesis.id, 'validated', { by: 'you', note: 'The ops director confirmed it.' })
    expect(register(v)[0]).toMatchObject({ status: 'validated', outcome: 'The ops director confirmed it.' })
    expect(register(v)[0].history.at(-1)).toMatchObject({ change: 'status', from: 'assumed', to: 'validated', by: 'you' })
    const { item: d } = addDrafts(client(), [{ statement: 'We believe that staff are overloaded because calls spike.', type: 'operations', fields: [], files: [], method: '', changeIf: '' }])
    expect(setStatus(d, register(d)[0].id, 'validated', { by: 'you' })).toEqual(d)
  })
})

describe('model drafts and the review queue (CD-20)', () => {
  const raw = JSON.stringify({ hypotheses: [
    { statement: 'We believe that the client struggles with call volume because patients cannot see refill status.', type: 'Operations', basedOn: ['problemYours', 'nonsense'], files: [1, 7], howToCheck: 'Ask how many calls a day are about refills.', wouldChangeIf: 'Calls are about something else.' },
    { statement: 'We believe that the client struggles with call volume because patients cannot see refill status.', type: 'user' },
    { statement: 'short', type: 'user' },
    { statement: 'We believe that the market has apps that do this because chains have launched them.', type: 'UI/UX' },
  ] })
  const files = [{ attachmentId: 'at_1', name: 'brief.txt', n: 0, text: 'x' }]

  it('keeps only checked drafts: a known type, real fact keys and files, no repeats', () => {
    const { drafts } = parseDrafts(`Here you go: ${raw}`, { files })
    expect(drafts).toHaveLength(2)
    expect(drafts[0]).toMatchObject({ type: 'operations', fields: ['problemYours'], files: [{ id: 'at_1', name: 'brief.txt', n: 0 }], method: 'Ask how many calls a day are about refills.' })
    expect(drafts[1].type).toBe('ux')
    expect(parseDrafts('no json here').problem).toMatch(/expected form/)
    const echo = parseDrafts(JSON.stringify({ hypotheses: [{ statement: 'We believe that calls are mostly about refills.', type: 'operations', howToCheck: 'one question to ask the client, or one thing to look at', wouldChangeIf: '...' }] }))
    expect(echo.drafts[0]).toMatchObject({ method: '', changeIf: '' })   // an echo of the instructions is not an answer
  })

  it('drafts are Pending review, in the queue, kept with the raw output; accepting counts them', () => {
    const { drafts } = parseDrafts(raw, { files })
    const { item, added } = addDrafts(client(), drafts, { raw, model: 'gemma3:4b', at: '2026-12-02T10:00:00Z' })
    expect(added.every(isPending)).toBe(true)
    expect(added[0]).toMatchObject({ origin: 'model', model: 'gemma3:4b', status: 'assumed', basis: { kind: 'attachment' } })
    expect(pendingCount(item)).toBe(2)
    expect(queue(item)[0]).toMatchObject({ kind: 'hypothesis', entity: added[0].id, anchor: 'validate.hypothesis' })
    expect(item.hypothesisRuns[0]).toMatchObject({ count: 2, model: 'gemma3:4b', raw })
    expect(readiness(item, NOW).total).toBe(0)

    const ok = acceptDraft(item, added[0].id, { text: 'We believe that refill calls take two hours a day because there is no status page.' })
    expect(register(ok).find((x) => x.id === added[0].id)).toMatchObject({ review: 'accepted', editedByYou: true })
    expect(ok.reviewItems.find((r) => r.entity === added[0].id).state).toBe('edited')
    expect(readiness(ok, NOW).total).toBe(1)

    const gone = discardDraft(ok, added[1].id)
    expect(register(gone)).toHaveLength(1)
    expect(gone.reviewItems.find((r) => r.entity === added[1].id).state).toBe('rejected')
    expect(pendingCount(gone)).toBe(0)
  })

  it('a removed hypothesis that was pending leaves nothing pending', () => {
    const { item, added } = addDrafts(client(), parseDrafts(raw).drafts)
    expect(pendingCount(removeHypothesis(item, added[0].id))).toBe(1)
  })

  it('asks for JSON, with the facts, the files and what is already there, inside data', () => {
    const m = draftMessages({ facts: 'The problem: refills are slow.', files, existing: ['We believe X.'] })
    expect(m[0].content).toMatch(/JSON only/)
    expect(m[0].content).toMatch(/Never invent names, numbers, quotes or events/)
    expect(m[1].content).toMatch(/^<data>[\s\S]*FACTS:[\s\S]*\[F1\] brief\.txt[\s\S]*ALREADY IN THE REGISTER[\s\S]*<\/data>$/)
  })
})

describe('words for Agent .0 and the screen (test 6)', () => {
  it('Agent .0 reads the register labelled, with computed confidence, and masked', () => {
    const item = client({ hypotheses: [h({ id: '1', type: 'business', risk: 'high', statement: 'We believe Northwind loses patients to online pharmacies.' })] })
    const f = registerFacts(item, { now: NOW })
    expect(f).toMatch(/\[Hypothesis; Business; confidence Low; priority High\]/)
    expect(f).not.toMatch(/Northwind/)
    expect(registerFacts(client())).toBe('Hypothesis register: empty.')
  })
  it('says where it came from', () => {
    expect(basisText({ basis: { kind: 'public', source: { name: 'NHS digital report', date: '2026-03-01' } } })).toBe('NHS digital report, 2026-03-01')
    expect(basisText({ basis: { kind: 'model', fields: ['industry'], files: [{ name: 'brief.txt' }] } })).toBe("the model's inference from Define; facts: industry; file: brief.txt")
  })
})

describe('the next step (CD-2, D3)', () => {
  // A business model card and a linked business → user → UI intent chain.
  const discovered = (item) => {
    let it = addEntry(item, 'canvas', { block: 'value', text: 'Refills without a phone call.' }).item
    const b = addEntry(it, 'intents', { kind: 'business', text: 'Fewer refill calls.' }); it = b.item
    const u = addEntry(it, 'intents', { kind: 'user', text: 'see when my refill is ready', serves: [b.entry.id] }); it = u.item
    return addEntry(it, 'intents', { kind: 'ui', screen: 'Refill status', text: 'See the status of a refill', serves: [u.entry.id] }).item
  }
  it('problem, then the business model, intents, hypotheses, drafts to review, then the most useful fact', () => {
    expect(nextClientAction(client({ clientProfile: {} })).id).toBe('problem')
    expect(nextClientAction(client())).toMatchObject({ id: 'draft-business', phase: 'business', onScreen: 'business' })
    expect(nextClientAction(addEntry(client(), 'canvas', { block: 'value', text: 'Refills without a call.' }).item)).toMatchObject({ id: 'draft-intents', phase: 'research', part: 'intents', onScreen: 'research' })
    const lone = addEntry(addEntry(client(), 'canvas', { block: 'value', text: 'x' }).item, 'intents', { kind: 'business', text: 'Fewer refill calls.' }).item
    expect(nextClientAction(addHypothesis(lone, { statement: 'We believe that calls are mostly about refills.', type: 'operations' }).item)).toMatchObject({ id: 'gaps', label: 'Close 1 gap in the intent map' })
    const ready = discovered(client())
    expect(nextClientAction(ready)).toMatchObject({ id: 'draft', phase: 'validate', onScreen: 'validate' })
    const { item } = addDrafts(ready, parseDrafts(JSON.stringify({ hypotheses: [{ statement: 'We believe that calls are mostly about refills.', type: 'operations' }] })).drafts)
    expect(nextClientAction(item)).toMatchObject({ id: 'review-drafts', label: 'Review 1 drafted hypothesis' })
    const accepted = acceptDraft(item, register(item)[0].id)
    // D4: personas from the user intents, a journey for one, then research questions.
    expect(nextClientAction(accepted)).toMatchObject({ id: 'draft-personas', phase: 'research', part: 'personas', onScreen: 'research' })
    const { item: withP, entry: p } = addEntry(accepted, 'personas', { text: 'Shift worker on repeat medication' })
    expect(nextClientAction(withP)).toMatchObject({ id: 'draft-journey', phase: 'define', part: 'pains', onScreen: 'define' })
    const withJ = addEntry(withP, 'journeys', { kind: 'stage', personaId: p.id, text: 'Asks for a refill' }).item
    expect(nextClientAction(withJ)).toMatchObject({ id: 'draft-questions', phase: 'validate', part: 'plan' })
    const withQ = addEntry(withJ, 'questions', { text: 'How patients learn a refill is ready today' }).item
    expect(nextClientAction(withQ)).toMatchObject({ id: 'find', phase: 'frame' })
  })
})
