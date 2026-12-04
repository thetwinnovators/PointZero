// The one Review list: Agent .0's queue and Claude's proposals (user, 2026-12-04).
import { describe, it, expect } from 'vitest'
import { collect, countBy, inline, applyAgent } from '../reviewRepository.js'
import { newReviewItem, addReviewItems, queue } from '../review.js'
import { propose, draftFor } from '../claudeReview.js'

const project = (id, items = []) => addReviewItems({ id, status: 'draft', title: id }, items)

describe('review repository', () => {
  it('collects Agent .0 items and Claude proposals, per project, and skips suggested ideas', () => {
    const a = project('rr1', [newReviewItem({ group: 'content', title: 'Check the summary', what: 'Agent .0 wrote it.' })])
    propose('rr1', { kind: 'comment', who: 'Kel A.', memberId: 'tm_kela_1', ...draftFor('comment', 'Problem', () => 0) })
    const idea = { id: 'rr2', status: 'proposed', title: 'An idea' }
    const all = collect([a, idea])
    expect(all.map((e) => e.source)).toEqual(['agent', 'claude'])
    expect(all.every((e) => e.projectId === 'rr1')).toBe(true)
    expect(all[0]).toMatchObject({ title: 'Check the summary', label: 'Generated content to verify', detail: 'Agent .0 wrote it.' })
    expect(countBy(all, 'all')).toBe(2)
    expect(countBy(all, 'claude')).toBe(1)
  })

  it('sends decisions and assumptions to the project when they cannot be decided here', () => {
    const decision = { source: 'agent', r: { kind: 'decision', source: 'item' } }
    const assumption = { source: 'agent', r: { kind: 'assumption', source: 'assumption' } }
    expect(inline(decision, 'approve')).toBe(false)
    expect(inline(decision, 'dismiss')).toBe(true)
    expect(inline(assumption, 'approve')).toBe(true)
    expect(inline(assumption, 'dismiss')).toBe(false)
    expect(inline({ source: 'claude' }, 'approve')).toBe(true)
  })

  it('approves and dismisses a plain Agent .0 item as the project review does', () => {
    const r = newReviewItem({ group: 'error', title: 'A gap' })
    const p = project('rr3', [r])
    const [entry] = queue(p)
    expect(applyAgent(p, entry, 'approve').reviewItems[0].state).toBe('approved')
    expect(applyAgent(p, entry, 'dismiss').reviewItems[0].state).toBe('rejected')
  })
})
