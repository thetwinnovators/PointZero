// Project card covers (user, 2026-12-02): picked on this machine by keywords.
import { describe, it, expect } from 'vitest'
import { coverFor, COVERS } from '../covers.js'

describe('covers', () => {
  it('picks by topic, with a fallback', () => {
    expect(coverFor({ title: 'Practice: community garden waiting lists' }).key).toBe('garden')
    expect(coverFor({ title: 'Comprehensive OTC Benefits Guidance Platform', problemStatement: 'Health plan members do not understand their OTC benefits.' }).key).toBe('health')
    expect(coverFor({ title: 'Freelance time reconciliation across three tools' }).key).toBe('work')
    expect(coverFor({ title: 'Something else entirely' }).key).toBe('fallback')
    expect(coverFor(null).key).toBe('fallback')
  })

  it('short stems match whole words only', () => {
    expect(coverFor({ title: 'We aim to help' }).key).toBe('fallback')
    expect(coverFor({ title: 'An AI assistant' }).key).toBe('software')
  })

  it('every cover is a bundled file', () => {
    for (const c of COVERS) expect(String(c.src)).toMatch(/\.jpg/)
  })
})
