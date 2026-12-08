// Questions to ask (questions-to-ask/PLAN.md, approved 2026-12-08). Made-up
// data only: the Northgate Gyms practice client and its fixture.

import { describe, it, expect } from 'vitest'
import { questionsSample } from '../questionsSample.js'
import { practiceClient } from '../practiceClient.js'
import { register, hypothesisRefs, removeHypothesis, addHypothesis, refLabel, STATUS } from '../hypotheses.js'
import { accepted } from '../discovery.js'
import {
  questionsOf, findGaps, openGaps, gapCounts, resolveLink, linksOf, priorityOf, priorityOfLinks, evidenceOf, checkDrafts, refuseReason, projectText,
  addQuestion, validateQuestion, recordAnswer, effectPreview, answersFor, summary, filterQuestions, groupQuestions, meetingSheet, meetingMarkdown,
  reportLines, highOpenQuestions, compiledQuestions, compiledQuestionsMarkdown, questionsFacts, reuseResearchQuestions, AUDIENCES, isDraft, isOpen, PER_AUDIENCE,
} from '../questions.js'
import { clientReportMarkdown } from '../reportOutline.js'
import { draftProposal, projectFacts } from '../proposal.js'
import { buildCopilotMessages } from '../copilot/context.js'

const sample = () => questionsSample()

describe('hypothesis labels', () => {
  it('numbers hypotheses H-01, H-02… in the order they were added', () => {
    const item = practiceClient(new Date('2026-12-08T10:00:00Z'))
    expect(register(item).map((h) => h.ref)).toEqual(['H-01', 'H-02', 'H-03'])
    expect(refLabel(7)).toBe('H-07')
  })
  it('keeps a label when another hypothesis is removed, and never reuses it', () => {
    let item = practiceClient(new Date('2026-12-08T10:00:00Z'))
    const [h1, h2] = register(item)
    item = removeHypothesis(item, h1.id)
    expect(hypothesisRefs(item).get(h2.id)).toBe('H-02')
    item = addHypothesis(item, { statement: 'Members who join with a friend stay longer.', type: 'user' }).item
    expect(register(item).at(-1).ref).toBe('H-04')
  })
})

describe('the fixture', () => {
  it('holds 12 to 20 questions in every state, across all six audiences', () => {
    const { item, count } = sample()
    expect(count).toBeGreaterThanOrEqual(12)
    expect(count).toBeLessThanOrEqual(20)
    const qs = questionsOf(item)
    expect(new Set(qs.map((q) => q.audience))).toEqual(new Set(AUDIENCES.map((a) => a.value)))
    expect(new Set(qs.map((q) => (isDraft(q) ? 'draft' : q.status)))).toEqual(new Set(['open', 'asked', 'answered', 'not-needed', 'draft']))
  })
  it('every question has a why and links that resolve', () => {
    const { item } = sample()
    for (const q of questionsOf(item)) {
      expect(q.why.length).toBeGreaterThan(10)
      expect(q.text.endsWith('?')).toBe(true)
      expect(linksOf(item, q).length).toBeGreaterThan(0)
      expect(linksOf(item, q).length).toBe(q.supportsIds.length)
    }
  })
})

describe('gaps', () => {
  it('finds each source the plan lists, and every gap links to something real', () => {
    const { item } = sample()
    const gaps = findGaps(item)
    const keys = gaps.map((g) => g.key)
    expect(keys).toContain('fact:deadlines')          // 1: unknown
    expect(keys).toContain('fact:success')            // 1: "Not specified" is unknown
    expect(gaps.find((g) => g.key === 'fact:size')).toMatchObject({ source: 2, type: 'verification' })   // 2: AI assumed
    expect(keys.some((k) => k.startsWith('hyp:'))).toBe(true)          // 2, 4
    expect(keys.some((k) => k.startsWith('intent:'))).toBe(true)       // 3
    expect(keys.some((k) => k.startsWith('followup:'))).toBe(true)     // 7: answered
    expect(gaps.filter((g) => g.source === 8 && g.audience === 'workflow').length).toBeGreaterThan(0)   // 8
    expect(gaps.find((g) => g.key.startsWith('pain:'))).toMatchObject({ type: 'verification', audience: 'workflow' })
    for (const g of gaps) expect(g.supports.every((l) => resolveLink(item, l))).toBe(true)
    expect(new Set(keys).size).toBe(keys.length)
  })
  it('skips a gap that already has a question, so an answered gap is never asked again', () => {
    const { item } = sample()
    const open = openGaps(item).map((g) => g.key)
    for (const q of questionsOf(item)) if (q.gapKey) expect(open).not.toContain(q.gapKey)
  })
  it('says when an audience has no open gaps', () => {
    const { item } = sample()
    const counts = gapCounts(item)
    expect(Object.keys(counts)).toEqual(AUDIENCES.map((a) => a.value))
    expect(Object.values(counts).some((n) => n === 0)).toBe(true)
  })
})

describe('priority and evidence (computed)', () => {
  it('is the same on every run', () => {
    const { item } = sample()
    const a = questionsOf(item).map((q) => priorityOf(item, q).level)
    const again = sample().item
    const b = questionsOf(again).map((q) => priorityOf(again, q).level)
    expect(a).toEqual(b)
  })
  it('is High for a high-risk hypothesis, and Not ranked when nothing linked has a risk', () => {
    expect(priorityOfLinks([{ risk: 'high', dependents: 0 }]).level).toBe('High')
    expect(priorityOfLinks([{ risk: 'medium', dependents: 3 }]).level).toBe('High')
    expect(priorityOfLinks([{ risk: 'medium', dependents: 1 }]).level).toBe('Medium')
    expect(priorityOfLinks([{ risk: 'low', dependents: 3 }]).level).toBe('Medium')
    expect(priorityOfLinks([{ risk: 'low', dependents: 0 }]).level).toBe('Low')
    expect(priorityOfLinks([{ risk: null, dependents: 9 }]).level).toBe('Not ranked')
    const { item } = sample()
    const habitQ = questionsOf(item).find((q) => q.text.startsWith('What makes a new member stop'))
    expect(priorityOf(item, habitQ).level).toBe('Not ranked')
  })
  it('shows the weakest evidence of the links', () => {
    const { item } = sample()
    const q = questionsOf(item).find((x) => x.text.startsWith('How many members cancel'))
    expect(evidenceOf(item, q)).toBe('ai-assumed')    // size was guessed by Agent .0
  })
})

describe("checking Agent .0's questions", () => {
  const setup = () => {
    const { item } = sample()
    const gaps = openGaps(item, { audience: 'business' }).slice(0, 3)
    return { item, gaps }
  }
  it('accepts one question per gap and fills in its links from the gap', () => {
    const { item, gaps } = setup()
    const raw = { questions: gaps.map((g, i) => ({ gap: `G${i + 1}`, text: ['Which sites lose the most new members?', 'What deadline do the owners face?', 'Who signs off spending on new tools?'][i], type: g.type, why: 'It is not known yet.', answerEffect: 'Closes the gap.', method: 'meeting' })) }
    const r = checkDrafts(item, raw, { gaps })
    expect(r.accepted).toHaveLength(gaps.length)
    expect(r.accepted.map((q) => q.gapKey)).toEqual(expect.arrayContaining(gaps.map((g) => g.key)))
    for (const q of r.accepted) expect(q.supportsIds.length).toBeGreaterThan(0)
  })
  it('refuses an invented figure, an unlinked question and a stacked question', () => {
    const { item, gaps } = setup()
    const r = checkDrafts(item, { questions: [
      { gap: 'G1', text: 'Is churn really 37% across all sites?', type: 'verification', why: 'Churn is unknown.', answerEffect: 'x', method: 'data' },
      { gap: 'G9', text: 'Who else should we talk to?', type: 'clarification', why: 'Nothing.', answerEffect: 'x', method: 'meeting' },
      { gap: 'G2', text: 'Who decides the budget, and how is it approved?', type: 'clarification', why: 'Budget unknown.', answerEffect: 'x', method: 'meeting' },
    ] }, { gaps })
    expect(r.accepted).toHaveLength(0)
    expect(r.refused.map((x) => x.reason)).toEqual([
      'It holds a figure that is not in the project.',
      'It does not answer a gap PointZero found.',
      'It asks two things at once.',
    ])
  })
  it('refuses a missing why, a long question, a greeting, a repeat and yes-or-no where a number is needed', () => {
    const { item } = sample()
    const known = projectText(item)
    const gap = { key: 'x', need: 'number', supports: [] }
    const base = { type: 'clarification', why: 'It matters.', answerEffect: '', method: 'meeting' }
    const existing = questionsOf(item).map((q) => q.text)
    expect(refuseReason({ ...base, text: 'How big is it?', why: '' }, { gap, known, existing })).toMatch(/why/)
    expect(refuseReason({ ...base, text: `${'word '.repeat(26)}?` }, { gap, known, existing })).toMatch(/longer than 25/)
    expect(refuseReason({ ...base, text: 'Hi, how many sites are there?' }, { gap, known, existing })).toMatch(/greeting/)
    expect(refuseReason({ ...base, text: 'How many members cancel in their first 90 days at each site?' }, { gap, known, existing })).toMatch(/repeats/)
    expect(refuseReason({ ...base, text: 'Are there many members?' }, { gap, known, existing })).toMatch(/yes or no/)
    expect(refuseReason({ ...base, text: 'How many people work at each site?' }, { gap, known, existing })).toBeNull()
  })
  it('keeps at most five per run, highest priority first, and never pads', () => {
    const { item } = sample()
    const gaps = openGaps(item)
    const raw = { questions: gaps.map((g, i) => ({ gap: `G${i + 1}`, text: TEXTS[i % TEXTS.length], type: g.type, why: 'Not known.', answerEffect: 'Closes it.', method: 'meeting' })) }
    const r = checkDrafts(item, raw, { gaps })
    expect(r.accepted.length).toBe(Math.min(PER_AUDIENCE, gaps.length))
    expect(checkDrafts(item, { questions: [] }, { gaps }).accepted).toEqual([])
  })
})

const TEXTS = ['Which sites lose the most new members?', 'What deadline do the owners face?', 'Who signs off spending on new tools?', 'Where do trainers record inductions?', 'When do members usually renew?', 'Why do some sites keep members longer?', 'What do owners report each month?', 'Which channel brings most sign-ups?']

describe('your own questions', () => {
  it('needs a question mark and at least one link', () => {
    const { item } = sample()
    expect(validateQuestion(item, { text: 'Tell me about sites', supportsIds: [] }).errors).toMatchObject({ text: expect.any(String), supports: expect.any(String) })
    const r = addQuestion(item, { text: 'Which site loses the most new members?', supportsIds: [{ kind: 'fact', key: 'size' }], audience: 'business' })
    expect(r.question).toMatchObject({ createdBy: 'you', status: 'open', review: null })
    expect(addQuestion(item, { text: 'Which site?', supportsIds: [{ kind: 'hypothesis', id: 'hy_gone' }] }).errors.supports).toBeTruthy()
  })
  it('reuses research-plan questions as they are, once', () => {
    const item = practiceClient(new Date('2026-12-08T10:00:00Z'))
    const r = reuseResearchQuestions(item)
    expect(r.added).toHaveLength(1)
    expect(r.added[0].text).toBe(accepted(item, 'questions')[0].text)
    expect(reuseResearchQuestions(r.item).added).toHaveLength(0)
  })
})

describe('recording an answer', () => {
  it('moves the linked hypothesis through the register rules only', () => {
    const { item } = sample()
    const [, h2, h3] = register(item)
    expect(h2.status).toBe('invalidated')                 // Contradicts in the fixture
    expect(h2.outcome).toMatch(/Hardly anyone/)
    const q = questionsOf(item).find((x) => x.text.startsWith('Where would members expect'))
    const confirm = recordAnswer(item, q.id, { answer: 'On the booking page, next to their bookings.', source: 'from-client', effects: [{ id: h3.id, effect: 'confirms' }] })
    expect(register(confirm.item).find((h) => h.id === h3.id).status).toBe('client-reported')
    const assumed = recordAnswer(item, q.id, { answer: 'Probably on the booking page.', source: 'assumed', effects: [{ id: h3.id, effect: 'confirms' }] })
    expect(register(assumed.item).find((h) => h.id === h3.id).status).toBe('assumed')
    const change = recordAnswer(item, q.id, { answer: 'They would rather get a message.', effects: [{ id: h3.id, effect: 'changes' }] })
    expect(change.toEdit).toEqual([h3.id])
    expect(register(change.item).find((h) => h.id === h3.id).status).toBe('assumed')
    expect(effectPreview(item, h3.id, 'confirms', 'from-client')).toMatch(/Client-reported/)
    expect(STATUS.validated.label).toBe('Validated')
    expect(effectPreview(item, h3.id, 'confirms', 'from-client')).not.toMatch(/moves H-03 to Validated/)
  })
  it('shows answers as evidence on the hypothesis and in the report', () => {
    const { item } = sample()
    const h1 = register(item)[0]
    expect(answersFor(item, h1.id)[0]).toMatchObject({ effect: 'confirms', answeredBy: 'The two owners' })
    const md = clientReportMarkdown(item, { at: '2026-12-08' })
    expect(md).toContain('## Compiled questions')
    expect(md).toContain('About one in three leave before day 90')
    expect(reportLines(item).open.length).toBe(summary(item).open)
  })
})

describe('reading', () => {
  it('summarises, filters and groups', () => {
    const { item } = sample()
    const s = summary(item)
    expect(s.text).toMatch(/^\d+ open, 2 answered, \d+ High priority$/)
    expect(s.drafts).toBe(2)
    expect(filterQuestions(item, { audience: 'workflow' }).every((q) => q.audience === 'workflow' && isOpen(q))).toBe(true)
    expect(filterQuestions(item, { status: 'answered' })).toHaveLength(2)
    const byAudience = groupQuestions(item, filterQuestions(item, {}))
    expect(byAudience.map((g) => g.key)).toEqual(AUDIENCES.map((a) => a.value))
    const byHyp = groupQuestions(item, filterQuestions(item, { status: 'all' }), 'hypothesis')
    expect(byHyp[0].title).toMatch(/^H-01: /)
  })
  it('the meeting sheet holds every filtered question with its why and what it supports, without drafts', () => {
    const { item } = sample()
    const list = filterQuestions(item, { audience: 'workflow' })
    const sheet = meetingSheet(item, list, { title: 'Northgate Gyms', at: '2026-12-08' })
    const lines = sheet.groups.flatMap((g) => g.items)
    expect(lines).toHaveLength(list.filter((q) => !isDraft(q)).length)
    for (const l of lines) { expect(l.why).toBeTruthy(); expect(l.supports).toBeTruthy() }
    expect(sheet.first.length).toBeLessThanOrEqual(5)
    expect(meetingMarkdown(sheet)).toContain('## Workflow')
    // A linked label that ends in a full stop is not given a second one.
    const all = meetingMarkdown(meetingSheet(item, filterQuestions(item, { status: 'all' })))
    expect(all).toContain('Keep more new members past their first 90 days.')
    expect(all).not.toMatch(/\.\./)
  })
  it('only open High priority questions reach the proposal', () => {
    const { item } = sample()
    const high = highOpenQuestions(item)
    for (const t of high) {
      const q = questionsOf(item).find((x) => x.text === t)
      expect(priorityOf(item, q).level).toBe('High')
      expect(isOpen(q)).toBe(true)
    }
    expect(projectFacts(item).openQuestions).toEqual(high)
    const p = draftProposal(item, { now: new Date('2026-12-08T10:00:00Z') })
    for (const t of high) expect(p.assumptions.map((a) => a.text)).toContain(`To confirm with you: ${t}`)
  })
  it('Agent .0 can see the open questions', () => {
    const { item } = sample()
    expect(questionsFacts(item)).toMatch(/^Questions to ask \(computed by PointZero\): \d+ open/)
    const msgs = buildCopilotMessages({ item, history: [], question: 'What should I ask first?', phase: 'validate' })
    expect(msgs.messages.map((m) => m.content).join('\n')).toContain('Questions to ask (computed by PointZero)')
  })
})

describe('Compiled questions (user, 2026-12-08)', () => {
  it('groups every accepted question by who to ask, most open first, and leaves drafts out', () => {
    const { item } = sample()
    const c = compiledQuestions(item)
    const drafts = questionsOf(item).filter(isDraft).length
    expect(c.drafts).toBe(drafts)
    expect(c.total).toBe(questionsOf(item).length - drafts)
    expect(c.groups.flatMap((g) => g.questions)).toHaveLength(c.total)
    expect(c.groups.flatMap((g) => g.questions).some(isDraft)).toBe(false)
    expect(c.groups.map((g) => g.who)).toContain('The two owners')
    const open = c.groups.map((g) => g.questions.filter(isOpen).length)
    expect([...open].sort((a, b) => b - a)).toEqual(open)
  })
  it('puts questions with no one named under their audience, with a suggested role', () => {
    const { item } = sample()
    const withLoose = { ...item, questionsToAsk: [...item.questionsToAsk, { id: 'qx', text: 'Which reports does the door system keep?', type: 'clarification', audience: 'technical', status: 'open', method: 'documents' }] }
    const last = compiledQuestions(withLoose).groups.at(-1)
    expect(last).toMatchObject({ who: 'No one named yet: Technical', named: false, suggested: 'The systems owner' })
    const md = compiledQuestionsMarkdown(withLoose).join('\n')
    expect(md).toContain('### No one named yet: Technical')
    expect(md).toContain('_Suggested: The systems owner._')
    expect(md).toContain('- Which reports does the door system keep? (Technical, Open, Documents)')
  })
  it('prints answers under their question and says how many drafts were left out', () => {
    const { item } = sample()
    const md = compiledQuestionsMarkdown(item).join('\n')
    expect(md).toMatch(/^## Compiled questions/)
    expect(md).toContain('### The two owners')
    expect(md).toMatch(/ {2}- Answer: About one in three leave before day 90/)
    if (compiledQuestions(item).drafts) expect(md).toMatch(/Agent \.0 drafts? (is|are) left out/)
    for (const q of questionsOf(item).filter(isDraft)) expect(md).not.toContain(q.text)
  })
  it('is a client report section, empty when there are no questions', () => {
    expect(compiledQuestionsMarkdown({ questionsToAsk: [] })).toEqual([])
    const { item } = sample()
    expect(clientReportMarkdown(item, { at: '2026-12-08' })).toContain('## Compiled questions')
  })
})
