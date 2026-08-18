// Asked to "search my topics for agentic AI and then summarise what you find",
// the loop answered:
//
//   "I have initiated a web search for 'agentic AI.' Here are some key findings
//    from recent articles and discussions:"
//
// …and listed nothing. The execution records were empty — no tool had run. The
// model narrated the work instead of doing it and the loop passed that off as an
// answer, which is worse than failing, because a failure is visible.
//
// This detector is what catches it. Its phrasing set decides whether a
// fabricated claim survives, so it is tested directly.

import { describe, it, expect } from 'vitest'
import { claimsCompletedAction } from '../agentLoopService.js'

describe('claimsCompletedAction — catches claims of work not done', () => {
  it('catches the exact answer that motivated this', () => {
    expect(claimsCompletedAction(
      "I have initiated a web search for 'agentic AI.' Here are some key findings from recent articles and discussions:",
    )).toBe(true)
  })

  it('catches claims of retrieval', () => {
    for (const s of [
      'I searched your topics and found three matches.',
      "I've checked the knowledge base.",
      'I looked up the current price.',
      'I read the document you mentioned.',
      'Based on my search, the answer is 42.',
      'Here are the results of that query:',
    ]) {
      expect(claimsCompletedAction(s), s).toBe(true)
    }
  })

  it('catches claims of having changed something', () => {
    for (const s of [
      'I added the idea to Venture Flow.',
      "I've sent the message.",
      'I updated the topic tags.',
      'I scheduled the post for tomorrow.',
    ]) {
      expect(claimsCompletedAction(s), s).toBe(true)
    }
  })
})

describe('claimsCompletedAction — leaves honest answers alone', () => {
  // The gate must not fire on an answer that is upfront about not having acted,
  // or the loop would reject exactly the responses it is trying to encourage.
  it('passes an answer that states it did not look anything up', () => {
    for (const s of [
      'I did not look this up, but from what I already know, agentic AI refers to systems that act autonomously.',
      'I have no tool connected for that, so I cannot check.',
      'I would need to search to answer that — shall I?',
      'Agentic AI describes models that plan and take actions rather than only responding.',
    ]) {
      expect(claimsCompletedAction(s), s).toBe(false)
    }
  })

  it('does not fire on future or conditional phrasing', () => {
    expect(claimsCompletedAction('I will search your topics next.')).toBe(false)
    expect(claimsCompletedAction('I can check that if you want.')).toBe(false)
    expect(claimsCompletedAction('I could look it up.')).toBe(false)
  })

  it('does not fire on a bare heading with no claim of results', () => {
    expect(claimsCompletedAction('Here are some ideas you might consider:')).toBe(false)
  })

  it('handles empty and non-string input', () => {
    expect(claimsCompletedAction('')).toBe(false)
    expect(claimsCompletedAction(null as unknown as string)).toBe(false)
  })
})
