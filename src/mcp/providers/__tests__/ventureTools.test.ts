// "Find a product idea that doesn't involve AI ... and add it to venture flow.
// The idea has to score above 80%" died on a parameter-name mismatch. The model
// invented a good idea and called the tool with {"idea": "A universal,
// high-quality water filter for households..."} — a sensible key the schema did
// not declare — so the call failed twice and the run ended on nothing real.
//
// A tool contract that only accepts one spelling of an argument is brittle
// against exactly the models that need the most help.

import { describe, it, expect, beforeEach, vi } from 'vitest'

const saved: any[] = []
vi.mock('../../../venture-flow/ventureFlowStorage.js', () => ({
  loadItems: vi.fn(async () => saved),
  // Upsert by id, matching the real saveItem. A mock that appends instead
  // leaves a stale unscored copy behind after scoring, and the test then
  // asserts against behaviour the app does not have.
  saveItem: vi.fn(async (item: any) => {
    const i = saved.findIndex((x) => x.id === item.id)
    if (i >= 0) saved[i] = item
    else saved.push(item)
  }),
  createItem: vi.fn((title: string, problemStatement: string) => ({
    id: `vf_${saved.length}`, title, problemStatement, status: 'draft', compositeScore: null,
  })),
}))
vi.mock('../../../venture-flow/ventureFlowRunner.js', () => ({
  runVentureFlow: vi.fn(async (item: any) => ({ ...item, compositeScore: 84, stage5: { pillars: {} } })),
}))

const { flowagentProvider } = await import('../flowagentProvider.js')

const call = (id: string, input: Record<string, unknown>) =>
  flowagentProvider.executeTool!({
    tool: { id, displayName: id } as any,
    input,
    integration: { id: 'integ_flowagent' } as any,
  } as any)

describe('venture_add_idea — argument tolerance', () => {
  beforeEach(() => { saved.length = 0 })

  it('accepts the key the model actually used', async () => {
    const r: any = await call('flowagent_venture_add', {
      idea: 'A universal, high-quality water filter for households',
    })
    expect(r.success).toBe(true)
    expect(saved).toHaveLength(1)
  })

  it('accepts title, idea and name alike', async () => {
    for (const key of ['title', 'idea', 'name', 'ideaTitle']) {
      saved.length = 0
      const r: any = await call('flowagent_venture_add', { [key]: 'Household water filter' })
      expect(r.success, key).toBe(true)
    }
  })

  // A model handed one field puts the whole pitch in it; a paragraph is not a
  // card title.
  it('keeps a short name for the card and the full text as the problem', async () => {
    await call('flowagent_venture_add', {
      idea: 'A household water filter. It removes contaminants without electricity and costs under twenty pounds to run each year.',
    })
    expect(saved[0].title).toBe('A household water filter.')
    expect(saved[0].problemStatement).toMatch(/without electricity/)
  })

  it('does not truncate a title that is already short', async () => {
    await call('flowagent_venture_add', { title: 'Household water filter' })
    expect(saved[0].title).toBe('Household water filter')
  })

  // The old message said "an idea needs a title" and named no parameter, so a
  // retry had nothing to correct against.
  it('names the parameter and lists what it received when nothing usable arrives', async () => {
    const r: any = await call('flowagent_venture_add', { description: 'something' })
    expect(r.success).toBe(false)
    expect(r.error).toMatch(/"title"/)
    expect(r.error).toMatch(/description/)
  })

  it('reports no keys at all honestly', async () => {
    const r: any = await call('flowagent_venture_add', {})
    expect(r.error).toMatch(/\(none\)/)
  })
})

describe('venture_score_idea', () => {
  beforeEach(() => { saved.length = 0 })

  it('accepts id as well as ideaId', async () => {
    await call('flowagent_venture_add', { title: 'Household water filter' })
    const r: any = await call('flowagent_venture_score', { id: saved[0].id })
    expect(r.success).toBe(true)
    expect(r.output.compositeScore).toBe(84)
  })

  it('says which ids exist when the one given is wrong', async () => {
    const r: any = await call('flowagent_venture_score', { ideaId: 'nope' })
    expect(r.success).toBe(false)
    expect(r.error).toMatch(/venture_list_ideas/)
  })

  // The model called this twice with no id, before the idea existed. Naming the
  // right tool was not enough — an error has to say what to do next.
  it('tells the model to add an idea first when none exist', async () => {
    const r: any = await call('flowagent_venture_score', {})
    expect(r.success).toBe(false)
    expect(r.error).toMatch(/no ideas in Venture Flow yet/i)
    expect(r.error).toMatch(/venture_add_idea first/)
  })

  it('lists the actual unscored ids when one is omitted', async () => {
    await call('flowagent_venture_add', { title: 'Household water filter' })
    const r: any = await call('flowagent_venture_score', {})
    expect(r.success).toBe(false)
    expect(r.error).toMatch(/Household water filter/)
    expect(r.error).toMatch(new RegExp(saved[0].id))
  })

  it('does not offer to re-score when everything is already scored', async () => {
    await call('flowagent_venture_add', { title: 'Household water filter' })
    await call('flowagent_venture_score', { id: saved[0].id })
    const r: any = await call('flowagent_venture_score', {})
    expect(r.error).toMatch(/already scored/)
  })
})

describe('venture_list_ideas', () => {
  beforeEach(() => { saved.length = 0 })

  // An unscored idea and one scoring zero call for different next steps.
  it('separates unscored from scored', async () => {
    await call('flowagent_venture_add', { title: 'Household water filter' })
    const r: any = await call('flowagent_venture_list', {})
    expect(r.output[0].scored).toBe(false)
    expect(r.output[0].compositeScore).toBeNull()
  })

  it('filters by minScore so the loop can check a bar', async () => {
    await call('flowagent_venture_add', { title: 'Household water filter' })
    await call('flowagent_venture_score', { id: saved[0].id })
    const r: any = await call('flowagent_venture_list', { minScore: 80 })
    expect(r.output.some((i: any) => i.compositeScore >= 80)).toBe(true)
  })
})
