// What Agent .0 is asked for Questions to ask, and a full drafting run with
// the model mocked (questions-to-ask/PLAN.md, tests). Made-up data only.

import { describe, it, expect } from 'vitest'
import { questionsSample } from '../questionsSample.js'
import { practiceClient } from '../practiceClient.js'
import { questionsMessages, questionsSchema, QUESTIONS_SYSTEM } from '../questionsPrompt.js'
import { openGaps, questionsOf, isDraft, AUDIENCES, PER_AUDIENCE, TOTAL_CAP } from '../questions.js'
import { validateSchema } from '../../lib/llm/schema.js'
import { draftQuestions, draftFollowUps } from '../../views/client/draftQuestions.js'

/** A project hook as the views use it: latest and save. */
const hook = (item) => { const s = { latest: { current: item }, saved: 0 }; s.save = async (next) => { s.latest.current = next; s.saved++ }; return s }

/** A model that writes one plain, single question for each G line it was sent. */
const WORDS = ['sites', 'owners', 'trainers', 'renewals', 'inductions', 'bookings', 'visits', 'staff', 'members', 'freezes']
function honestModel(sent) {
  return async (messages) => {
    const user = messages.find((m) => m.role === 'user').content
    sent.push(user)
    const gs = [...user.matchAll(/^G(\d+) /gm)].map((m) => Number(m[1]))
    const audience = /AUDIENCE: ([^.]+)\./.exec(user)[1]
    return JSON.stringify({ questions: gs.map((n) => ({ gap: `G${n}`, text: `Which ${WORDS[(n + audience.length) % WORDS.length]} matter most for gap ${['alpha', 'beta', 'gamma', 'delta', 'echo', 'foxtrot', 'golf', 'hotel'][n - 1]} with ${audience}?`, type: 'clarification', askWho: 'The project sponsor', why: 'It is not known yet.', answerEffect: 'Closes the gap.', method: 'meeting' })) })
  }
}

describe('the prompt', () => {
  it('gives the definitions, the rules, the gaps by number and the shape', () => {
    const msgs = questionsMessages({ audience: 'workflow', gaps: [{ type: 'clarification', need: 'reason', labels: ['H-02'], about: 'A step has no owner.' }], people: ['Site managers'], existing: ['Who approves a freeze?'] })
    expect(msgs[0].content).toBe(msgs[0].content.replace(/—/g, ''))
    expect(msgs[0].content).toContain(QUESTIONS_SYSTEM.split('\n')[0])
    expect(msgs[0].content).toMatch(/a clarification resolves something unclear/i)
    expect(msgs[0].content).toMatch(/Never invent a name, number, date or source/)
    expect(msgs[1].content).toMatch(/^<data>\nAUDIENCE: Workflow\./)
    expect(msgs[1].content).toContain('G1 [clarification; needs a reason; supports: H-02] A step has no owner.')
    expect(msgs[1].content).toContain('PEOPLE: Site managers')
    expect(msgs[1].content).toContain('- Who approves a freeze?')
  })
  it('the schema caps each call at five questions', () => {
    const s = questionsSchema()
    expect(s.properties.questions.maxItems).toBe(PER_AUDIENCE)
    expect(validateSchema({ questions: [{ gap: 'G1', text: 'Why?', type: 'clarification', why: 'x', answerEffect: 'y', method: 'meeting' }] }, s)).toEqual([])
    expect(validateSchema({ questions: [{ gap: 'G1', text: 'Why?', type: 'guess', why: 'x', answerEffect: 'y', method: 'meeting' }] }, s).join()).toMatch(/must be one of/)
  })
})

describe('a drafting run (model mocked)', () => {
  it('gives exactly one question per gap, at most five per audience and 24 in all, all drafts', async () => {
    const item = practiceClient(new Date('2026-12-08T10:00:00Z'))
    const gapsBefore = Object.fromEntries(AUDIENCES.map((a) => [a.value, openGaps(item, { audience: a.value }).length]))
    const s = hook(item)
    const sent = []
    const r = await draftQuestions(s, { chat: honestModel(sent) })
    const drafted = questionsOf(s.latest.current).filter(isDraft)
    expect(r.problems).toEqual([])
    for (const a of AUDIENCES) {
      const mine = drafted.filter((q) => q.audience === a.value)
      expect(mine.length).toBe(Math.min(PER_AUDIENCE, gapsBefore[a.value]))
      expect(new Set(mine.map((q) => q.gapKey)).size).toBe(mine.length)
    }
    expect(drafted.length).toBeLessThanOrEqual(TOTAL_CAP)
    // No call for an audience with no gaps, and "No open gaps" is reported for it.
    expect(r.empty).toEqual(AUDIENCES.filter((a) => !gapsBefore[a.value]).map((a) => a.value))
    expect(sent.length).toBe(AUDIENCES.length - r.empty.length)
    // The research-plan question came across as it is.
    expect(r.reused).toHaveLength(1)
    expect(s.saved).toBe(1)
  })
  it('refuses an invented figure, an unlinked question and a stacked question, and adds none of them', async () => {
    const { item } = questionsSample()
    const s = hook(item)
    const before = questionsOf(item).length
    const chat = async () => JSON.stringify({ questions: [
      { gap: 'G1', text: 'Is the cancellation rate really 42% at every site?', type: 'verification', why: 'Not known.', answerEffect: 'x', method: 'data' },
      { gap: 'G12', text: 'Who else should we speak to?', type: 'clarification', why: 'Not known.', answerEffect: 'x', method: 'meeting' },
      { gap: 'G1', text: 'Who runs each site, and how are they paid?', type: 'clarification', why: 'Not known.', answerEffect: 'x', method: 'meeting' },
    ] })
    const r = await draftQuestions(s, { audience: 'business', chat })
    expect(r.added).toHaveLength(0)
    expect(r.refused.map((x) => x.reason)).toEqual(['It holds a figure that is not in the project.', 'It does not answer a gap PointZero found.', 'It asks two things at once.'])
    // Only the research-plan question that was reused as it is was added.
    expect(questionsOf(s.latest.current).length).toBe(before + r.reused.length)
    expect(s.latest.current.questionRuns[0]).toMatchObject({ count: 0 })
    expect(s.latest.current.questionRuns[0].refused).toHaveLength(3)
  })
  it('a failed model call says so and shows nothing as a question', async () => {
    const { item } = questionsSample()
    const s = hook(item)
    const r = await draftQuestions(s, { audience: 'business', chat: async () => '' })
    expect(r.added).toHaveLength(0)
    expect(r.problems[0]).toMatch(/^Business: .*empty/)
  })
  it('suggests up to two follow-ups after an answer, as drafts', async () => {
    const { item, ids } = questionsSample()
    const s = hook(item)
    const chat = async () => JSON.stringify({ questions: [
      { gap: 'G1', text: 'What happens in the two weeks before a member stops coming?', type: 'follow-up', why: 'The answer ties leaving to missed weeks.', answerEffect: 'Shows when to reach out.', method: 'interview' },
      { gap: 'G1', text: 'Which sites lose new members fastest?', type: 'follow-up', why: 'The answer gave one share for all sites.', answerEffect: 'Shows where to start.', method: 'data' },
      { gap: 'G1', text: 'Who notices first when a member drifts away?', type: 'follow-up', why: 'A third one.', answerEffect: 'x', method: 'meeting' },
    ] })
    const r = await draftFollowUps(s, ids[0], { chat })
    expect(r.added).toHaveLength(2)
    expect(r.added.every((q) => q.type === 'follow-up' && q.followUpOf === ids[0] && isDraft(q))).toBe(true)
  })
})
