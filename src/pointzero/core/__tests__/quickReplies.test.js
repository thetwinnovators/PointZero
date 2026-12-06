// Agent .0's chips follow the conversation and the project (user, 2026-12-06).
import { describe, it, expect } from 'vitest'
import { quickReplies } from '../copilot/quickReplies.js'

const sprint = (extra = {}) => ({ title: 'X', problemStatement: 'Carers lose track of doses.', ...extra })

describe('quickReplies', () => {
  it('offers what the last answer asked about first, as the command that does it', () => {
    const messages = [
      { role: 'user', text: 'What makes a good problem statement?' },
      { role: 'copilot', text: 'It names who, when and the cost. Would you like to improve the problem statement based on this guidance?' },
    ]
    const q = quickReplies({ kind: 'sprint', phase: 'define', item: sprint(), messages })
    expect(q[0]).toBe('/improve')
    expect(q).not.toContain('What makes a good problem statement?')   // already asked
    expect(q.length).toBeLessThanOrEqual(3)
  })

  it('picks up commands an answer names', () => {
    const q = quickReplies({ kind: 'sprint', phase: 'decide', item: sprint(), messages: [{ role: 'copilot', text: 'Try /explain stage 3 for the detail.' }] })
    expect(q[0]).toBe('/explain stage 3')
  })

  it('follows the project: no statement yet asks how to write one; failed stages offer /retry', () => {
    expect(quickReplies({ kind: 'sprint', phase: 'define', item: sprint({ problemStatement: '' }) })[0]).toBe('How do I write a problem statement?')
    const failed = sprint({ status: 'partial', stage1: {}, stageErrors: { stage2: 'parse' } })
    expect(quickReplies({ kind: 'sprint', phase: 'analyse', item: failed })[0]).toBe('/retry')
  })

  it('names the weakest pillar for evidence on Decide', () => {
    const item = sprint({ stage5: { pillars: { Desirability: { score: 8 }, Feasibility: { score: 4 }, Viability: { score: 7 } } } })
    expect(quickReplies({ kind: 'sprint', phase: 'decide', item })).toContain('/evidence Feasibility')
  })

  it('with no project open, offers getting started', () => {
    expect(quickReplies({})).toEqual(['/do', 'How do I start a project?', 'What does the verdict mean?'])
  })
})
