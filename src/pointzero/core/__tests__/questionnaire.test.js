// One Start, Curated Path update, phase P2: the quick questions (CP-2), the
// inferred project type (CP-10) and "Recommend for me" (CP-4). Tests 1 and 2 of §7.

import { describe, it, expect } from 'vitest'
import {
  QUESTIONS, MAX_QUESTIONS, MAX_ROUNDS, readStart, questionsToAsk, needsRound2, decideFor,
  inferProjectType, modeForType, projectTypeOf, recommend, answersSummary, answered,
} from '../questionnaire.js'
import { outputOf } from '../outputs.js'

const you = (value) => ({ value, by: 'you' })
const keys = (qs) => qs.map((q) => q.key)

describe('the questions', () => {
  it('each says why it is asked, in one line', () => {
    for (const q of QUESTIONS) {
      expect(q.why, q.key).toMatch(/\S/)
      expect(q.why, q.key).not.toMatch(/\n/)
      if (!q.kind) expect(q.options.length, q.key).toBeGreaterThanOrEqual(2)
    }
  })

  it('asks between 3 and 7 questions, in at most 2 rounds (§7 test 1)', () => {
    for (const start of ['', 'I want to test an idea for a dog walking app', 'Preparing for my client meeting with a pharmacy chain']) {
      let answers = readStart(start)
      let total = 0
      let rounds = 0
      for (let round = 1; round <= MAX_ROUNDS + 1; round++) {
        const qs = questionsToAsk(answers, round)
        if (!qs.length) continue
        rounds = round
        total += qs.length
        for (const q of qs) answers = { ...answers, [q.key]: you(q.options?.[1]?.value ?? 'something') }
      }
      expect(total, start).toBeGreaterThanOrEqual(3)
      expect(total, start).toBeLessThanOrEqual(MAX_QUESTIONS)
      expect(rounds, start).toBeLessThanOrEqual(MAX_ROUNDS)
    }
  })

  it('does not ask what the start text already says (§7 test 1)', () => {
    const a = readStart("I'm preparing for a meeting with my client, a regional pharmacy chain")
    expect(a.situation).toEqual({ value: 'client', by: 'start' })
    expect(keys(questionsToAsk(a, 1))).not.toContain('situation')
    expect(readStart('I want to build a booking app').situation.value).toBe('idea')
    expect(readStart('I want to understand my users better').situation.value).toBe('product')
    expect(readStart('Something about waiting rooms').situation).toBeUndefined()
    expect(readStart('Please work offline, no web search').research.value).toBe('no')
  })

  it('opens a second round only when an answer needs a follow-up', () => {
    expect(needsRound2({ situation: you('idea') })).toBe(false)
    expect(needsRound2({ situation: you('client') })).toBe(true)
    expect(keys(questionsToAsk({ situation: you('client') }, 2))).toEqual(['clientName'])
    expect(questionsToAsk({ situation: you('client') }, 3)).toEqual([])
  })

  it('lets you skip, and records "Let Agent .0 decide" as assumed, not as yours', () => {
    expect(answered({ value: 'x', by: 'skipped' })).toBe(false)
    expect(answered({ value: '1h', by: 'copilot' })).toBe(true)
    expect(decideFor('audience', { situation: you('client') })).toBe('client')
    expect(decideFor('research', {})).toBe('no')
    const lines = answersSummary({ time: { value: decideFor('time'), by: 'copilot' }, audience: you('team') })
    expect(lines).toEqual(['Who will see the result? My team', 'How much time do you have now? About an hour (assumed by Agent .0)'])
  })
})

describe('the project type', () => {
  it('follows the answers and can be changed (§7 test 2)', () => {
    expect(inferProjectType({}).type).toBe('idea')
    expect(inferProjectType({ situation: you('client') }).type).toBe('client')
    expect(inferProjectType({ situation: you('product') }).type).toBe('mixed')
    expect(inferProjectType({ situation: you('idea'), audience: you('client') }).type).toBe('mixed')
    const over = inferProjectType({ situation: you('client'), projectType: you('idea') })
    expect(over).toEqual({ type: 'idea', why: 'You chose it.', overridden: true })
    for (const t of ['idea', 'client', 'mixed']) expect(inferProjectType({ projectType: you(t) }).why).toMatch(/\S/)
  })

  it('opens the existing workspace for its type, and reads older projects', () => {
    expect(modeForType('client')).toBe('client_discovery')
    expect(modeForType('mixed')).toBe('idea')
    expect(projectTypeOf({ projectMode: 'client_discovery' })).toBe('client')
    expect(projectTypeOf({ projectMode: 'idea' })).toBe('idea')
    expect(projectTypeOf({ projectType: 'mixed', projectMode: 'idea' })).toBe('mixed')
  })
})

describe('Recommend for me', () => {
  it('uses the preset you picked as it is', () => {
    expect(recommend({ outputs: you('clientMeeting') }).outputs).toEqual(['tracker', 'businessModel', 'stakeholders', 'register', 'interviewGuide', 'dataRequest'])
  })

  it('proposes catalog outputs by type and audience', () => {
    expect(recommend({ situation: you('idea'), outputs: you('recommend') }).outputs).toContain('scorecard')
    expect(recommend({ situation: you('client') }).outputs).not.toContain('scorecard')
    expect(recommend({ situation: you('product') }).outputs).toEqual(expect.arrayContaining(['personas', 'scorecard']))
    expect(recommend({ situation: you('idea'), audience: you('investors') }).outputs).toContain('summary')
    for (const t of ['idea', 'client', 'product', 'exploring']) {
      for (const k of recommend({ situation: you(t) }).outputs) expect(outputOf(k), `${t}: ${k}`).not.toBeNull()
    }
  })
})
