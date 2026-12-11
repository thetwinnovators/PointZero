// Typed requests that the page's .0 button carries out, and "yes" to an offer
// (user, 2026-12-09: "I need ask.0 to understand my request so that it can
// properly execute the task"). Fake data only.
import { describe, it, expect } from 'vitest'
import { matchPageAction, asksToMake, isAffirm } from '../copilot/pageIntent.js'
import { respond } from '../copilot/engine.js'

const QUESTIONS_PAGE = [{ id: 'q1', label: 'Draft questions from the gaps', title: null, disabled: false }]
const never = () => { throw new Error('the model must not be called') }

describe('matchPageAction', () => {
  it('matches the requests from the report to the Questions to ask page action', () => {
    for (const t of ['add the questions to the "Questions to ask" page', 'create follow up questions for this project', 'Draft the questions', 'generate questions to ask the client']) {
      expect(matchPageAction(t, QUESTIONS_PAGE, 'Questions to ask')?.action?.id, t).toBe('q1')
    }
  })
  it('leaves questions about the page to the answer path', () => {
    expect(matchPageAction('What should I ask the client next?', QUESTIONS_PAGE, 'Questions to ask')).toBeNull()
    expect(matchPageAction('What is still unknown in this project?', QUESTIONS_PAGE, 'Questions to ask')).toBeNull()
    expect(asksToMake('what is this page for?')).toBe(false)
  })
  it('does not run an action the request is not about', () => {
    expect(matchPageAction('write a summary of the brief', QUESTIONS_PAGE, 'Questions to ask')).toBeNull()
    expect(matchPageAction('add questions', [], '')).toBeNull()
  })
  it('asks which, when two actions fit equally', () => {
    const two = [{ id: 'a', label: 'Draft the personas' }, { id: 'b', label: 'Draft the journey' }]
    expect(matchPageAction('draft something', two, 'CX research')).toBeNull()
    expect(matchPageAction('draft the journey for the personas', two, 'CX research')?.several).toHaveLength(2)
    expect(matchPageAction('draft the journey', two, 'CX research')?.action?.id).toBe('b')
  })
  it('knows yes from small talk', () => {
    for (const t of ['yes', 'Yes please', 'sure', 'go ahead', 'ok']) expect(isAffirm(t), t).toBe(true)
    for (const t of ['yes, but shorter', 'hello', 'no']) expect(isAffirm(t), t).toBe(false)
  })
})

describe('respond: page actions', () => {
  const env = { pageActions: QUESTIONS_PAGE, pageName: 'Questions to ask' }
  it('runs the page action for "add the questions to the page", without the model', async () => {
    const out = await respond({ text: 'add the questions to the "Questions to ask" page', item: { id: 'x', title: 'Fake' }, env, chat: never })
    expect(out.runPageAction).toEqual({ id: 'q1', label: 'Draft questions from the gaps' })
    expect(out.text).toMatch(/Running “Draft questions from the gaps”/)
  })
  it('says why when the action is off', async () => {
    const off = { pageActions: [{ ...QUESTIONS_PAGE[0], disabled: true, title: 'Describe the problem in Define first.' }], pageName: 'Questions to ask' }
    const out = await respond({ text: 'create follow up questions', item: { id: 'x' }, env: off, chat: never })
    expect(out.runPageAction).toBeUndefined()
    expect(out.text).toMatch(/off right now: Describe the problem in Define first\./)
  })
  it('"yes" after .0 offered to add questions runs the action, not a greeting', async () => {
    const history = [
      { role: 'user', text: 'what should we ask them?' },
      { role: 'copilot', text: 'Here are some questions.\n\nWould you like to add these questions to the "Questions to ask" page?' },
      { role: 'user', text: 'yes' },
    ]
    const out = await respond({ text: 'yes', item: { id: 'x' }, env, history, chat: never })
    expect(out.runPageAction?.id).toBe('q1')
  })
  it('"yes" to an offer nothing on the page can keep says so, with what it can do', async () => {
    const history = [{ role: 'user', text: 'tell me a joke' }, { role: 'copilot', text: 'Shall I email it to the client?' }]
    const out = await respond({ text: 'yes', item: { id: 'x' }, env, history, chat: never })
    expect(out.runPageAction).toBeUndefined()
    expect(out.text).toMatch(/cannot do that from the chat/)
    expect(out.choices).toEqual(['Draft questions from the gaps'])
  })
  it('"ok" with no question before it is still small talk', async () => {
    const history = [{ role: 'copilot', text: 'The questions are drafted.' }]
    const out = await respond({ text: 'ok', item: { id: 'x' }, env, history, chat: never })
    expect(out.runPageAction).toBeUndefined()
    expect(out.text).toMatch(/What would you like to do next/)
  })
})
