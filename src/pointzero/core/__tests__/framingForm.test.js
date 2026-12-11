// The problem framing as a form a person fills in (user, 2026-12-08). Made-up data only.
import { describe, it, expect } from 'vitest'
import { framingToForm, formToFraming, framingFormEmpty } from '../framingForm.js'

const stored = {
  what: 'Ferry riders cannot see if the 7:40 is full before they leave home.',
  who: { primary: 'Weekday commuters', adjacent: ['Ticket office staff'], extra: 'kept' },
  when: 'Weekday mornings',
  where: 'At home, before leaving',
  whyHow: { fiveWhys: ['Why full?', 'Why unknown?'], rootCause: 'No live count is published.', note: 'kept' },
  evidence: [{ claim: 'Riders ask staff by phone.', source: 'Brief' }, 'Queues at the pier'],
  model: 'kept too',
}

describe('framing form', () => {
  it('reads a stored framing into plain strings, lists one per line', () => {
    const f = framingToForm(stored)
    expect(f.who).toBe('Weekday commuters')
    expect(f.also).toBe('Ticket office staff')
    expect(f.whys).toBe('Why full?\nWhy unknown?')
    expect(f.root).toBe('No live count is published.')
    expect(f.evidence).toBe('Riders ask staff by phone.\nQueues at the pier')
  })

  it('reads the older flat shape', () => {
    const f = framingToForm({ what: 'x', fiveWhys: ['a'], rootCause: 'r' })
    expect(f.whys).toBe('a')
    expect(f.root).toBe('r')
  })

  it('round-trips, keeping fields the form does not show and an unchanged source', () => {
    const back = formToFraming(framingToForm(stored), stored)
    expect(back.model).toBe('kept too')
    expect(back.who.extra).toBe('kept')
    expect(back.whyHow.note).toBe('kept')
    expect(back.evidence[0]).toEqual({ claim: 'Riders ask staff by phone.', source: 'Brief' })
    expect(back.evidence[1]).toBe('Queues at the pier')
  })

  it('writes a framing from nothing, dropping blank lines', () => {
    const f = { what: ' Broken ', who: 'Riders', also: 'A\n\n B ', when: '', where: '', whys: 'one\n\ntwo', root: 'root', evidence: '' }
    const s = formToFraming(f, null)
    expect(s.what).toBe('Broken')
    expect(s.who).toEqual({ primary: 'Riders', adjacent: ['A', 'B'] })
    expect(s.whyHow).toEqual({ fiveWhys: ['one', 'two'], rootCause: 'root' })
    expect(s.evidence).toEqual([])
  })

  it('knows an empty form', () => {
    expect(framingFormEmpty(framingToForm(null))).toBe(true)
    expect(framingFormEmpty({ what: '  ', root: 'x' })).toBe(false)
  })
})
