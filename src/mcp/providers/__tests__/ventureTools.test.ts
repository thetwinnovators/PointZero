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

  // Asked "which ideas score below 85 and which pillar is weakest", the loop
  // listed the ideas then said it would need to analyse each one — because this
  // tool returned a composite and nothing else. The pillars were already stored.
  it('returns the weakest pillar, so one call answers both halves', async () => {
    saved.push({
      id: 'vf_x', title: 'Scored idea', status: 'complete', compositeScore: 64,
      stage5: { pillars: {
        Desirability:   { weight: 25, score: 8 },
        Feasibility:    { weight: 25, score: 5 },
        Viability:      { weight: 20, score: 7 },
        Defensibility:  { weight: 15, score: 6 },
        Responsibility: { weight: 15, score: 9 },
      } },
    })
    const r: any = await call('flowagent_venture_list', {})
    const row = r.output.find((i: any) => i.id === 'vf_x')
    expect(row.weakestPillar).toEqual({ name: 'Feasibility', score: 5 })
    expect(row.pillarScores.Responsibility).toBe(9)
  })

  it('omits pillar fields entirely for an unscored idea', async () => {
    await call('flowagent_venture_add', { title: 'Unscored' })
    const r: any = await call('flowagent_venture_list', {})
    const row = r.output.find((i: any) => i.title === 'Unscored')
    expect(row.weakestPillar).toBeUndefined()
    expect(row.scored).toBe(false)
  })

  // With only a floor, "ideas scoring below 85" had no expressible form: the
  // model passed minScore 85, got the ideas at or above 85 (none), and reported
  // "there are no ideas below 85" — the opposite of the truth.
  it('filters below a ceiling, the direction that was impossible', async () => {
    saved.push(
      { id: 'a', title: 'Low',  compositeScore: 64, status: 'complete' },
      { id: 'b', title: 'High', compositeScore: 91, status: 'complete' },
    )
    const r: any = await call('flowagent_venture_list', { maxScore: 85 })
    expect(r.output.map((i: any) => i.title)).toEqual(['Low'])
  })

  it('accepts belowScore as a synonym', async () => {
    saved.push({ id: 'a', title: 'Low', compositeScore: 64, status: 'complete' })
    const r: any = await call('flowagent_venture_list', { belowScore: 85 })
    expect(r.output).toHaveLength(1)
  })

  it('supports a band when both bounds are given', async () => {
    saved.push(
      { id: 'a', title: 'Low',  compositeScore: 40, status: 'complete' },
      { id: 'b', title: 'Mid',  compositeScore: 70, status: 'complete' },
      { id: 'c', title: 'High', compositeScore: 95, status: 'complete' },
    )
    const r: any = await call('flowagent_venture_list', { minScore: 60, maxScore: 85 })
    expect(r.output.map((i: any) => i.title)).toEqual(['Mid'])
  })

  // An unscored idea has no score to compare, so it belongs in neither band.
  // With a bound set and nothing scored, the result is a steering error rather
  // than an empty list — an empty list reads as "there are none", which is what
  // made the model report the opposite of the truth.
  it('tells the caller nothing is scored yet rather than returning an empty band', async () => {
    await call('flowagent_venture_add', { title: 'Unscored' })
    const bounded: any = await call('flowagent_venture_list', { maxScore: 85 })
    expect(bounded.success).toBe(false)
    expect(bounded.error).toMatch(/No idea has been scored yet/)
    // Unbounded, the unscored idea is still listed.
    expect((await call('flowagent_venture_list', {}) as any).output).toHaveLength(1)
  })

  // The case that caused the wrong answer: a floor that matches nothing, while
  // scored ideas exist below it.
  it('names the real score range and the parameter that would have worked', async () => {
    saved.push(
      { id: 'a', title: 'Low',  compositeScore: 61, status: 'complete' },
      { id: 'b', title: 'Mid',  compositeScore: 73, status: 'complete' },
    )
    const r: any = await call('flowagent_venture_list', { minScore: 85 })
    expect(r.success).toBe(false)
    expect(r.error).toMatch(/61–73/)
    expect(r.error).toMatch(/maxScore: 85/)
  })

  it('filters by minScore so the loop can check a bar', async () => {
    await call('flowagent_venture_add', { title: 'Household water filter' })
    await call('flowagent_venture_score', { id: saved[0].id })
    const r: any = await call('flowagent_venture_list', { minScore: 80 })
    expect(r.output.some((i: any) => i.compositeScore >= 80)).toBe(true)
  })
})
