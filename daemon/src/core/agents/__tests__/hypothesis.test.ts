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

  // The bug this file exists to prevent, in its most expensive form.
  //
  // buildHypothesis searched `claim` alone — the first sentence of each
  // article. Opening lines are hooks, so it found no group and no difficulty,
  // and every run ended "the evidence never names a group who has this
  // problem". Six live tasks blocked there. The evidence had been saying who
  // and what all along, one paragraph further down.
  describe('reads the passage, not only the opening sentence', () => {
    // Exactly the shape real evidence has: a hook for a claim, the substance
    // in the stored excerpt.
    const REAL_SHAPE = [
      {
        id: 'e1',
        claim: 'Let me tell you something that still blows my mind.',
        excerpt: 'Three years ago I ran a salon. Independent providers struggle to hold on to '
          + 'clients who book once and never return, and most have no way to tell who is overdue.',
      },
      {
        id: 'e2',
        claim: 'Here is what the last decade taught us about scheduling.',
        excerpt: 'Across the sector, independent providers lack a simple way to re-engage '
          + 'customers, and the ones who try do it manually from a spreadsheet.',
      },
    ]

    it('finds the group and the difficulty the excerpts state', () => {
      const h = buildHypothesis(REAL_SHAPE, 'repeat bookings')
      expect(h.testable).toBe(true)
      expect(h.subject).toMatch(/providers/i)
      expect(h.claim.length).toBeGreaterThan(0)
      expect(h.falsifiedIf).toMatch(/providers/i)
    })

    it('finds nothing when given only the claims — the old behaviour', () => {
      // Same evidence, excerpts withheld. This is what Venture Flow was
      // actually working from, and why it always reported no testable claim.
      const h = buildHypothesis(REAL_SHAPE.map(({ id, claim }) => ({ id, claim })), 'repeat bookings')
      expect(h.testable).toBe(false)
      expect(h.gaps[0]).toMatch(/never names a group/i)
    })

    it('still refuses when the passages genuinely say nothing', () => {
      const h = buildHypothesis([
        { id: 'e1', claim: 'A summary of the quarter.', excerpt: 'Revenue rose. Costs fell. The market moved.' },
        { id: 'e2', claim: 'Another note.', excerpt: 'Growth continued through the period.' },
      ], 'anything')
      expect(h.testable).toBe(false)
      // The refusal is the feature — more text must not become more license.
      expect(h.statement).toMatch(/No testable hypothesis/i)
    })

    it('tolerates a missing excerpt without throwing', () => {
      expect(() => buildHypothesis([{ id: 'e1', claim: 'x' }], 'y')).not.toThrow()
    })
  })

  // A real article, in the voice real articles use.
  //
  // "Why salons lose clients" was fetched, judged on-subject and stored — and
  // matched none of the ten third-person pain patterns, because it is written
  // to the reader. Most practical business writing is.
  describe('second-person writing', () => {
    const SALON = 'You show up early. You are talented. Your clients love the results. And yet, your chairs '
      + 'are not always full, your revenue is unpredictable, and somehow, people who visited once never '
      + 'come back. Thousands of salon and beauty business owners experience the exact same thing.'

    it('finds a difficulty stated as "you are losing…" rather than "they struggle to…"', () => {
      expect(findPain([SALON]).claim.length).toBeGreaterThan(0)
    })

    it('reaches a testable hypothesis from two such articles', () => {
      const h = buildHypothesis([
        { id: 'e1', claim: 'You show up early.', excerpt: SALON },
        {
          id: 'e2',
          claim: 'Booking should be simple.',
          excerpt: 'Most salon owners cannot see which clients are overdue, so people who visited '
            + 'once never come back and the owners never find out why.',
        },
      ], 'repeat bookings')
      expect(h.testable).toBe(true)
      expect(h.subject).toMatch(/salon|owners|clients/i)
    })

    it('still prefers a third-person statement, which names the group as well', () => {
      const h = buildHypothesis([
        {
          id: 'e1', claim: 'A study of the sector.',
          excerpt: 'Independent providers struggle to re-engage lapsed clients. You are losing revenue.',
        },
        {
          id: 'e2', claim: 'Another look.',
          excerpt: 'Independent providers struggle to keep a rebooking habit going.',
        },
      ], 'rebooking')
      // "struggle to" is tried before the second-person patterns.
      expect(h.claim).toMatch(/struggle to/i)
    })
  })

  // A hypothesis reached Flow Lab reading "Clients are losing Clients Zenoti
  // gives you tools for automated campaigns, email". Every stage behaved: the
  // page was on subject, the pattern matched, the verdict weighed real
  // evidence. The claim was a vendor's feature list, captured because it
  // happened to follow the word "losing".
  describe('product copy is not a problem statement', () => {
    it('refuses a captured phrase that is really a feature list', () => {
      const copy = 'Stop losing Clients Zenoti gives you tools for automated campaigns, email and SMS'
      expect(findPain([copy]).claim).toBe('')
    })

    it('still accepts an ordinary sentence using the same words', () => {
      const prose = 'Salon owners are losing clients who never rebook after a first visit.'
      expect(findPain([prose]).claim.length).toBeGreaterThan(0)
    })

    it('does not let product copy become a testable hypothesis', () => {
      const h = buildHypothesis([
        {
          id: 'e1', claim: 'Retention matters.',
          excerpt: 'Salon owners know this. Stop losing Clients Zenoti Marketing Suite Automated Campaigns Email SMS',
        },
        {
          id: 'e2', claim: 'More on retention.',
          excerpt: 'Salon owners see the same thing. Zenoti Marketing Suite Automated Campaigns Email SMS Reports',
        },
      ], 'rebooking')
      expect(h.testable).toBe(false)
    })
  })
})