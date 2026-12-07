// Personas and phase 4, CX and UX research (Client Discovery update §3.3,
// §3.4, CD-8 to CD-10; D4 answers 2026-12-02): what the model may and may not
// write, drafts that count for nothing until accepted, a persona taking its
// journey with it, the emotion line and pain point map from accepted cells
// only, and the research plan computed by code.
import { describe, it, expect } from 'vitest'
import {
  addEntry, removeEntry, acceptEntry, moveEntry, entries, findEntry, parseSection, addSectionDrafts, draftContext, sectionMessages,
  pendingByPhase, labelOf, COVER_NOTE, EMPATHY, entryFacts,
} from '../discovery.js'
import { addHypothesis } from '../hypotheses.js'
import { journeyFor, emotionCurve, painMap, researchSummary, personasWithJourney } from '../journeys.js'
import { researchPlan, planMarkdown, methodFor } from '../researchPlan.js'
import { METHODS, effortFor } from '../researchMethods.js'

const base = (extra = {}) => ({
  id: 'c1', projectMode: 'client_discovery', title: 'Northwind: refills',
  clientProfile: { clientName: 'Northwind', problemYours: 'Northwind patients phone about repeat prescriptions.' },
  knownUnknown: {}, anonymize: { enabled: false, alias: '' }, hypotheses: [], ...extra,
})
const add = (item, section, fields) => addEntry(item, section, fields).item
const last = (item, section) => entries(item, section).at(-1)

/** A project with an accepted user intent and one persona linked to it. */
function withPersona() {
  let it = add(base(), 'intents', { kind: 'user', text: 'know when my refill is ready' })
  const u = last(it, 'intents')
  it = add(it, 'personas', { text: 'Shift worker on repeat medication', intentIds: [u.id], goals: 'Collect a refill on a break' })
  return { it, u, p: last(it, 'personas') }
}
/** The persona's journey: two accepted stages with an emotions cell and a pain cell each. */
function withJourney() {
  let { it, p } = withPersona()
  it = add(it, 'journeys', { kind: 'stage', personaId: p.id, text: 'Asks for a refill' })
  const s1 = last(it, 'journeys')
  it = add(it, 'journeys', { kind: 'stage', personaId: p.id, text: 'Collects it' })
  const s2 = last(it, 'journeys')
  it = add(it, 'journeys', { kind: 'cell', stageId: s1.id, lane: 'emotions', text: 'Unsure it was received', emotion: '2' })
  it = add(it, 'journeys', { kind: 'cell', stageId: s2.id, lane: 'emotions', text: 'Relieved', emotion: '4' })
  it = add(it, 'journeys', { kind: 'cell', stageId: s1.id, lane: 'pain', text: 'No confirmation', severity: 'medium' })
  it = add(it, 'journeys', { kind: 'cell', stageId: s2.id, lane: 'pain', text: 'Item out of stock on arrival', severity: 'critical' })
  it = add(it, 'journeys', { kind: 'cell', stageId: s2.id, lane: 'pain', text: 'Queue at the counter' })
  return { it, p, s1, s2 }
}

describe('personas (D4: phase 3, linked to user intents)', () => {
  it('links only to user intents, and is a hypothesis until you validate it', () => {
    let { it, u, p } = withPersona()
    it = add(it, 'intents', { kind: 'business', text: 'Fewer refill calls to the stores.' })
    const b = last(it, 'intents')
    it = add(it, 'personas', { text: 'Carer collecting for a parent', intentIds: [u.id, b.id, 'nope'] })
    expect(p.intentIds).toEqual([u.id])
    expect(last(it, 'personas').intentIds).toEqual([u.id])
    expect(labelOf(it, p).status).toBe('assumed')
  })

  it('a draft maps the intents the model saw (U1) to real ones, and waits for review', () => {
    const { it, u } = withPersona()
    const { context, refs } = draftContext(it, 'personas')
    expect(context).toMatch(/U1: I want to know when my refill is ready/)
    const raw = JSON.stringify({ personas: [{ who: 'Parent picking up for a child', goals: 'One trip', intents: ['U1', 'U9'] }] })
    const parsed = parseSection('personas', raw, { refs })
    expect(parsed.drafts[0]).toMatchObject({ kind: 'personas', intentIds: [u.id] })
    const { item, added } = addSectionDrafts(it, 'personas', parsed.drafts, { raw, model: 'm' })
    expect(added).toHaveLength(1)
    expect(pendingByPhase(item).users).toBe(1)
  })
  it('a drafted persona carries its empathy map, and the card lists the map apart from the other facts', () => {
    const { it } = withPersona()
    const { refs } = draftContext(it, 'personas')
    expect(sectionMessages('personas', { facts: 'x' })[0].content).toMatch(/"says":\["\.\.\.","\.\.\."\],"thinks":\[/)
    // In the persona's own voice: entries in the first person (user, 2026-12-05).
    expect(sectionMessages('personas', { facts: 'x' })[0].content).toMatch(/first person/)
    const listed = parseSection('personas', JSON.stringify({ personas: [{ who: 'Night-shift nurse', says: ['I just need to know it is ready before my shift.', 'Can you text me instead?'] }] }), { refs }).drafts[0]
    expect(listed.says).toBe('I just need to know it is ready before my shift.\nCan you text me instead?')
    const raw = JSON.stringify({ personas: [{ who: 'Carer collecting for a parent', goals: 'One trip', frustrations: 'No word when it is ready', behaviours: 'Phones first', says: 'Is it ready yet?', thinks: 'They have lost it again', feels: 'Anxious' }] })
    const d = parseSection('personas', raw, { refs }).drafts[0]
    expect(d).toMatchObject({ says: 'Is it ready yet?', thinks: 'They have lost it again', feels: 'Anxious' })
    expect(EMPATHY.map((q) => q.label)).toEqual(['Says', 'Thinks', 'Does', 'Feels', 'Pains', 'Gains'])
    expect(entryFacts('personas', { kind: 'personas', ...d, context: 'At work' }).map((f) => f.label)).toEqual(['Where and when'])
  })
})

describe('journey maps (CD-8)', () => {
  it('a drafted journey keeps its cells with their stage, never sets a severity, and reads the persona masked', () => {
    const { it, p } = withPersona()
    const masked = { ...it, anonymize: { enabled: true, alias: 'Client A' }, personas: it.personas.map((x) => ({ ...x, text: 'Northwind regular' })) }
    expect(draftContext(masked, 'journeys', { personaId: p.id }).context).not.toMatch(/Northwind/)
    const raw = JSON.stringify({ stages: [
      { stage: 'Asks for a refill', actions: 'Phones the store', emotion: 'Anxious about running out', feeling: 2, pain: 'Nobody answers', severity: 'critical' },
      { stage: 'Asks for a refill', actions: 'Duplicate' },
    ] })
    const parsed = parseSection('journeys', raw, { personaId: p.id })
    expect(parsed.drafts.filter((d) => d.kind === 'stage')).toHaveLength(1)
    expect(parsed.drafts.find((d) => d.lane === 'emotions')).toMatchObject({ emotion: '2' })
    expect(parsed.drafts.find((d) => d.lane === 'pain')).toMatchObject({ severity: '' })
    const { item } = addSectionDrafts(it, 'journeys', parsed.drafts, { raw, model: 'm' })
    const j = journeyFor(item, p.id)
    expect(j.stages).toHaveLength(1)
    expect(j.cells.every((c) => c.stageId === j.stages[0].id)).toBe(true)
    expect(pendingByPhase(item).research).toBe(j.stages.length + j.cells.length)
    // Drafts count for nothing: no emotion line, no pain points, no journey in the summary.
    expect(emotionCurve(item, p.id)).toEqual([])
    expect(painMap(item, p.id).total).toBe(0)
    expect(researchSummary(item).journeys).toBe(1)   // a persona with stages, even drafted
    expect(researchSummary(item).stages).toBe(0)
  })

  it('a detailed draft keeps up to three points per lane and one emotion per stage', () => {
    const { p } = withPersona()
    const raw = JSON.stringify({ stages: [{
      stage: 'Asks for a refill',
      actions: ['Phones the store during their lunch break to ask whether the refill is ready', 'Checks the pharmacy app for a status that never updates', 'Drives over after work hoping it is ready', 'A fourth one too many'],
      thoughts: ['Wonders whether the doctor sent the prescription at all', 'Wonders whether the doctor sent the prescription at all'],
      emotion: ['Anxious about running out before the weekend', 'Second emotion ignored'],
      feeling: 2,
      pain: [],
      opportunities: 'Send a text when the refill is ready to collect',
    }] })
    const d = parseSection('journeys', raw, { personaId: p.id }).drafts
    expect(d.filter((x) => x.lane === 'actions')).toHaveLength(3)
    expect(d.filter((x) => x.lane === 'thoughts')).toHaveLength(1)
    expect(d.filter((x) => x.lane === 'emotions')).toEqual([expect.objectContaining({ text: 'Anxious about running out before the weekend', emotion: '2' })])
    expect(d.filter((x) => x.lane === 'pain')).toHaveLength(0)
    expect(d.filter((x) => x.lane === 'opportunities')).toHaveLength(1)
  })

  it('you can add your own lane to a persona\'s journey; removing it takes its cells (user, 2026-12-06)', () => {
    let { it, p, s1 } = withJourney()
    it = add(it, 'journeys', { kind: 'lane', personaId: p.id, text: 'Systems they use', ask: 'Tools and screens.' })
    const lane = last(it, 'journeys')
    it = add(it, 'journeys', { kind: 'cell', stageId: s1.id, lane: 'custom:Systems they use', text: 'The pharmacy app' })
    const cell = last(it, 'journeys')
    expect(cell.lane).toBe('custom:Systems they use')                    // kept, not swapped for a standard lane
    const row = journeyFor(it, p.id).grid.at(-1)
    expect(row.lane).toMatchObject({ label: 'Systems they use', ask: 'Tools and screens.', entryId: lane.id })
    expect(row.cells[0].map((c) => c.id)).toEqual([cell.id])
    it = add(it, 'personas', { text: 'Carer' })
    expect(journeyFor(it, last(it, 'personas').id).grid.some((r) => r.lane.entryId)).toBe(false)   // only on its own persona's map
    it = removeEntry(it, 'journeys', lane.id)
    expect(findEntry(it, 'journeys', cell.id)).toBeFalsy()
    expect(journeyFor(it, p.id).grid.some((r) => r.lane.entryId)).toBe(false)
  })

  it('stages move among their persona\'s stages only', () => {
    let { it, p, s1, s2 } = withJourney()
    it = add(it, 'personas', { text: 'Carer' })
    const other = last(it, 'personas')
    it = add(it, 'journeys', { kind: 'stage', personaId: other.id, text: 'Calls for a parent' })
    it = moveEntry(it, 'journeys', s2.id, -1)
    expect(journeyFor(it, p.id).stages.map((s) => s.id)).toEqual([s2.id, s1.id])
    expect(moveEntry(it, 'journeys', s2.id, -1)).toBe(it)
    expect(journeyFor(it, other.id).stages).toHaveLength(1)
  })

  it('deleting a persona takes its journey with it; deleting a stage takes its cells', () => {
    const { it, p, s1, s2 } = withJourney()
    const noStage = removeEntry(it, 'journeys', s1.id)
    expect(entries(noStage, 'journeys').some((e) => e.stageId === s1.id)).toBe(false)
    expect(findEntry(noStage, 'journeys', s2.id)).toBeTruthy()
    const gone = removeEntry(it, 'personas', p.id)
    expect(entries(gone, 'journeys')).toEqual([])
    expect(personasWithJourney(gone)).toEqual([])
  })

  it('a pending draft under a deleted persona leaves the Review queue', () => {
    const { it, p } = withPersona()
    const parsed = parseSection('journeys', JSON.stringify({ stages: [{ stage: 'Orders online', actions: 'Uses the app' }] }), { personaId: p.id })
    const { item } = addSectionDrafts(it, 'journeys', parsed.drafts, { raw: 'x', model: 'm' })
    const open = (x) => (x.reviewItems ?? []).filter((r) => r.kind === 'discovery' && !r.resolution && !r.resolvedAt && r.status !== 'rejected' && r.state !== 'rejected')
    expect(open(item).length).toBeGreaterThan(0)
    const gone = removeEntry(item, 'personas', p.id)
    expect(pendingByPhase(gone).research).toBe(0)
    expect(open(gone).length).toBeLessThan(open(item).length)
  })

  it('the emotion line comes from accepted, rated cells, in words', () => {
    const { it, p, s1 } = withJourney()
    expect(emotionCurve(it, p.id).map((x) => [x.score, x.feeling])).toEqual([[2, 'Negative'], [4, 'Positive']])
    const { item } = addSectionDrafts(it, 'journeys', [{ kind: 'stage', ref: 'st0', text: 'Waits at home', personaId: p.id }], { raw: 'x', model: 'm' })
    expect(emotionCurve(item, p.id)).toHaveLength(2)
    const stage = journeyFor(item, p.id).stages.find(isDraft)
    const accepted = acceptEntry(item, 'journeys', stage.id)
    expect(emotionCurve(accepted, p.id).at(-1)).toMatchObject({ score: null, feeling: null })
    expect(s1).toBeTruthy()
  })

  it('the pain point map counts the severity you set, and never guesses one', () => {
    const { it, p, s2 } = withJourney()
    const m = painMap(it, p.id)
    expect(m.total).toBe(3)
    expect(m.unrated).toBe(1)
    expect(m.counts).toMatchObject({ critical: 1, medium: 1, high: 0, low: 0 })
    expect(m.hottest).toMatchObject({ stageId: s2.id, worst: 'critical' })
    expect(m.columns[1].pains.map((x) => x.severity || '')).toEqual(['critical', ''])
  })
})

const isDraft = (e) => e.review === 'pending'

describe('heuristic review (CD-9)', () => {
  it('each finding names one of the 10 heuristics; the model never sets a severity', () => {
    const it = base({ uxSource: { text: 'Northwind refill form returns home with no message.' } })
    expect(draftContext(it, 'heuristics').context).toMatch(/^Interface: Northwind refill form/)
    const masked = { ...it, anonymize: { enabled: true, alias: 'Client A' } }
    expect(draftContext(masked, 'heuristics').context).not.toMatch(/Northwind/)
    const raw = JSON.stringify({ findings: [
      { heuristic: 'Visibility of system status', issue: 'Nothing confirms the request was sent.', where: 'Refill form', severity: 'critical' },
      { heuristic: 'H5', issue: 'The date of birth field accepts any text.' },
      { heuristic: 'vibes', issue: 'It feels old fashioned to some users.' },
    ] })
    const { drafts } = parseSection('heuristics', raw)
    expect(drafts.map((d) => d.heuristic)).toEqual(['visibility', 'prevention'])
    expect(drafts.every((d) => d.severity === '')).toBe(true)
  })

  it('the prompt asks for JSON and passes the interface as CONTEXT, not as an instruction', () => {
    const msgs = sectionMessages('heuristics', { facts: 'F', context: 'Interface: x' })
    expect(msgs[0].content).toMatch(/JSON only/)
    expect(msgs[1].content).toMatch(/^<data>[\s\S]*CONTEXT:\nInterface: x[\s\S]*<\/data>$/)
  })
})

describe('research plan (CD-10)', () => {
  const withHyps = () => {
    let it = base()
    it = addHypothesis(it, { statement: 'We believe that patients phone because they cannot see the status.', type: 'user' }).item
    it = addHypothesis(it, { statement: 'We believe that staff spend an hour a day on refill calls.', type: 'operations' }).item
    it = addHypothesis(it, { statement: 'We believe that rivals already offer status tracking.', type: 'market' }).item
    return it
  }

  it('the model drafts questions linked to the hypotheses it saw (H1); nothing else', () => {
    const it = withHyps()
    const { context, refs } = draftContext(it, 'questions')
    expect(context).toMatch(/^H1 \[/)
    const raw = JSON.stringify({ questions: [{ question: 'How patients find out today that a refill is ready', for: ['H1', 'H7'], method: 'survey', sample: '500' }] })
    const { drafts } = parseSection('questions', raw, { refs })
    expect(drafts).toEqual([expect.objectContaining({ method: '', sample: '', hypothesisIds: [refs.H1] })])
  })

  it('the method is yours, else the type of the hypothesis it checks, else stakeholder interviews', () => {
    const it = withHyps()
    const [u, o] = it.hypotheses
    expect(methodFor(it, { method: 'survey', hypothesisIds: [u.id] })).toEqual({ method: 'survey', from: 'you' })
    expect(methodFor(it, { hypothesisIds: [o.id] })).toEqual({ method: 'contextual-inquiry', from: 'hypothesis' })
    expect(methodFor(it, { hypothesisIds: [] })).toEqual({ method: 'stakeholder-interviews', from: 'default' })
  })

  it('who to ask places a question before the hypothesis type does; the words are a fallback', () => {
    const it = withHyps()
    const [u] = it.hypotheses
    expect(methodFor(it, { audience: 'team', hypothesisIds: [u.id] })).toEqual({ method: 'stakeholder-interviews', from: 'audience' })
    expect(methodFor(it, { audience: 'you', method: 'survey' })).toEqual({ method: 'survey', from: 'you' })
    expect(methodFor(it, { text: 'How the client sponsor measures success', hypothesisIds: [u.id] })).toEqual({ method: 'stakeholder-interviews', from: 'wording' })
    expect(methodFor(it, { text: "How the client's customers learn a refill is ready" })).toEqual({ method: 'user-interviews', from: 'wording' })
    expect(methodFor(it, { text: 'What rivals already show their patients' })).toEqual({ method: 'desk-research', from: 'wording' })
    expect(methodFor(it, { text: 'How long a refill takes', hypothesisIds: [u.id] })).toEqual({ method: 'user-interviews', from: 'hypothesis' })
  })

  it('the model says who to ask; anything else is dropped', () => {
    const it = withHyps()
    const { refs } = draftContext(it, 'questions')
    const raw = JSON.stringify({ questions: [{ question: 'How the sponsor will judge success', ask: 'Team', for: ['H1'] }, { question: 'How patients learn a refill is ready', ask: 'everyone', for: [] }] })
    const { drafts } = parseSection('questions', raw, { refs })
    expect(drafts.map((d) => d.audience)).toEqual(['team', ''])
  })

  it('each row says who to ask: the stakeholder roles, the personas, or you', () => {
    let it = withHyps()
    it = add(it, 'stakeholders', { text: 'Head of pharmacy: owns refills', group: 'decision' })
    it = add(it, 'stakeholders', { text: 'The regulator', group: 'regulator' })
    it = add(it, 'questions', { text: 'How the sponsor will judge success', audience: 'team' })
    it = add(it, 'questions', { text: 'What rivals already show', audience: 'you' })
    const rows = researchPlan(it).rows
    expect(rows.find((r) => r.method === 'stakeholder-interviews').who).toBe("The client's team: Head of pharmacy.")
    expect(rows.find((r) => r.method === 'desk-research').who).toMatch(/^You, from public sources/)
    expect(planMarkdown(it, { at: '2026-12-06T00:00:00Z' })).toContain("- Who to ask: The client's team: Head of pharmacy.")
  })

  it('rows run desk research first, each starting when the one before is half done; uncovered hypotheses are listed', () => {
    let it = withHyps()
    const [u, , m] = it.hypotheses
    it = add(it, 'questions', { text: 'How patients find out a refill is ready', hypothesisIds: [u.id] })
    it = add(it, 'questions', { text: 'What rivals already show their patients', hypothesisIds: [m.id], sample: '5 rivals' })
    const plan = researchPlan(it)
    expect(plan.rows.map((r) => r.method)).toEqual(['desk-research', 'user-interviews'])
    const [desk, ui] = plan.rows
    expect(desk).toMatchObject({ startWeek: 1, sample: '5 rivals', sampleFrom: 'you', effortDays: effortFor('desk-research', 1) })
    expect(ui).toMatchObject({ startWeek: 1 + Math.max(1, Math.ceil(METHODS['desk-research'].weeks / 2)), sample: METHODS['user-interviews'].sample, sampleFrom: 'guidance' })
    expect(plan.totalWeeks).toBe(ui.endWeek)
    expect(plan.uncovered.map((h) => h.type)).toEqual(['operations'])
  })

  it('drafted questions are not in the plan until accepted', () => {
    const it = withHyps()
    const { item } = addSectionDrafts(it, 'questions', [{ kind: 'questions', text: 'How often do patients phone twice?', method: '', sample: '', hypothesisIds: [] }], { raw: 'x', model: 'm' })
    expect(researchPlan(item).rows).toEqual([])
    expect(pendingByPhase(item).research).toBe(1)
  })

  it('the Markdown is masked when Anonymize is on and says it holds hypotheses', () => {
    let it = withHyps()
    it = add(it, 'questions', { text: 'How Northwind patients learn a refill is ready', hypothesisIds: [it.hypotheses[0].id] })
    const md = planMarkdown({ ...it, anonymize: { enabled: true, alias: 'Client A' } }, { at: '2026-12-02T00:00:00Z' })
    expect(md).toContain(COVER_NOTE)
    expect(md).not.toMatch(/Northwind/)
    expect(md).toMatch(/## User interviews \(weeks 1–\d+, about [\d.]+ days\)/)
    expect(md).toMatch(/## Hypotheses no question checks yet/)
  })
})
