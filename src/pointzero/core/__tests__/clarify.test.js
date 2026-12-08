// Agent .0 finds out what you mean before it answers (user, 2026-12-08).
// Made-up project data only.
import { describe, it, expect, vi } from 'vitest'
import { isGreeting, unclearRequest, clarifyReply } from '../copilot/clarify.js'
import { respond } from '../copilot/engine.js'
import { buildCopilotMessages } from '../copilot/context.js'
import { quickReplies } from '../copilot/quickReplies.js'

const LAST = 'Would you like to improve the problem statement, propose a title, or do the whole project with /do?'
const item = { id: 'p1', title: 'Ferry seat finder', problemStatement: 'Commuters cannot see if the 7:40 ferry is full.' }
const noModel = () => vi.fn(() => { throw new Error('the model must not be called') })

describe('clarify', () => {
  it('tells a greeting from a request', () => {
    for (const t of ['hi', 'Hello!', 'hey there', 'thanks', 'Thank you so much', 'good morning', 'hi Agent .0']) expect(isGreeting(t)).toBe(true)
    for (const t of ['hi, can you improve my title?', 'hello what is the verdict', 'thanks, now run it']) expect(isGreeting(t)).toBe(false)
  })

  it('catches a short echo question and remembers what the last answer said', () => {
    expect(unclearRequest('What problem statement?', LAST)).toEqual({ kind: 'echo', topic: 'problem statement', mentioned: true })
    expect(unclearRequest('Which persona?', LAST)).toEqual({ kind: 'echo', topic: 'persona', mentioned: false })
    expect(unclearRequest('what?', LAST)).toEqual({ kind: 'vague' })
  })

  it('lets clear questions through', () => {
    for (const t of ['What is the verdict?', 'What should I ask the client next?', 'What happens next?', 'Why is the score 62?', '/improve', 'Which pain point matters most, and why?']) {
      expect(unclearRequest(t, LAST)).toBeNull()
    }
  })

  it('asks back with the likely meanings as choices', () => {
    const c = clarifyReply(unclearRequest('What problem statement?', LAST), { hasLastAnswer: true })
    expect(c.text).toMatch(/Which do you mean/)
    expect(c.choices).toEqual(["Show this project's problem statement", 'What is a problem statement in PointZero?', 'Why did you mention the problem statement?'])
    expect(c.text).not.toMatch(/[—–]/)
  })

  it('reads well with two meanings and with no project open', () => {
    const c = clarifyReply(unclearRequest('Which persona?', LAST), { inProject: false })
    expect(c.text).toMatch(/^Which do you mean: the persona on this page as it stands or what a persona is in PointZero\?/)
    expect(c.choices).toEqual(['Show the persona on this page', 'What is a persona in PointZero?'])
  })
})

describe('respond asks before it assumes', () => {
  it('a greeting is answered by code, with no offers in the text', async () => {
    const chat = noModel()
    const out = await respond({ text: 'hi', item, chat, history: [] })
    expect(chat).not.toHaveBeenCalled()
    expect(out.text).toMatch(/What would you like/)
    expect(out.text).not.toMatch(/\/do|problem statement/)
  })

  it('"What problem statement?" after an offer gets a question back, not an answer', async () => {
    const chat = noModel()
    const history = [{ role: 'user', text: 'hi' }, { role: 'copilot', text: LAST }, { role: 'user', text: 'What problem statement?' }]
    const out = await respond({ text: 'What problem statement?', item, chat, history })
    expect(chat).not.toHaveBeenCalled()
    expect(out.clarify).toBe(true)
    expect(out.choices).toHaveLength(3)
  })

  it('the chips after a question back are its choices', () => {
    const messages = [{ role: 'user', text: 'What problem statement?' }, { role: 'copilot', text: 'Which do you mean?', choices: ['A', 'B'] }]
    const chips = quickReplies({ kind: 'sprint', phase: 'define', item, messages })
    expect(chips.slice(0, 2).map((c) => c.send)).toEqual(['A', 'B'])
  })

  it('a client project gets questions about it, never offers to change it', () => {
    const chips = quickReplies({ kind: 'client', phase: 'users', item: null, messages: [{ role: 'copilot', text: 'Hello. What would you like to work on?' }] })
    expect(chips.map((c) => c.label)).toEqual(['What is this page for?', 'What is still unknown in this project?', 'What should I ask the client next?'])
  })

  it('the model is told to ask when a request could mean more than one thing', () => {
    const { messages } = buildCopilotMessages({ question: 'Summarise it', item, manifest: null })
    const system = messages[0].content
    expect(system).toMatch(/could mean more than one thing/)
    expect(system).toMatch(/Never fill a gap in the request with an assumption/)
    expect(system).not.toMatch(/do the whole project with \/do/)
  })
})
