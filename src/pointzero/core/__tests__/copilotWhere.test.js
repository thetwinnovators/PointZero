// Copilot answers for the page the person is on (user, 2026-12-02: "Hi" on
// the New sprint page got "No sprint is open. Would you like to start one?").
import { describe, it, expect } from 'vitest'
import { whereFacts, buildCopilotMessages } from '../copilot/context.js'

const manifest = { pages: [], components: [], concepts: [], rules: [] }

describe('whereFacts', () => {
  it('names the page, and on the composer what has been typed so far', () => {
    const w = whereFacts({ page: '/', composer: { title: 'Gym churn', problemStatement: 'Gym owners lose members.', research: false } })
    expect(w).toMatch(/New project page/)
    expect(w).toMatch(/writing a new project now/)
    expect(w).toMatch(/Title so far: Gym churn/)
    expect(w).toMatch(/Problem statement so far: Gym owners lose members\./)
  })

  it('knows the other pages, and says nothing for an unknown one', () => {
    expect(whereFacts({ page: '/ideas' })).toMatch(/^Page: Projects/)
    expect(whereFacts({ page: '/sprints/vf_1', phase: 'decide' })).toMatch(/project workspace[\s\S]*Phase: Decide/)
    expect(whereFacts({ page: '/nowhere' })).toBe('')
  })
})

describe('buildCopilotMessages', () => {
  it('tells the model where the person is (as data) and how to answer a greeting', () => {
    const { messages } = buildCopilotMessages({ question: 'Hi', item: null, manifest, page: '/', composer: { title: '', problemStatement: '' } })
    const sys = messages[0].content
    expect(sys).toMatch(/WHERE:\n<data>\nPage: the New project page/)
    expect(sys).toMatch(/If the person only greets or thanks you/)   // a plain greeting is answered by code (clarify.js) first
    expect(sys).toMatch(/never suggest opening or starting something they are already doing/)
  })
})
