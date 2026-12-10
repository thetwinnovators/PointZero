// Improve with .0 in a long text box (user, 2026-12-10): the request keeps
// every fact and adds none, and the draft is cleaned of model chatter.
import { describe, it, expect } from 'vitest'
import { improveMessages, cleanDraft, canImprove, cutNote, improveBudget, IMPROVE_READS } from '../improveText.js'

describe('improveText', () => {
  it('asks to keep every fact and add none, and names the box', () => {
    const [sys, user] = improveMessages('Planners rebuild the schedule 3 times a day.', 'Launch plan')
    expect(sys.content).toMatch(/Keep every fact, name, number and date/)
    expect(sys.content).toMatch(/Add no new facts/)
    expect(sys.content).toContain('"Launch plan"')
    expect(user.content).toContain('3 times a day')
  })

  it('sends at most the first part of a long text, and says so', () => {
    const long = 'x'.repeat(IMPROVE_READS + 500)
    expect(improveMessages(long)[1].content.length).toBeLessThan(IMPROVE_READS + 40)
    expect(cutNote(long)).toMatch(/read the first 8,000 characters/)
    expect(cutNote('short')).toBe('')
  })

  it('needs a sentence before there is anything to improve', () => {
    expect(canImprove('Too short')).toBe(false)
    expect(canImprove('A sentence with enough words.')).toBe(true)
  })

  it('cleans a lead-in, data tags and wrapping quotes from the draft', () => {
    expect(cleanDraft('Here is the improved text:\n"Planners rebuild it daily."')).toBe('Planners rebuild it daily.')
    expect(cleanDraft('<data>\nKeep this.\n</data>')).toBe('Keep this.')
    expect(cleanDraft('   ')).toBe('')
  })

  it('leaves room for an answer about as long as the text', () => {
    expect(improveBudget('')).toBe(200)
    expect(improveBudget('x'.repeat(30000))).toBe(1500)
  })
})
