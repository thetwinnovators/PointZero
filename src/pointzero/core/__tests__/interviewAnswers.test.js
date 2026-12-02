// Interview answers (user, 2026-12-02): questions read from the Follow-up
// questions text, one answer per question, kept when questions move or change.
import { describe, it, expect } from 'vitest'
import { parseQuestions, interviewView, setAnswer } from '../interviewAnswers.js'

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
})
