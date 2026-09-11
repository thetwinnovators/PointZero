// A hypothesis is a claim that could turn out to be wrong.
//
// The old version always returned one, which meant "the evidence supports a
// specific claim about a specific group" and "we read four articles about a
// topic" produced identical-looking output. Most research lands in the second
// case, so the tests that matter most here are the refusals.

import { describe, it, expect } from 'vitest'
import { buildHypothesis, findSubject, findPain } from '../hypothesis.js'

const ev = (...claims: string[]) => claims.map((claim, i) => ({ id: `evd_${i}`, claim }))

describe('findSubject', () => {
  // One article can describe anyone. A subject appearing once is that
  // article's framing, not a finding.
  it('needs the same group in at least two sources', () => {
    expect(findSubject(['small teams cannot afford it']).subject).toBe('')
    expect(findSubject([
      'small teams cannot afford it',
      'most small teams go without',
    ]).subject).toBe('small teams')
  })

  // "Small teams" is a group you could go and sample; "teams" is everyone.
  it('prefers a group narrow enough to sample', () => {
    const s = findSubject([
      'small teams cannot afford it and teams generally struggle',
      'small teams go without, as teams often do',
    ])
    expect(s.subject).toBe('small teams')
  })

  it('counts sources, not mentions', () => {
    // Five mentions, one source.
    expect(findSubject(['founders founders founders founders founders']).subject).toBe('')
  })

  it('finds nothing in text about no one in particular', () => {
    expect(findSubject([
      'The market for compliance software is growing.',
      'Compliance spending rose again this year.',
    ]).subject).toBe('')
  })
})

describe('findPain', () => {
  it('finds a stated difficulty', () => {
    expect(findPain(['Small teams cannot afford compliance tooling at these prices']).claim)
      .toBe('cannot afford compliance tooling at these prices')
  })

  // The bug the first live output had: the capture starts with a space and
  // trimming removed it, giving "cannot affordcompliance tooling".
  it('keeps a space between the frame and what follows', () => {
    expect(findPain(['teams cannot afford compliance tooling']).claim)
      .not.toMatch(/affordcompliance/)
  })

  it('recognises several shapes of difficulty', () => {
    expect(findPain(['founders struggle to keep on top of it']).claim).toMatch(/^struggle to/)
    expect(findPain(['agencies still do this manually every month']).claim).toMatch(/^still do it manually/)
    expect(findPain(['most users give up on it within a week']).claim).toMatch(/^give up on/)
  })

  // A difficulty with nothing after it says one exists without saying about
  // what, which cannot be tested.
  it('rejects a bare difficulty with no object', () => {
    expect(findPain(['they struggle to.']).claim).toBe('')
  })

  it('finds nothing in a neutral description', () => {
    expect(findPain(['Compliance tooling is a category of software.']).claim).toBe('')
  })
})

describe('buildHypothesis', () => {
  const GOOD = ev(
    'Small teams cannot afford compliance tooling at current prices.',
    'Most small teams go without any compliance software at all.',
    'Compliance vendors price for enterprises, not small teams.',
  )

  it('builds a claim naming who it is about', () => {
    const h = buildHypothesis(GOOD, 'compliance tooling')
    expect(h.testable).toBe(true)
    expect(h.subject).toBe('small teams')
    expect(h.statement).toMatch(/^Small teams cannot afford compliance tooling/)
  })

  // The part that makes it a hypothesis rather than an assertion.
  it('says what observation would disprove it', () => {
    const h = buildHypothesis(GOOD, 'compliance tooling')
    expect(h.falsifiedIf).toBeTruthy()
    expect(h.falsifiedIf).toMatch(/small teams/)
    expect(h.falsifiedIf).toMatch(/already have a working answer/)
  })

  it('cites the evidence it was drawn from', () => {
    expect(buildHypothesis(GOOD, 'x').drawnFrom.length).toBeGreaterThan(0)
  })

  describe('and where it refuses', () => {
    // The common case, and the one the old version papered over.
    it('refuses when the evidence never names anyone', () => {
      const h = buildHypothesis(ev(
        'The compliance software market grew 12% last year.',
        'Spending on compliance tooling continues to rise.',
        'Regulation has expanded across three jurisdictions.',
      ), 'compliance tooling')
      expect(h.testable).toBe(false)
      expect(h.gaps[0]).toMatch(/never names a group/)
    })

    it('refuses when nobody is described as having a difficulty', () => {
      const h = buildHypothesis(ev(
        'Small teams are using more software than before.',
        'Small teams have grown in number across the sector.',
      ), 'small teams')
      expect(h.testable).toBe(false)
      expect(h.gaps[0]).toMatch(/does not state a difficulty/)
    })

    // It must not read as a finding. This is a report on the state of the
    // evidence, which is the honest thing to have after reading four articles
    // that did not add up to a claim.
    it('does not dress the refusal up as a conclusion', () => {
      const h = buildHypothesis(ev('The market is growing.', 'Spending rose.'), 'a topic')
      expect(h.statement).toMatch(/^No testable hypothesis yet/)
      expect(h.statement).not.toMatch(/addressable problem|there is a problem/i)
      expect(h.falsifiedIf).toBe('')
    })

    it('refuses on no evidence at all', () => {
      expect(buildHypothesis([], 'anything').testable).toBe(false)
    })

    it('is exactly as unhappy about the nav menu that started this', () => {
      const h = buildHypothesis(ev(
        'Suggested Searches • Climate Change • Artemis • Expedition 64 • Mars perseverance',
        'Home • Missions • Humans in Space • Earth • The Solar System',
      ), 'income opportunity')
      expect(h.testable).toBe(false)
    })
  })

  // Thin support does not disqualify a claim, but it changes what it is worth,
  // and the reader should be told rather than left to infer it.
  it('flags thin support even on a testable claim', () => {
    const h = buildHypothesis(ev(
      'Small teams cannot afford compliance tooling.',
      'Small teams rarely buy it.',
    ), 'x')
    expect(h.testable).toBe(true)
    expect(h.gaps.join(' ')).toMatch(/only 2 source/)
  })

  it('stops flagging once the support is there', () => {
    const h = buildHypothesis(GOOD, 'x')
    expect(h.gaps.join(' ')).not.toMatch(/thin ground/)
  })
})
