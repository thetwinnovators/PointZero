// Agent .0's chips: whole questions for the page you are on, following the
// conversation and the project (user, 2026-12-06).
import { describe, it, expect } from 'vitest'
import { quickReplies } from '../copilot/quickReplies.js'

const sprint = (extra = {}) => ({ title: 'X', problemStatement: 'Carers lose track of doses.', ...extra })
const sends = (q) => q.map((c) => c.send)

describe('quickReplies', () => {
  it('offers what the last answer asked about first, as a whole sentence that sends the command', () => {
    const messages = [
      { role: 'user', text: 'What makes a good problem statement?' },
      { role: 'copilot', text: 'It names who, when and the cost. Would you like to improve the problem statement based on this guidance?' },
    ]
    const q = quickReplies({ kind: 'sprint', phase: 'define', item: sprint(), messages })
    expect(q[0]).toEqual({ send: '/improve', label: 'Improve my problem statement' })
    expect(q.map((c) => c.label)).not.toContain('What makes a good problem statement?')   // already asked
    expect(q.length).toBeLessThanOrEqual(3)
  })

  it('picks up commands an answer names', () => {
    const q = quickReplies({ kind: 'sprint', phase: 'decide', item: sprint(), messages: [{ role: 'copilot', text: 'Try /explain stage 3 for the detail.' }] })
    expect(q[0].send).toBe('/explain stage 3')
    expect(q[0].label).toMatch(/^Explain the /)                                 // by its name, never its number
  })

  it('follows the project: no statement yet asks how to write one; failed stages offer a retry', () => {
    expect(quickReplies({ kind: 'sprint', phase: 'define', item: sprint({ problemStatement: '' }) })[0].label).toBe('How do I write a good problem statement?')
    const failed = sprint({ status: 'partial', stage1: {}, stageErrors: { stage2: 'parse' } })
    expect(quickReplies({ kind: 'sprint', phase: 'analyse', item: failed })[0]).toEqual({ send: '/retry', label: 'Retry the stages that failed' })
  })

  it('names the weakest pillar for evidence on Decide', () => {
    const item = sprint({ stage5: { pillars: { Desirability: { score: 8 }, Feasibility: { score: 4 }, Viability: { score: 7 } } } })
    expect(quickReplies({ kind: 'sprint', phase: 'decide', item }).map((c) => c.label)).toContain('What evidence would back Feasibility?')
  })

  it('on the start, helps with what is in the box, or with starting when it is empty', () => {
    expect(sends(quickReplies({ kind: 'composer', statement: '' }))).toEqual(['How do I describe my problem well?', 'Which intent should I pick?', 'What will PointZero make for me?'])
    expect(sends(quickReplies({ kind: 'composer', statement: 'Carers lose track of doses.' }))).toEqual(['/improve', '/improve title', '/do'])
  })

  it('with no project open, asks about the page you are on', () => {
    expect(sends(quickReplies({ path: '/settings' }))).toEqual(['Which local model should I use?', 'What leaves this computer?', 'How do I set up web research?'])
    expect(sends(quickReplies({}))).toEqual(['How do I start a project?', 'What does the verdict mean?', 'What can Agent .0 do for me?'])
  })
})
