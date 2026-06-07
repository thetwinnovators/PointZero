import { describe, it, expect } from 'vitest'
import { routeIncomingToInbox } from '../sharedSync.js'

const records = {
  documents: [
    { id: 'doc_1__all', instance: 'bro',  data: JSON.stringify({ id: 'doc_1', title: 'From Bro' }), updated_at: 10, deleted: 0 },
    { id: 'doc_2__jeno', instance: 'jeno', data: JSON.stringify({ id: 'doc_2', title: 'Mine' }),     updated_at: 11, deleted: 0 },
  ],
  topics: [], manual_content: [], memory_entries: [], briefs: [],
}

describe('routeIncomingToInbox', () => {
  it('adds peer shares as pending and maps tables to slices', () => {
    const out = routeIncomingToInbox(records, { me: 'jeno', existingInbox: {} })
    expect(Object.keys(out)).toEqual(['doc_1__all'])
    const e = out['doc_1__all']
    expect(e.table).toBe('documents')      // worker table -> store slice
    expect(e.sender).toBe('bro')
    expect(e.realId).toBe('doc_1')
    expect(e.status).toBe('pending')
    expect(e.data.title).toBe('From Bro')
  })

  it('skips my own shares', () => {
    const out = routeIncomingToInbox(records, { me: 'jeno', existingInbox: {} })
    expect(out['doc_2__jeno']).toBeUndefined()
  })

  it('skips records already in the inbox (any status)', () => {
    const out = routeIncomingToInbox(records, { me: 'jeno', existingInbox: { 'doc_1__all': { status: 'dismissed' } } })
    expect(out['doc_1__all']).toBeUndefined()
  })
})
