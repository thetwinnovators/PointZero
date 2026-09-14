// Whether a finding is ready to be built from.
//
// Almost all of these assert a refusal, and that is the shape of the feature. A
// handoff is a specific, confident, copy-ready document; the moment one exists
// the question stops being "is this true" and becomes "when can we ship it". So
// the gate has to be strict enough that an association never produces one, and
// the tests are mostly about the cases where it must not.

import { describe, it, expect } from 'vitest'
import {
  assessReadiness, buildHandoff, buildHandoffs, areaFor, handoffStrings,
  INSPECTION_INSTRUCTION, HANDOFF_CONSTRAINTS, NOT_READY_BLOCK, MIN_ACTIONABLE_SAMPLE,
} from '../handoff.js'
import { POSCHI_SCOPE, type PoschiIntelligenceReport, type ReportCriticReview } from '../types.js'

const REVIEW = (over: Partial<ReportCriticReview> = {}): ReportCriticReview => ({
  recommendation: 'proceed',
  confidence: 0.85,
  checks: [{ name: 'sample size', passed: true, detail: '318 records.' }],
  causalConfidence: 'controlled',
  framing: 'likely_cause',
  nextBestTest: 'Repeat it on a different cohort.',
  ...over,
})

const REPORT = (over: Partial<PoschiIntelligenceReport> = {}): PoschiIntelligenceReport => ({
  id: 'prep_1', domainScope: POSCHI_SCOPE, version: 1,
  title: 'Poschi Intelligence Report',
  period: { start: '2026-09-06', end: '2026-09-13', timezone: 'Europe/London' },
  classification: 'internal_business_intelligence', privacyLevel: 'aggregate_only',
  executiveSummary: 'Activation fell to 42%.',
  observations: [{
    title: 'Activation is down', summary: 'Of providers who registered, 42% reached a first booking.',
    confidence: 0.6, evidenceLevel: 'observation',
    metric: 'provider_activation_rate', currentValue: 0.42, comparisonValue: 0.61,
    trend: 'down', sampleSize: 318,
  }],
  recommendations: [{
    action: 'Trial a guided activation checklist for newly registered providers',
    priority: 'high', requiresApproval: true,
  }],
  limitations: ['Product data records what providers did, not why.'],
  possibleConfounders: ['Cohort maturity.'],
  dataQuality: ['Offline bookings are not counted.'],
  criticReview: REVIEW(),
  sourceResourceKeys: ['provider_activation'],
  state: 'ready_for_owner_review',
  createdByAgentId: 'poschi-intelligence',
  createdAt: '2026-09-13T00:00:00.000Z', updatedAt: '2026-09-13T00:00:00.000Z',
  ...over,
})

const readiness = (report: PoschiIntelligenceReport, approved = false) =>
  assessReadiness({ report, recommendation: report.recommendations[0]!, ownerApprovedScope: approved })

// ── The refusals ─────────────────────────────────────────────────────────────

describe('findings that must not produce a handoff', () => {
  it('refuses a correlation, because it does not prove causation', () => {
    const r = readiness(REPORT({ criticReview: REVIEW({ causalConfidence: 'correlational', framing: 'association' }) }))
    // Not "not_ready" — an association earns an experiment. What it must never
    // earn is an implementation request.
    expect(r.kind).toBe('validation_experiment')
    expect(r.kind).not.toBe('implementation_planning')
    expect(r.kind).not.toBe('approved_implementation')
  })

  it('refuses an anecdote outright', () => {
    for (const causalConfidence of ['none', 'anecdotal'] as const) {
      const r = readiness(REPORT({ criticReview: REVIEW({ causalConfidence, framing: 'observation' }) }))
      expect(r.kind, causalConfidence).toBe('not_ready')
    }
  })

  it('refuses whatever the ladder says when the Critic objected', () => {
    for (const recommendation of ['do_not_proceed', 'revise', 'research_more'] as const) {
      // Controlled evidence, and still refused: a review that says "revise" has
      // found something the ladder does not measure.
      const r = readiness(REPORT({ criticReview: REVIEW({ recommendation }) }))
      expect(r.kind, recommendation).toBe('not_ready')
    }
  })

  it('refuses a report with no review at all', () => {
    const r = readiness(REPORT({ criticReview: undefined }))
    expect(r.kind).toBe('not_ready')
    expect(r.reason).toMatch(/No Critic review/)
  })

  // A controlled experiment over eight people is still eight people.
  it('refuses a sample too small to act on, however strong the design', () => {
    const report = REPORT({
      observations: [{ ...REPORT().observations[0]!, sampleSize: 8 }],
      criticReview: REVIEW(),
    })
    const r = readiness(report)
    expect(r.kind).toBe('not_ready')
    expect(r.reason).toMatch(new RegExp(String(MIN_ACTIONABLE_SAMPLE)))
  })

  it('refuses when no observation states a sample size', () => {
    const report = REPORT({ observations: [{ ...REPORT().observations[0]!, sampleSize: null }] })
    const r = readiness(report)
    expect(r.kind).toBe('not_ready')
    expect(r.reason).toMatch(/no observation states a sample size/i)
  })

  it('gives a specific next step, never "do more research"', () => {
    const r = readiness(REPORT({ criticReview: REVIEW({ recommendation: 'research_more',
      checks: [{ name: 'source diversity', passed: false, detail: 'All evidence comes from 1 domain.' }] }) }))
    expect(r.nextStep).toContain('source diversity')
  })
})

describe('the not-ready block', () => {
  const handoff = () => buildHandoff(
    REPORT({ criticReview: REVIEW({ causalConfidence: 'anecdotal' }) }),
    REPORT().recommendations[0]!,
  )

  it('reproduces the required wording exactly', () => {
    expect(handoff().prompt.startsWith(NOT_READY_BLOCK)).toBe(true)
  })

  it('carries a recommended next step after it', () => {
    const p = handoff().prompt
    expect(p).toContain('Recommended Next Step:')
    expect(p.split('Recommended Next Step:')[1]!.trim().length).toBeGreaterThan(10)
  })

  // A refusal that read like an implementation brief would defeat the point.
  it('contains no implementation instructions at all', () => {
    const p = handoff().prompt
    expect(p).not.toContain(INSPECTION_INSTRUCTION)
    expect(p).not.toContain(HANDOFF_CONSTRAINTS)
    expect(p).not.toMatch(/SUCCESS CRITERIA|REQUIRED TESTS|ROLLBACK/)
  })
})

// ── The handoffs that are produced ───────────────────────────────────────────

describe('a validation experiment handoff', () => {
  const h = () => buildHandoff(
    REPORT({ criticReview: REVIEW({ causalConfidence: 'correlational', framing: 'association' }) }),
    REPORT().recommendations[0]!,
  )

  it('says plainly it is not a feature request', () => {
    const p = h().prompt
    expect(p).toContain('Validation Experiment Handoff')
    expect(p).toContain('NOT a request to build a permanent feature')
  })

  it('requires random assignment, because self-selection is the confound', () => {
    expect(h().prompt).toMatch(/randomly chosen group/)
    expect(h().prompt).toMatch(/self-selects/)
  })

  it('forbids building the permanent version', () => {
    expect(h().prompt).toMatch(/Do not build the permanent version/)
    expect(h().prompt).toMatch(/Do not enable it for everyone/)
  })
})

describe('an implementation planning handoff', () => {
  const h = () => buildHandoff(REPORT(), REPORT().recommendations[0]!)

  it('is what controlled evidence without approval produces', () => {
    expect(h().readiness.kind).toBe('implementation_planning')
  })

  it('forbids writing production code before returning a plan', () => {
    const p = h().prompt
    expect(p).toContain('Do NOT write production code yet')
    expect(p).toContain('Do not write production code before returning the plan.')
  })
})

describe('an approved implementation handoff', () => {
  const h = () => buildHandoff(REPORT(), REPORT().recommendations[0]!, { ownerApprovedScope: true })

  it('is produced only when the owner approved the scope', () => {
    expect(h().readiness.kind).toBe('approved_implementation')
    // Without the flag, the same report plans rather than implements.
    expect(buildHandoff(REPORT(), REPORT().recommendations[0]!).readiness.kind).toBe('implementation_planning')
  })

  it('drops the "no production code" line, since it is approved', () => {
    expect(h().prompt).not.toContain('Do not write production code before returning the plan.')
  })
})

// ── What every handoff must carry ────────────────────────────────────────────

describe('every generated handoff', () => {
  const generated = () => [
    buildHandoff(REPORT({ criticReview: REVIEW({ causalConfidence: 'correlational', framing: 'association' }) }),
      REPORT().recommendations[0]!),
    buildHandoff(REPORT(), REPORT().recommendations[0]!),
    buildHandoff(REPORT(), REPORT().recommendations[0]!, { ownerApprovedScope: true }),
  ]

  it('carries the inspection instruction verbatim', () => {
    for (const h of generated()) {
      expect(h.prompt, h.readiness.kind).toContain(INSPECTION_INSTRUCTION)
    }
  })

  it('carries the constraints verbatim', () => {
    for (const h of generated()) {
      expect(h.prompt, h.readiness.kind).toContain(HANDOFF_CONSTRAINTS)
    }
  })

  it('states the evidence, period, baseline, sample size and limitations', () => {
    for (const h of generated()) {
      expect(h.prompt).toContain('2026-09-06 to 2026-09-13')
      expect(h.prompt).toMatch(/baseline: 61%/)
      expect(h.prompt).toMatch(/sample size: 318/)
      expect(h.prompt).toMatch(/Data-quality limitations/)
      expect(h.prompt).toMatch(/finding type: observation/)
    }
  })

  it('states the Critic review, confounders and unresolved questions', () => {
    for (const h of generated()) {
      expect(h.prompt).toMatch(/FLOW CRITIC REVIEW/)
      expect(h.prompt).toMatch(/Possible confounders/)
      expect(h.prompt).toMatch(/prompts to answer, not detected facts/)
    }
  })

  it('names the affected group and the product area', () => {
    for (const h of generated()) {
      expect(h.prompt).toMatch(/Affected group:/)
      expect(h.prompt).toMatch(/providers who registered/)
    }
  })

  it('stays inside business:poschi and says it starts nothing', () => {
    for (const h of generated()) {
      expect(h.prompt).toContain('business:poschi')
      expect(h.prompt).toMatch(/does not start any work/)
      expect(h.prompt).toMatch(/does not create a branch/)
    }
  })
})

// The constraint the whole document turns on.
describe('inventing codebase details', () => {
  const all = () => [
    buildHandoff(REPORT({ criticReview: REVIEW({ causalConfidence: 'correlational', framing: 'association' }) }),
      REPORT().recommendations[0]!),
    buildHandoff(REPORT(), REPORT().recommendations[0]!, { ownerApprovedScope: true }),
  ]

  it('names no file, route, table, component or analytics event', () => {
    // An invented detail reads as a fact to whoever implements it, which is
    // worse than no detail at all.
    const invented = [
      /\b\w+\.(tsx?|jsx?|vue|svelte|rb|py|go)\b/,      // a filename
      /\bGET |\bPOST |\bPUT |\bDELETE /,                // an HTTP route
      /\bCREATE TABLE\b|\bSELECT .+ FROM\b/i,           // SQL
      /\/api\//,                                        // an API path
      /\b[a-z]+_(created|clicked|viewed|submitted)\b/,   // an analytics event name
    ]
    for (const h of all()) {
      for (const re of invented) {
        expect(h.prompt, `${h.readiness.kind} matched ${re}`).not.toMatch(re)
      }
    }
  })

  it('tells the reader to find the details themselves', () => {
    for (const h of all()) {
      expect(h.prompt).toMatch(/Identify these from the repository|WHAT TO INSPECT FIRST/)
      expect(h.prompt).toContain('Do not invent missing technical details.')
    }
  })
})

describe('describing the area without naming code', () => {
  it('recognises the activation journey', () => {
    expect(areaFor(['provider_activation'], 'checklist').area).toMatch(/first confirmed booking/)
  })

  it('recognises cancellations and retention', () => {
    expect(areaFor(['cancellations'], '').area).toMatch(/cancelled or missed/)
    expect(areaFor(['provider_retention'], '').area).toMatch(/brings a provider or client back/)
  })

  // Payments are the area the constraints most want left alone, so the
  // description says so rather than quietly describing them as fair game.
  it('warns when the area touches money', () => {
    expect(areaFor(['deposits'], '').area).toMatch(/forbid changing payment behaviour/)
  })

  it('refuses to guess for an unrecognised resource', () => {
    expect(areaFor(['some_new_metric'], '').area).toMatch(/rather than assuming/)
  })
})

describe('the PII gate sees the handoff text', () => {
  it('exposes every generated string for scanning', () => {
    const strings = handoffStrings(buildHandoffs(REPORT()))
    const joined = strings.map(([, v]) => v).join(' ')
    expect(strings.length).toBeGreaterThan(0)
    // The prompt itself, not merely the label, must be scannable — it is the
    // part that would carry a leaked address.
    expect(joined).toContain('WHAT TO INSPECT FIRST')
    expect(strings.some(([k]) => k.endsWith('.prompt'))).toBe(true)
  })
})

describe('handoff prompts carry the repository context', () => {
  const OPTS = {
    repoPaths: ['apps/web/src/onboarding/**'],
    featureFlag: 'provider_onboarding_v2',
    constraints: ['One developer.', 'No database migrations this quarter.'],
  }

  it('names the files to look at', () => {
    expect(buildHandoffs(REPORT(), OPTS)[0]!.prompt).toContain('apps/web/src/onboarding/**')
  })

  // A staged rollout is the only thing that can lift a finding above
  // correlation, and it needs the flag to go through.
  it('names the feature flag that would gate a staged rollout', () => {
    expect(buildHandoffs(REPORT(), OPTS)[0]!.prompt).toContain('provider_onboarding_v2')
  })

  it('carries the owner constraints, so it cannot propose work they cannot do', () => {
    expect(buildHandoffs(REPORT(), OPTS)[0]!.prompt).toContain('No database migrations this quarter.')
  })

  it('still builds a prompt with no repository context at all', () => {
    const h = buildHandoffs(REPORT())[0]!
    expect(h.prompt.length).toBeGreaterThan(100)
    expect(h.prompt).not.toContain('undefined')
  })

  // Repository detail differs per recommendation, because each came from a
  // different lever, so it travels on the recommendation itself.
  it('takes the repo paths off the recommendation when none are passed', () => {
    const report = REPORT({
      recommendations: [{
        action: 'Instrument the onboarding funnel', priority: 'high', requiresApproval: true,
        repoPaths: ['apps/web/src/signup/**'], featureFlag: 'signup_v3',
      }],
    })
    const h = buildHandoffs(report, { constraints: ['One developer.'] })[0]!
    expect(h.prompt).toContain('apps/web/src/signup/**')
    expect(h.prompt).toContain('signup_v3')
    expect(h.prompt).toContain('One developer.')
  })

  // A not-ready handoff is a fixed refusal. Adding repository detail would make
  // a refusal read like a brief.
  it('leaves the not-ready block untouched', () => {
    const h = buildHandoffs(REPORT({ criticReview: undefined }), OPTS)[0]!
    expect(h.readiness.kind).toBe('not_ready')
    expect(h.prompt).toContain('Not Ready for Implementation')
    expect(h.prompt).not.toContain('apps/web/src/onboarding/**')
  })
})
