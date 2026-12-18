// Claude's proposals wait for a person (user, 2026-12-04).
import { describe, it, expect } from 'vitest'
import { propose, decide, loadProposals, onProposals, pendingOf, draftFor, waitingFor } from '../claudeReview.js'

describe('Claude review', () => {
  it('keeps every proposal pending until a person decides', () => {
    const seen = []
    const off = onProposals((pid) => seen.push(pid))
    const a = propose('rv', { kind: 'edit', who: 'Kel A.', memberId: 'tm_kela_1', where: 'Define', ...draftFor('edit', 'Problem', () => 0) })
    const b = propose('rv', { kind: 'comment', who: 'Kel A.', memberId: 'tm_kela_1', ...draftFor('comment', 'Problem', () => 0) })
    off()
    expect(a.status).toBe('pending')
    expect(pendingOf(loadProposals('rv')).map((p) => p.id)).toEqual([b.id, a.id])
    expect(seen).toEqual(['rv', 'rv'])
  })

  it('approves or dismisses once, and refuses anything else', () => {
    const p = propose('rv2', { kind: 'addition', who: 'Chech A.', ...draftFor('addition', 'Risks', () => 0) })
    expect(decide('rv2', p.id, 'merged')).toBeNull()
    expect(decide('rv2', p.id, 'approved')).toMatchObject({ status: 'approved' })
    expect(decide('rv2', p.id, 'dismissed')).toBeNull()
    expect(pendingOf(loadProposals('rv2'))).toEqual([])
    expect(waitingFor('rv2')).toEqual([])
    expect(waitingFor('rv').map((p) => p.who)).toEqual(['Kel A.', 'Kel A.'])
    expect(waitingFor(null)).toEqual([])
  })

  it('refuses unknown kinds and drafts for each kind', () => {
    expect(propose('rv3', { kind: 'delete' })).toBeNull()
    expect(draftFor('edit', 'Problem', () => 0).summary).toBe('Reword "Problem"')
    expect(draftFor('comment', '', () => 0).summary).toBe('Comment on this card')
    expect(draftFor('addition', 'Risks', () => 0).summary).toBe('Add a note under "Risks"')
  })
})
