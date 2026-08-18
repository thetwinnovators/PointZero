// "add 'The Autonomous Financial Advisor' in venture flow" returned "place not
// found". There was no venture action, so the intent model reached for the
// nearest thing it had — add_place — and sent an idea title to a street-map
// geocoder. These tests hold the action and its boundaries.

import { describe, it, expect, vi, beforeEach } from 'vitest'

const saved = []
vi.mock('../../../../venture-flow/ventureFlowStorage.js', () => ({
  saveItem: vi.fn(async (item) => { saved.push(item) }),
}))
vi.mock('../../../llm/ollama.js', () => ({ chatJson: vi.fn() }))
vi.mock('../../../../flow-globe/globeApi.js', () => ({ globeApi: { addPlace: vi.fn() } }))
vi.mock('../../../../flow-trade/api.js', () => ({ flowTradeApi: {} }))
vi.mock('../../../../flow-globe/savedRoutes.js', () => ({ addRoute: vi.fn() }))
vi.mock('../../../../store/useStore.js', () => ({ addGlobePlace: vi.fn() }))

const { ACTIONS } = await import('../index.js')

describe('add_venture_idea', () => {
  beforeEach(() => { saved.length = 0 })

  it('exists, so the detector has somewhere to send an idea', () => {
    expect(ACTIONS.add_venture_idea).toBeTruthy()
    expect(ACTIONS.add_venture_idea.label).toMatch(/Venture Flow/i)
  })

  it('names the idea in the approval card, so nothing is saved blind', () => {
    expect(ACTIONS.add_venture_idea.summarize({ title: 'The Autonomous Financial Advisor' }))
      .toMatch(/The Autonomous Financial Advisor/)
  })

  it('saves the idea with the title the user gave', async () => {
    await ACTIONS.add_venture_idea.run({
      title: 'The Autonomous Financial Advisor',
      problem: 'People cannot afford ongoing financial advice',
    })
    expect(saved).toHaveLength(1)
    expect(saved[0].title).toBe('The Autonomous Financial Advisor')
    expect(saved[0].problemStatement).toBe('People cannot afford ongoing financial advice')
  })

  // The `proposed` gate is for ideas FlowAgent thought of unprompted. An idea
  // the user asked for by name is not waiting on their approval — they just
  // gave it.
  it('lands as a draft, not held for approval', async () => {
    await ACTIONS.add_venture_idea.run({ title: 'An idea' })
    expect(saved[0].status).toBe('draft')
    expect(saved[0].source).toBe('flow_ai')
  })

  it('falls back to the title when no problem is stated', async () => {
    await ACTIONS.add_venture_idea.run({ title: 'An idea' })
    expect(saved[0].problemStatement).toBe('An idea')
  })

  it('refuses an idea with no title rather than saving an empty row', async () => {
    await expect(ACTIONS.add_venture_idea.run({ title: '   ' })).rejects.toThrow(/needs a title/)
    expect(saved).toHaveLength(0)
  })

  it('gives each idea its own id', async () => {
    await ACTIONS.add_venture_idea.run({ title: 'One' })
    await ACTIONS.add_venture_idea.run({ title: 'Two' })
    expect(saved[0].id).not.toBe(saved[1].id)
  })
})
