// Project card covers (user, 2026-12-02): picked on this machine by keywords.
import { describe, it, expect } from 'vitest'
import { coverFor, COVERS, assignBundled } from '../covers.js'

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

describe('assignBundled: no photo on two cards (user, 2026-12-02)', () => {
  it('gives each card a different photo, the strongest match first, then a plain cover', () => {
    const items = [
      { id: 'h1', title: 'Pharmacy prescriptions', createdAt: '1' },
      { id: 'h2', title: 'Patient health clinic health', problemStatement: 'Health care for patients.', createdAt: '2' },
      { id: 'h3', title: 'Medication reminders', createdAt: '3' },
      { id: 'g', title: 'Community garden plots', createdAt: '4' },
    ]
    const out = assignBundled(items)
    expect(out.h2.key).toBe('health')                    // the strongest health match takes the health photo
    expect(out.h1.key).toBe('fallback')                  // the next takes the general photo
    expect(out.h3).toBeNull()                            // nothing fitting is free: a plain cover
    expect(out.g.key).toBe('garden')
    const keys = Object.values(out).filter(Boolean).map((c) => c.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('a project matching two topics takes its second when its first is gone', () => {
    const out = assignBundled([
      { id: 'a', title: 'Bank budget money finance', createdAt: '1' },
      { id: 'b', title: 'Payment and invoice for a school', createdAt: '2' },
    ])
    expect(out.a.key).toBe('money')
    expect(out.b.key).toBe('learning')
  })
})
