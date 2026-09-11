// The failure these guard against, concretely.
//
// Poschi's booking data will say that providers without a deposit policy have
// more no-shows. Two readings fit that observation exactly: deposits prevent
// no-shows, and providers who already have reliable clients never bother
// setting one. Only the first survives actually changing the policy, and only
// the second costs nothing to be wrong about.
//
// Product decisions get made on the first reading constantly, and the data
// looks identical either way. So these tests are about a ceiling: no amount of
// clean observational data may license a causal claim.

import { describe, it, expect } from 'vitest'
import {
  assessCausality, mayClaimCause, containsCausalLanguage, reframe, CAUSAL_ORDER,
} from '../causal.js'
import {
  confoundersFor, alternativeExplanationsFor, dataQualityLimitsFor, nextBestTestFor,
} from '../reviewDetail.js'
import { runChecks, recommendationFrom } from '../flowCriticAgent.js'

const ev = (over: Partial<{ kind: string; sourceRef: string; stance: string }> = {}) => ({
  kind: 'application_data' as any,
  sourceRef: 'poschi:bookings',
  stance: 'supports' as any,
  reliability: 0.8,
  claim: 'Providers without a deposit policy have a higher no-show rate.',
  ...over,
}) as any

describe('causal ceiling', () => {
  it('caps product data at correlational, however much of it there is', () => {
    const lots = Array.from({ length: 500 }, (_, i) => ev({ sourceRef: `poschi:bookings#${i}` }))
    const a = assessCausality(lots)
    expect(a.confidence).toBe('correlational')
    expect(a.framing).toBe('association')
    expect(mayClaimCause(a)).toBe(false)
    // And it says why, for someone about to argue with it.
    expect(a.reasons.join(' ')).toMatch(/what people did/i)
  })

  it('treats one source as a single observation however many records it holds', () => {
    const a = assessCausality([ev(), ev(), ev(), ev()])
    // Ten rows from one table are one observation of one system.
    expect(a.confidence).toBe('anecdotal')
    expect(mayClaimCause(a)).toBe(false)
  })

  it('reaches controlled only when a controlled comparison is stated', () => {
    const results = [
      ev({ kind: 'experiment_result', sourceRef: 'experiment:1' }),
      ev({ kind: 'experiment_result', sourceRef: 'experiment:2' }),
    ]
    expect(assessCausality(results, { hasControlledOutcome: true }).confidence).toBe('controlled')
    expect(mayClaimCause(assessCausality(results, { hasControlledOutcome: true }))).toBe(true)

    // Absent the flag it is a before-and-after, not a control. Defaulting the
    // safe way understates a real finding rather than licensing a false one.
    const uncontrolled = assessCausality(results)
    expect(uncontrolled.confidence).toBe('quasi_experimental')
    expect(mayClaimCause(uncontrolled)).toBe(false)
  })

  it('says nothing at all when there is no evidence', () => {
    const a = assessCausality([])
    expect(a.confidence).toBe('none')
    expect(a.framing).toBe('no_claim')
  })

  it('always names what would move it up a rung', () => {
    for (const kind of ['application_data', 'experiment_result', 'web_source']) {
      const a = assessCausality([ev({ kind, sourceRef: 'a' }), ev({ kind, sourceRef: 'b' })])
      expect(a.toStrengthen.length, kind).toBeGreaterThan(0)
      expect(CAUSAL_ORDER).toContain(a.confidence)
    }
  })
})

describe('causal language', () => {
  it('recognises the words that assert a cause', () => {
    for (const s of [
      'Deposits reduce no-shows',
      'No-shows are caused by missing deposit policies',
      'Setting a deposit leads to better attendance',
      'The policy drives retention',
      'Onboarding improves activation',
      'Reminders prevent cancellations',
    ]) {
      expect(containsCausalLanguage(s), s).toBe(true)
    }
  })

  it('leaves an association alone', () => {
    for (const s of [
      'Providers without a deposit policy have more no-shows',
      'No-show rate is higher among first-time customers',
      'Activation and referral source appear related',
    ]) {
      expect(containsCausalLanguage(s), s).toBe(false)
    }
  })

  it('restates a causal claim at the strength the evidence carries', () => {
    const a = assessCausality([ev({ sourceRef: 'a' }), ev({ sourceRef: 'b' })])
    const out = reframe('Deposits reduce no-shows', a)
    expect(out).toMatch(/Associated, not shown to cause/i)
    // The original survives inside it — the reader can see what was claimed.
    expect(out).toContain('Deposits reduce no-shows')
  })

  it('leaves a claim alone when the evidence earns it', () => {
    const a = assessCausality(
      [ev({ kind: 'experiment_result', sourceRef: 'x' })],
      { hasControlledOutcome: true },
    )
    expect(reframe('Deposits reduce no-shows', a)).toBe('Deposits reduce no-shows')
  })
})

describe('the Critic on a Poschi-shaped claim', () => {
  const poschiEvidence = [
    ev({ sourceRef: 'poschi:bookings' }),
    ev({ sourceRef: 'poschi:providers' }),
    ev({ sourceRef: 'poschi:cancellations', stance: 'contradicts' }),
  ]

  it('fails a causal claim built on observational data', () => {
    const findings = runChecks(poschiEvidence, 0.6, { claim: 'Deposits reduce no-shows' })
    const causal = findings.find((f) => f.check === 'causal claim is earned')!
    expect(causal.passed).toBe(false)
    expect(causal.detail).toMatch(/may be stated as an association, not as a cause/i)
  })

  it('sends it to revise, not research_more', () => {
    const findings = runChecks(poschiEvidence, 0.6, { claim: 'Deposits reduce no-shows' })
    // More of the same evidence cannot fix a claim that is the wrong shape.
    expect(recommendationFrom(findings)).toBe('revise')
  })

  it('passes the same data with the claim stated as an association', () => {
    const findings = runChecks(
      poschiEvidence, 0.6,
      { claim: 'Providers without a deposit policy have a higher no-show rate' },
    )
    expect(findings.find((f) => f.check === 'causal claim is earned')!.passed).toBe(true)
  })

  it('allows the causal claim once a controlled outcome backs it', () => {
    const controlled = [
      ev({ kind: 'experiment_result', sourceRef: 'experiment:deposit-a' }),
      ev({ kind: 'experiment_result', sourceRef: 'experiment:deposit-b' }),
      ev({ kind: 'experiment_result', sourceRef: 'experiment:deposit-c', stance: 'contradicts' }),
    ]
    const findings = runChecks(controlled, 0.6, {
      claim: 'Deposits reduce no-shows', hasControlledOutcome: true,
    })
    expect(findings.find((f) => f.check === 'causal claim is earned')!.passed).toBe(true)
  })
})

describe('thin data', () => {
  it('names a small sample as a limit on any rate computed from it', () => {
    const limits = dataQualityLimitsFor({
      causal: 'correlational', fromProductData: true, redactedFields: 0, sampleSize: 8,
    })
    expect(limits.join(' ')).toMatch(/8 record\(s\).*ordinary variation/i)
  })

  it('distinguishes an unstated sample size from a small one', () => {
    const unstated = dataQualityLimitsFor({
      causal: 'correlational', fromProductData: true, redactedFields: 0, sampleSize: null,
    })
    // "We don't know how many" and "there were 8" are different facts.
    expect(unstated.join(' ')).toMatch(/was not stated/i)
    expect(unstated.join(' ')).not.toMatch(/ordinary variation/i)
  })

  it('says redacted fields are withheld, not absent', () => {
    const limits = dataQualityLimitsFor({
      causal: 'correlational', fromProductData: true, redactedFields: 12, sampleSize: 500,
    })
    expect(limits.join(' ')).toMatch(/not evidence that Poschi does not hold them/i)
  })

  it('warns that product data only sees who reached the instrumented step', () => {
    const limits = dataQualityLimitsFor({
      causal: 'correlational', fromProductData: true, redactedFields: 0, sampleSize: 900,
    })
    expect(limits.join(' ')).toMatch(/dropped out earlier is invisible/i)
  })

  it('reports an anecdote as consistent with almost anything', () => {
    expect(alternativeExplanationsFor('x', 'anecdotal').join(' ')).toMatch(/one observation is consistent/i)
  })
})

describe('confounders', () => {
  it('raises seasonality and service mix for a no-show claim', () => {
    const c = confoundersFor('Providers without a deposit have more no-shows', 'correlational').join(' ')
    expect(c).toMatch(/Seasonality/i)
    expect(c).toMatch(/Selection/i)
  })

  it('raises cohort maturity and survivorship for an activation claim', () => {
    const c = confoundersFor('New providers are not reaching their first booking', 'correlational').join(' ')
    expect(c).toMatch(/Cohort maturity/i)
    expect(c).toMatch(/Survivorship/i)
  })

  it('raises tenure mix for a retention claim', () => {
    expect(confoundersFor('Providers are losing repeat clients', 'correlational').join(' '))
      .toMatch(/Tenure mix/i)
  })

  it('raises none for a controlled comparison, which is what rules them out', () => {
    // Listing them anyway would teach the reader to skip the list.
    expect(confoundersFor('Deposits reduce no-shows', 'controlled')).toEqual([])
  })

  it('caps the list, because one nobody finishes protects nobody', () => {
    const c = confoundersFor(
      'no-show deposit pricing activation onboarding retention churn marketing campaign',
      'correlational',
    )
    expect(c.length).toBeLessThanOrEqual(6)
    expect(new Set(c).size).toBe(c.length)
  })
})

describe('next best test', () => {
  it('asks for random assignment when the data is only correlational', () => {
    expect(nextBestTestFor('correlational', 'x')).toMatch(/randomly chosen half/i)
  })

  it('asks for a held-back group after a before-and-after', () => {
    expect(nextBestTestFor('quasi_experimental', 'x')).toMatch(/held back|hold back/i)
  })

  it('asks for a second source after a single observation', () => {
    expect(nextBestTestFor('anecdotal', 'x')).toMatch(/second, independently gathered source/i)
  })
})
