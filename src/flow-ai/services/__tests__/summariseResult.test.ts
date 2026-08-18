// The step timeline is how the user tells whether anything is happening. It
// used to show raw JSON sliced at 200 characters — during a live run that put
// `[{"savedAt":"2026-04-29T06:33:09.350Z","item":{"id":"searxng…` on screen,
// which is a payload, not a status. The model still receives the full JSON
// separately; this is display only.

import { describe, it, expect } from 'vitest'
import { summariseResult } from '../agentLoopService.js'

describe('summariseResult', () => {
  it('counts a list and names the first entry', () => {
    const out = summariseResult([{ title: 'Agentic AI Full Course 2025' }, { title: 'AI Agent' }])
    expect(out).toBe('2 items — first: Agentic AI Full Course 2025')
  })

  it('reaches a title nested under item, the shape the knowledge base returns', () => {
    expect(summariseResult([{ savedAt: '2026-04-29T06:33:09.350Z', item: { title: 'AI Agent' } }]))
      .toBe('1 item — first: AI Agent')
  })

  it('says so when a search matched nothing', () => {
    expect(summariseResult([])).toBe('No matches')
  })

  it('counts entries that carry no usable label', () => {
    expect(summariseResult([{ a: 1 }, { b: 2 }, { c: 3 }])).toBe('3 items')
  })

  it('never emits a raw JSON payload for a list', () => {
    const out = summariseResult([{ savedAt: '2026-04-29', item: { id: 'searxngytupblQZigz0U' } }])
    expect(out).not.toContain('{')
    expect(out).not.toContain('savedAt')
  })

  it('describes an object by its title, else by its keys', () => {
    expect(summariseResult({ title: 'Saved' })).toBe('Saved')
    expect(summariseResult({ alpha: 1, beta: 2 })).toBe('Returned alpha, beta')
  })

  it('handles empty and missing output honestly', () => {
    expect(summariseResult(null)).toBe('No output')
    expect(summariseResult(undefined)).toBe('No output')
    expect(summariseResult('')).toBe('Empty result')
    expect(summariseResult({})).toBe('Empty result')
  })

  it('truncates a long string instead of flooding the line', () => {
    const out = summariseResult('x'.repeat(400))
    expect(out.length).toBeLessThanOrEqual(161)
    expect(out.endsWith('…')).toBe(true)
  })
})
