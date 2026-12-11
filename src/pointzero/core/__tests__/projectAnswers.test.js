// What .0 answers from the project itself, not the model (user, 2026-12-09:
// "stress test ask.0 to make sure that the response is fulfilling the user's
// request"). Practice client: fake data only.
import { describe, it, expect } from 'vitest'
import { showFromProject, navTarget } from '../copilot/projectAnswers.js'
import { matchPageAction } from '../copilot/pageIntent.js'
import { respond } from '../copilot/engine.js'
import { practiceClient } from '../practiceClient.js'

const never = () => { throw new Error('the model must not be called') }
const item = practiceClient()

describe('showFromProject', () => {
  it('lists the journey pain points, worst first, instead of saying there are none', () => {
    const out = showFromProject('Show me the pain points', item)
    expect(out.text).toMatch(/Has no plan after the induction/)
    expect(out.text).toMatch(/severity high/)
  })
  it('lists the opportunities, personas and stakeholders', () => {
    expect(showFromProject('What are the opportunities in the journey?', item).text).toMatch(/reach out before week 6/)
    expect(showFromProject('Who is the persona?', item).text).toMatch(/Sam/)
    expect(showFromProject('Show me the stakeholders', item).text).toMatch(/high influence/)
  })
  it('lists hypotheses by their statement, and filters by status', () => {
    expect(showFromProject('show me the hypothesis register', item).text).toMatch(/^3 hypotheses/)
    expect(showFromProject('how many hypotheses are validated?', item).text).toMatch(/None of the 3 hypotheses is validated/)
    const cr = showFromProject('which hypotheses are client-reported?', item).text
    expect(cr).toMatch(/1 of the 3 hypotheses is client-reported/)
    expect(cr).toMatch(/H-01 Most cancellations/)
  })
  it('leaves judgement questions to the model', () => {
    expect(showFromProject('Why are the pain points important?', item)).toBeNull()
    expect(showFromProject("what's the most severe pain point?", item)).toBeNull()
  })
})

describe('navTarget', () => {
  it('finds tabs, sub-tabs and app pages by name', () => {
    expect(navTarget('go to the decision page')).toMatchObject({ to: 'decide' })
    expect(navTarget('open questions to ask')).toMatchObject({ to: 'validate', part: 'questions' })
    expect(navTarget('go to settings')).toMatchObject({ to: 'settings' })
    expect(navTarget('show me the pain points')).toBeNull()
  })
})

describe('matchPageAction: wording', () => {
  it('runs a button by its own words, and "I need X" asks for X', () => {
    const actions = [{ id: 'f', label: 'Fill from the brief' }, { id: 'g', label: 'Guess the rest' }]
    expect(matchPageAction('guess the rest', actions, 'Define')).toEqual({ action: actions[1] })
    expect(matchPageAction('I need follow-up questions', [{ id: 'q', label: 'Draft with .0' }], 'Questions to ask')).toEqual({ action: { id: 'q', label: 'Draft with .0' } })
    expect(matchPageAction('I need to know how many questions there are', [{ id: 'q', label: 'Draft with .0' }], 'Questions to ask')).toBeNull()
  })
  it('a label naming its source still matches what it makes', () => {
    const a = { id: 'h', label: 'Draft from Define' }
    expect(matchPageAction('draft hypotheses for me', [a], 'Hypotheses')).toEqual({ action: a })
    expect(matchPageAction('add a hypothesis about pricing', [a], 'Hypotheses')).toBeNull()
  })
})

describe('respond: code answers', () => {
  const env = { pageName: 'Hypotheses', pageActions: [] }
  it('answers from the project and proposes navigation and export, without the model', async () => {
    expect((await respond({ text: 'Show me the pain points', item, env, chat: never })).source).toBe('project')
    const nav = await respond({ text: 'go to the decision page', item, env, chat: never })
    expect(nav.proposals[0]?.action ?? nav.proposals[0]?.kind).toBeTruthy()
    const pdf = await respond({ text: 'export the report as a PDF', item, env, chat: never })
    expect(pdf.refusals).toEqual([])
  })
  it('says what this page is from its own title', async () => {
    const out = await respond({ text: 'What is this page for?', item, env: { pageName: 'Questions to ask', pageAbout: 'What to ask the client.', pageActions: [{ id: 'q', label: 'Draft questions from the gaps' }] }, chat: never })
    expect(out.text).toMatch(/This is Questions to ask\. What to ask the client\./)
    expect(out.text).toMatch(/Draft questions from the gaps/)
  })
  it('"no" to an offer does nothing', async () => {
    const out = await respond({ text: 'no', item, env, history: [{ role: 'copilot', text: 'Would you like me to draft them?' }], chat: never })
    expect(out.text).toMatch(/nothing was done/)
  })
})
