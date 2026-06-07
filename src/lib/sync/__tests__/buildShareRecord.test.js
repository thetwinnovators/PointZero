import { describe, it, expect } from 'vitest'
import { buildShareRecord } from '../sharedSync.js'

describe('buildShareRecord', () => {
  it('maps a slice name to its worker table and builds a recipient-scoped record', () => {
    const item = { id: 'doc_42', title: 'Hello' }
    const { table, record } = buildShareRecord(item, 'documents', 'bro', 'jeno')
    expect(table).toBe('documents')
    expect(record.id).toBe('doc_42__bro')          // composite id avoids (table,id) collisions
    expect(record.instance).toBe('jeno')           // sender = instance
    expect(record.recipient).toBe('bro')
    expect(record.deleted).toBe(0)
    expect(record.data).toEqual(item)
    expect(typeof record.updated_at).toBe('number')
  })

  it('maps userTopics -> topics and manualContent -> manual_content', () => {
    expect(buildShareRecord({ id: 't1' }, 'userTopics', 'all', 'jeno').table).toBe('topics')
    expect(buildShareRecord({ id: 'm1' }, 'manualContent', 'all', 'jeno').table).toBe('manual_content')
  })
})
