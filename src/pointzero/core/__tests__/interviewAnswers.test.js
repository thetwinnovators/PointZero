// Interview answers (user, 2026-12-02): questions read from the Follow-up
// questions text, one answer per question, kept when questions move or change.
import { describe, it, expect } from 'vitest'
import { parseQuestions, interviewView, setAnswer, hasLiveAnswers, liveAnswersText, removeQuestion } from '../interviewAnswers.js'
import { discoveryDone } from '../sprintFlow.js'
import { buildStageMessages } from '../prompts.js'
import { ACTIONS } from '../copilot/actions.js'

const Q = '1. WHO: Who has the problem?\n2. COST: What does it cost them,\n   in time and money?\n3) TRIED: What have they tried?'

describe('interview answers', () => {
  it('reads numbered questions, joining wrapped lines', () => {
    expect(parseQuestions(Q).map((q) => q.text)).toEqual(['WHO: Who has the problem?', 'COST: What does it cost them, in time and money?', 'TRIED: What have they tried?'])
    expect(parseQuestions('Who?\nWhat did they try?').map((q) => q.text)).toEqual(['Who?', 'What did they try?'])
    expect(parseQuestions('')).toEqual([])
  })

  it('an answer follows its question when the questions are reordered, and is kept when the question changes', () => {
    let list = setAnswer([], 'WHO: Who has the problem?', 'Members over 65, mostly.')
    list = setAnswer(list, 'TRIED: What have they tried?', 'Calling the helpline.')
    let v = interviewView({ followUpQuestions: Q, interviewAnswers: list })
    expect(v.rows.map((r) => r.answer)).toEqual(['Members over 65, mostly.', '', 'Calling the helpline.'])
    expect(v.answered).toBe(2)
    v = interviewView({ followUpQuestions: '1. TRIED: What have they tried?\n2. WHO: Who exactly has the problem?', interviewAnswers: list })
    expect(v.rows.map((r) => r.answer)).toEqual(['Calling the helpline.', ''])
    expect(v.orphans.map((a) => a.answer)).toEqual(['Members over 65, mostly.'])
  })

  it('clearing an answer removes it', () => {
    const list = setAnswer(setAnswer([], 'Who?', 'Them'), 'Who?', '  ')
    expect(list).toEqual([])
  })

  // Live answers count for unlocking the analysis and are read by it (user, 2026-12-02).
  it('one live answer unlocks the analysis, which reads it as field evidence', () => {
    const item = { problemStatement: 'Patients ring to ask if prescriptions are ready.', followUpQuestions: Q, problemDiscovery: '' }
    expect(hasLiveAnswers(item)).toBe(false)
    expect(discoveryDone(item)).toBe(false)
    const answered = { ...item, interviewAnswers: setAnswer([], 'COST: What does it cost them, in time and money?', 'About two hours a week.') }
    expect(hasLiveAnswers(answered)).toBe(true)
    expect(discoveryDone(answered)).toBe(true)
    expect(liveAnswersText(answered)).toBe('Q: COST: What does it cost them, in time and money?\nA: About two hours a week.')
    expect(ACTIONS.runAnalysis.check({}, answered, {})).toBeNull()
    expect(ACTIONS.runAnalysis.check({}, item, {})).toMatch(/Answer the discovery questions first/)
    const user = buildStageMessages(1, answered).at(-1).content
    expect(user).toMatch(/Interview answers \(what real people said/)
    expect(user).toMatch(/About two hours a week\./)
  })

  it('an answer kept after its question changed still counts', () => {
    const item = { followUpQuestions: '1. Who?', interviewAnswers: setAnswer([], 'An old question', 'Something they said') }
    expect(interviewView(item).answered).toBe(0)
    expect(hasLiveAnswers(item)).toBe(true)
  })

  it('removes one question with its wrapped lines and renumbers the rest', () => {
    const out = removeQuestion(Q, 2)
    expect(out).toBe('1. WHO: Who has the problem?\n2) TRIED: What have they tried?')
    expect(parseQuestions(removeQuestion(Q, 1))[0].text).toBe('COST: What does it cost them, in time and money?')
  })
})
