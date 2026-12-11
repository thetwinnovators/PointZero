import { describe, it, expect } from 'vitest'
import { agentChange, undoChange, changeSize, undoMessage } from '../agentUndo.js'

// Fake data only.
const before = {
  id: 'p1', updatedAt: '2026-12-10T09:00:00Z', status: 'idle',
  problemStatement: 'Fake bakery loses orders.',
  hypotheses: [{ id: 'h1', statement: 'Customers forget to order.', review: null }],
  stage1: { summary: 'old framing' },
  provenance: { problemStatement: { by: 'you' } },
}
const after = {
  ...before, updatedAt: '2026-12-10T09:05:00Z', status: 'complete', runLogs: ['done'],
  hypotheses: [...before.hypotheses, { id: 'h2', statement: 'Ordering takes too long.', review: 'pending' }],
  stage1: { summary: 'new framing', files: [{ id: 'a1', name: 'brief.pdf' }] },
  stage2: [{ id: 'pp_1', title: 'Slow ordering' }],
  provenance: { ...before.provenance, stage1: { by: 'ai' }, stage2: { by: 'ai' } },
}

describe("recording what .0 changed", () => {
  it('lists added items, changed stage fields and new values, and skips bookkeeping', () => {
    const c = agentChange(before, after)
    const keys = c.parts.map((p) => p.key).sort()
    expect(keys).toEqual(['hypotheses', 'provenance', 'stage1', 'stage2'])
    expect(c.parts.find((p) => p.key === 'hypotheses').added.map((x) => x.id)).toEqual(['h2'])
    expect(changeSize(c)).toBe(1 + 2 + 1 + 2)
  })

  it('leaves out fields you edited meanwhile, with their provenance mark', () => {
    const typed = { ...after, problemStatement: 'Typed during the run', provenance: { ...after.provenance, problemStatement: { by: 'ai-edited' } } }
    const c = agentChange(before, typed, { except: ['problemStatement'] })
    expect(c.parts.some((p) => p.key === 'problemStatement')).toBe(false)
    expect(Object.keys(c.parts.find((p) => p.key === 'provenance').fields).sort()).toEqual(['stage1', 'stage2'])
  })

  it('is null when nothing changed', () => {
    expect(agentChange(before, { ...before, updatedAt: 'later' })).toBeNull()
  })
})

describe('undo', () => {
  const c = agentChange(before, after)

  it('puts the project back as it was before .0', () => {
    const r = undoChange(after, c)
    expect(r.restored).toBe(changeSize(c))
    expect(r.kept).toBe(0)
    expect(r.item.hypotheses).toEqual(before.hypotheses)
    expect(r.item.stage1).toEqual(before.stage1)
    expect('stage2' in r.item).toBe(false)
    expect(r.item.provenance).toEqual(before.provenance)
  })

  it('never undoes what you changed afterwards', () => {
    const yours = {
      ...after,
      hypotheses: after.hypotheses.map((h) => (h.id === 'h2' ? { ...h, review: null, statement: 'Ordering takes too long on phones.' } : h)),
      stage2: [{ id: 'pp_1', title: 'Slow ordering', by: 'ai-edited' }, { id: 'pp_9', title: 'Mine', by: 'you' }],
    }
    const r = undoChange(yours, c)
    expect(r.item.hypotheses.find((h) => h.id === 'h2').statement).toBe('Ordering takes too long on phones.')
    expect(r.item.stage2).toEqual(yours.stage2)
    expect(r.kept).toBe(2)
    expect(r.item.stage1).toEqual(before.stage1)
  })

  it('brings back what .0 removed', () => {
    const c2 = agentChange(after, { ...after, hypotheses: [after.hypotheses[1]] })
    const r = undoChange({ ...after, hypotheses: [after.hypotheses[1]] }, c2)
    expect(r.item.hypotheses.map((h) => h.id)).toEqual(['h1', 'h2'])
  })

  it('says what happened', () => {
    expect(undoMessage({ restored: 3, kept: 0 }).title).toBe('Undone')
    expect(undoMessage({ restored: 2, kept: 1 }).body).toMatch(/1 thing you changed afterwards was kept/)
    expect(undoMessage({ restored: 0, kept: 2 }).title).toBe('Nothing to undo')
  })
})
