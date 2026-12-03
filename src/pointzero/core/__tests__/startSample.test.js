// The start page's samples (user, 2026-12-03): Show me opens the start
// filled in at a later step, so controls there are always shown in context.
import { describe, it, expect } from 'vitest'
import { startSample, START_SAMPLES } from '../startSample.js'
import { validateNewSprint, proposeTitle } from '../newSprint.js'
import { inferProjectType } from '../questionnaire.js'
import { outputOf } from '../outputs.js'

describe('startSample', () => {
  it('is null for anything that is not a sample', () => {
    expect(startSample(null)).toBeNull()
    expect(startSample('nope')).toBeNull()
  })
  it.each(START_SAMPLES)('%s: a statement that passes the start check, at the right step', (name) => {
    const s = startSample(name)
    expect(validateNewSprint({ title: proposeTitle(s.statement), statement: s.statement }).ok).toBe(true)
    expect(s.step).toBe(name.endsWith('path') ? 'path' : 'questions')
    const all = { ...s.fromStart, ...s.answers, ...(s.typeChoice ? { projectType: { value: s.typeChoice, by: 'you' } } : {}) }
    expect(inferProjectType(all).type).toBe(name.startsWith('client') ? 'client' : 'idea')
  })
  it('the path samples start with outputs chosen, all from the catalog', () => {
    for (const name of ['path', 'client-path']) {
      const s = startSample(name)
      expect(s.selection.length).toBeGreaterThan(0)
      expect(s.selection.every((k) => outputOf(k))).toBe(true)
    }
  })
})
