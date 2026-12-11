// Interview answers (user, 2026-12-02): questions read from the Follow-up
// questions text, one answer per question, kept when questions move or change.
import { describe, it, expect } from 'vitest'
import { parseQuestions, interviewView, setAnswer, hasLiveAnswers, liveAnswersText, removeQuestion, splitTopic } from '../interviewAnswers.js'
import { buildProblemDiscoveryBatches } from '../sprintDocs.js'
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

  // Only questions become cards (user, 2026-12-07): headings, "Topic:" labels,
  // framing notes and next steps the model added are not questions.
  const DOC = [
    '### Problem Framing', '', '**What is broken:**',
    '1. **Ordering Processes:**', '   - **Manual Work:** Staff retype every order.', '',
    '### Open Questions', '',
    '1. **Rounding Rules:**', '   - **Exact Method:** What rounding method do you use?', '   - **Decimal Setting:** Is one decimal setting enough?',
    '2. **PII Handling:**', '   - **Tokenization and Visibility:** How should personal data be hidden?',
    '### Next Steps', '1. **Clarify Assumptions:**', '   - Check every assumption.',
  ].join('\n')

  it('keeps only the questions, and a short label above one becomes its topic', () => {
    const qs = parseQuestions(DOC)
    expect(qs.map((q) => q.n)).toEqual([1, 2, 3])
    expect(qs.map((q) => splitTopic(q.text))).toEqual([
      { topic: 'Exact method', question: 'What rounding method do you use?' },
      { topic: 'Decimal setting', question: 'Is one decimal setting enough?' },
      { topic: 'Tokenization and visibility', question: 'How should personal data be hidden?' },
    ])
    expect(splitTopic('WHO: Who has it?')).toEqual({ topic: 'Who', question: 'Who has it?' })
    expect(parseQuestions('1. Tell me about the last time it happened.\n2. Why?\n3. Notes: none')).toHaveLength(2)
    expect(parseQuestions('1. One thing\n2. Another thing').map((q) => q.text)).toEqual(['One thing', 'Another thing'])
  })

  it('removing a question counts only questions', () => {
    const out = removeQuestion(DOC, 2)
    expect(out).not.toMatch(/decimal setting/i)
    expect(parseQuestions(out).map((q) => splitTopic(q.text).question)).toEqual(['What rounding method do you use?', 'How should personal data be hidden?'])
  })

  it('answers every question in calls of 20, numbered as the cards are', () => {
    const many = Array.from({ length: 45 }, (_, i) => `${i + 1}. What happens in case ${i + 1}?`).join('\n')
    const calls = buildProblemDiscoveryBatches({ problemStatement: 'Orders get lost.', followUpQuestions: many }, { context: 'FACTS' })
    expect(calls).toHaveLength(3)
    expect(calls[0].message).toMatch(/Q1: What happens in case 1\?/)
    expect(calls[0].message).toMatch(/Q20: /)
    expect(calls[0].message).not.toMatch(/Q21: /)
    expect(calls[2].message).toMatch(/questions 41 to 45 of 45/)
    expect(calls[2].message).toMatch(/already answered questions 1 to 40/)
    expect(calls[0].message).toMatch(/<data>\nFACTS\n<\/data>/)
    expect(calls[0].systemOverride).toMatch(/Never skip a question/)
    expect(buildProblemDiscoveryBatches({ problemStatement: 'x', followUpQuestions: '' })).toHaveLength(1)
  })

  it('removes one question with its wrapped lines and renumbers the rest', () => {
    const out = removeQuestion(Q, 2)
    expect(out).toBe('1. WHO: Who has the problem?\n2) TRIED: What have they tried?')
    expect(parseQuestions(removeQuestion(Q, 1))[0].text).toBe('COST: What does it cost them, in time and money?')
  })
})
