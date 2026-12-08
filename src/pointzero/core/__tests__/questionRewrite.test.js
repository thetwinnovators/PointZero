// Every questionnaire item as a coherent question (user, 2026-12-07). Fake data only.
import { describe, it, expect } from 'vitest'
import { needsRewrite, rewriteAsQuestions } from '../questionRewrite.js'
import { parseQuestions } from '../interviewAnswers.js'

const DOC = [
  '### Open Questions', '',
  '1. **Rounding Rules:**', '   - **Exact Method:** What rounding method do you use?',
  '2. **Manual Work:** Staff retype every order,', '   which takes hours.',
  '3. Is one decimal setting enough?',
].join('\n')

// A fake model: numbers each item it was sent as a question.
const fakeChat = (calls) => async function* (messages) {
  const items = [...messages[1].content.matchAll(/^(\d+)\. (.+)$/gm)]
  calls.push(items.length)
  yield items.map(([, n, t]) => `${n}. How does "${t}" affect you?`).join('\n')
}

describe('rewriting items as questions', () => {
  it('rewrites labels and statements, keeps the questions, and the list stays in order', async () => {
    expect(needsRewrite(DOC)).toBe(true)
    expect(parseQuestions(DOC)).toHaveLength(2)
    const calls = []
    const r = await rewriteAsQuestions(DOC, { chat: fakeChat(calls) })
    expect(r).toMatchObject({ rewritten: 2, total: 2 })
    expect(calls).toEqual([2])
    const qs = parseQuestions(r.text).map((q) => q.text)
    expect(qs).toEqual([
      'How does "Rounding Rules:" affect you?',
      'Exact Method: What rounding method do you use?',
      'How does "Manual Work: Staff retype every order, which takes hours." affect you?',
      'Is one decimal setting enough?',
    ])
    expect(r.text).toMatch(/^### Open Questions/)
    expect(needsRewrite(r.text)).toBe(false)
  })

  it('works in calls of 20', async () => {
    const many = Array.from({ length: 45 }, (_, i) => `${i + 1}. Note number ${i + 1}`).join('\n')
    const calls = []
    const r = await rewriteAsQuestions(many, { chat: fakeChat(calls) })
    expect(calls).toEqual([20, 20, 5])
    expect(parseQuestions(r.text)).toHaveLength(45)
  })

  it('an item the model did not turn into a question stays as it was', async () => {
    const r = await rewriteAsQuestions('1. A note\n2. Why?', { chat: async function* () { yield '1. Not a question' } })
    expect(r.rewritten).toBe(0)
    expect(r.text).toBe('1. A note\n2. Why?')
  })
})
