// Review: one row per page with a count, and Approve all (user, 2026-12-09). Fake data only.
import { describe, it, expect } from 'vitest'
import { approvable, approveAll, pagesOf } from '../reviewRepository.js'
import { queue } from '../review.js'

const rv = (id, extra) => ({ id, group: 'content', kind: 'discovery', section: 'intents', title: 'Drafted user intent', state: 'pending', history: [], ...extra })

describe('the review queue by page', () => {
  it('puts every item of one page on one row, in order', () => {
    const rs = [rv('a', { entity: 'i1' }), rv('b', { entity: 'i2' }), rv('c', { kind: 'attachment-summary', section: undefined, title: 'Notes' }), rv('d', { entity: 'i3' })]
    const pages = pagesOf(rs)
    expect(pages.map((p) => [p.label, p.items.map((x) => x.id)])).toEqual([['Intents', ['a', 'b', 'd']], ['Notes on your files', ['c']]])
  })

  it('Approve all approves drafts and provisional choices, and leaves decisions, errors and stale stages', () => {
    const item = {
      intents: [{ id: 'i1', kind: 'user', text: 'Book online', review: 'pending' }, { id: 'i2', kind: 'user', text: 'Pay on arrival', review: 'pending' }],
      reviewItems: [
        rv('a', { entity: 'i1' }), rv('b', { entity: 'i2' }),
        { id: 'dec', group: 'decision', kind: 'decision', title: 'Run stage 4?', state: 'pending', history: [] },
        { id: 'err', group: 'error', kind: 'flag', title: 'Incorrect', state: 'pending', history: [] },
        { id: 'st', group: 'content', kind: 'stale', target: 'stage4', title: 'Stage 4: re-run recommended', state: 'stale', history: [] },
      ],
    }
    expect(approvable(queue(item)).map((r) => r.id)).toEqual(['a', 'b'])
    const next = approveAll(item, queue(item))
    expect(next.intents.every((e) => e.review !== 'pending')).toBe(true)
    expect(queue(next).map((r) => r.id).sort()).toEqual(['dec', 'err', 'st'])
  })
})
