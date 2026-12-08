// The UX review's first fixes (2026-12-07): non-answers count as Unknown (F5),
// the problem statement's length guard (F2) and Home's path preview (N1).
import { describe, expect, it } from 'vitest'
import { basisOf, isNonAnswer, trackerSummary } from '../clientDiscovery.js'
import { problemLength, PROBLEM_WORDS } from '../newSprint.js'
import { phasesForIntents } from '../clientIdea.js'

describe('non-answers in Define (F5)', () => {
  it('reads "not specified" and the like as missing, but keeps real answers', () => {
    for (const v of ['Not specified in the document', 'Unknown', 'N/A', 'TBC', 'not stated', '?']) expect(isNonAnswer(v)).toBe(true)
    for (const v of ['None', 'Phone and website', 'Notably large', 'North-west England']) expect(isNonAnswer(v)).toBe(false)
  })

  it('counts a non-answer marked From client as Unknown', () => {
    const item = { clientProfile: { size: 'Not specified in the document' }, knownUnknown: { size: { state: 'known-client' } } }
    expect(basisOf(item, 'size')).toBe('unknown')
  })

  it('lists optional open facts apart, so "every fact is known" is never claimed falsely', () => {
    const t = trackerSummary({ clientProfile: {} })
    expect(t.optionalOpen.map((o) => o.key)).toContain('links')
    expect(t.worthFindingOut.map((o) => o.key)).not.toContain('links')
  })
})

describe('problem statement length (F2)', () => {
  it('flags a statement past the limit', () => {
    expect(problemLength('A short problem.').tooLong).toBe(false)
    const long = Array.from({ length: PROBLEM_WORDS + 1 }, () => 'word').join(' ')
    expect(problemLength(long)).toEqual({ words: PROBLEM_WORDS + 1, limit: PROBLEM_WORDS, tooLong: true })
  })
})

describe("Home's path preview (N1)", () => {
  it('is null with nothing curated picked', () => {
    expect(phasesForIntents([])).toBeNull()
    expect(phasesForIntents(['other'])).toBeNull()
  })

  it('gives the client tabs in order, Define first', () => {
    const r = phasesForIntents(['client'])
    expect(r.client).toBe(true)
    expect(r.phases[0].label).toBe('Define')
    expect(r.phases.map((p) => p.n)).toEqual(r.phases.map((_, i) => i + 1))
  })

  it('gives the idea phases a path uses', () => {
    const r = phasesForIntents(['validate'])
    expect(r.client).toBe(false)
    expect([...r.keys]).toEqual(expect.arrayContaining(['analyse', 'decide']))
  })
})
