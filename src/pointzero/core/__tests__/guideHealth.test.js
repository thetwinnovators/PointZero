// Guide health (Copilot update §6.8): drift, gaps and feedback, per entry, worst first.
import { describe, it, expect } from 'vitest'
import { guideHealth } from '../guideHealth.js'

describe('guide health', () => {
  it('adds up drift, gaps and feedback per guide entry, worst first, with the helpful share', () => {
    const h = guideHealth([
      { action: 'help.drift', outcome: 'failed', args: { anchor: 'decide.verdict' }, at: '2026-12-01' },
      { action: 'help.feedback', outcome: 'mismatch', args: { refs: ['decide.verdict', 'concept.verdict'] }, at: '2026-12-02' },
      { action: 'help.gap', outcome: 'failed', args: { anchor: 'nope.x' }, at: '2026-12-01' },
      { action: 'help.feedback', outcome: 'helpful', args: { refs: ['ideas.search'] }, at: '2026-12-01' },
      { action: 'help.feedback', outcome: 'helpful', args: { refs: [] }, at: '2026-12-01' },
      { action: 'help.feedback', outcome: 'not-helpful', args: { refs: ['ideas.search'] }, at: '2026-12-01' },
      { action: 'updateField', outcome: 'applied', args: { field: 'title' }, at: '2026-12-01' },
    ])
    expect(h.rows[0]).toMatchObject({ id: 'decide.verdict', drift: 1, mismatch: 1, last: '2026-12-02' })
    expect(h.rows.map((r) => r.id)).toEqual(['decide.verdict', 'concept.verdict', 'nope.x', 'ideas.search'])
    expect(h).toMatchObject({ helpful: 2, rated: 4, share: 0.5 })
  })
  it('no events, no rows', () => {
    expect(guideHealth([])).toEqual({ rows: [], helpful: 0, rated: 0, share: null })
  })
})
