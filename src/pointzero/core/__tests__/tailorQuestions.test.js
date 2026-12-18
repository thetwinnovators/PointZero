// Copilot's questions fitted to the request, and no questions for a clear one
// (user, 2026-12-02).
import { describe, it, expect } from 'vitest'
import { canTailor, tailorMessages, parseTailored, applyTailored, probeCount } from '../copilot/tailorQuestions.js'
import { taskFor, fillFromRequest, nextQuestions, answer, assumeTheRest, statementMessages } from '../copilot/doit.js'
import { manifest } from '../../manifest/index.js'

const task = taskFor(manifest)
const REQ = 'Start a research about remote hybrid teams who lose decisions and action items across chat and recordings after meetings.'
const known = fillFromRequest(task, REQ)
const qs = nextQuestions(task, known, REQ)

const MODEL = JSON.stringify({
  clear: false,
  fit: [
    { id: 'targetUser', question: 'Who loses track of meeting decisions most?', why: 'It decides whose workflow we study.', options: ['Team leads', 'Operations managers', 'Individual contributors'], answer: 'Team leads' },
    { id: 'goal', question: 'Not a question', options: ['a', 'b'] },
    { id: 'nope', question: 'Unknown id?', options: ['a', 'b'] },
  ],
  probe: [
    { question: 'Where do decisions get lost today: in chat, in recordings, or in people’s notes?', why: 'Shows where the gap is.', options: ['Chat threads', 'Recordings nobody rewatches', 'Personal notes'] },
    { question: 'See https://example.com?', options: [] },
  ],
})

describe('fitting the questions to the request', () => {
  it('asks the model only when there is a topic, and adds one problem question each for what, who, when, where, why or how (user, 2026-12-18)', () => {
    expect(canTailor(known.problem.value, qs)).toBe(true)
    expect(canTailor('an app', qs)).toBe(false)
    expect(probeCount(qs)).toBe(5)
    const [sys, user] = tailorMessages(known.problem.value, qs)
    expect(sys.content).toContain('CLEAR')
    expect(user.content).toContain('id targetUser')
    expect(user.content).not.toContain('id webResearch')
  })

  it('keeps only well-formed questions and puts the problem questions first', () => {
    const t = parseTailored(MODEL, qs)
    expect(t.ok).toBe(true)
    expect(Object.keys(t.fit)).toEqual(['targetUser'])
    expect(t.probes).toHaveLength(1)
    const out = applyTailored(qs, t)
    expect(out[0].probe).toBe(true)
    const tu = out.find((q) => q.id === 'targetUser')
    expect(tu.question).toBe('Who loses track of meeting decisions most?')
    expect(tu.options).toEqual(['Team leads', 'Operations managers', 'Individual contributors'])
    expect(tu.answer).toBeUndefined()
    expect(out.find((q) => q.id === 'webResearch').question).toBe('May I search the web for recent sources?')
  })

  it('falls back to the declared questions on a bad answer', () => {
    expect(parseTailored('not json', qs).ok).toBe(false)
    expect(applyTailored(qs, null)).toEqual(qs)
  })

  it('sends a problem answer to the drafts with its question, and assumes what the request implies', () => {
    const t = parseTailored(MODEL, qs)
    let k = answer(task, known, 'probe1', { value: 'Chat threads' }, REQ, t)
    expect(k.probe1).toMatchObject({ value: 'Chat threads', origin: 'user' })
    k = assumeTheRest(task, k, REQ, t)
    expect(k.targetUser).toEqual({ value: 'Team leads', origin: 'assumed' })
    expect(statementMessages(REQ, k)[1].content).toContain('Where do decisions get lost today')
  })

  it('reads a clear request as clear', () => {
    expect(parseTailored(JSON.stringify({ clear: true, fit: [], probe: [] }), qs).clear).toBe(true)
  })
})

describe('a statement you already wrote (user, 2026-12-02)', () => {
  it('is kept: nothing drafted, nothing of .0 to approve, and the project still follows', async () => {
    const { buildPlan } = await import('../copilot/doit.js')
    const k = assumeTheRest(task, known, REQ)
    const plan = buildPlan(task, k, { trust: 'gates', keepStatement: true })
    const ids = plan.steps.map((s) => s.id)
    expect(ids).not.toContain('approve-statement')
    const d = plan.steps.find((s) => s.id === 'draft-statement')
    expect(d).toMatchObject({ label: 'Use your problem statement', model: false, action: null })
    expect(ids).toContain('create-sprint')
    expect(plan.changes).not.toContain('Use your problem statement')
  })
})
