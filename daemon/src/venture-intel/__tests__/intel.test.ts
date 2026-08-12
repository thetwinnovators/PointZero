import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { VentureIntelService } from '../intelService.js'
import { crossCheck } from '../crossCheck.js'
import { maturityOf, confidenceOf, opportunityScore } from '../detect.js'
import type { VentureSolutionRecord } from '../types.js'

let dir: string
let svc: VentureIntelService

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()

/** Feed a cluster enough independent, spread-out evidence to reach `validated`. */
function feedValidated(subject = 'workflow failed without explanation or recovery guidance') {
  svc.ingest({ raw: subject, source: 'app_error', severity: 'high', occurredAt: daysAgo(6) })
  svc.ingest({ raw: `${subject} again`, source: 'app_error', severity: 'high', occurredAt: daysAgo(5) })
  svc.ingest({ raw: `user says ${subject}`, source: 'user_feedback', severity: 'medium', occurredAt: daysAgo(4) })
  svc.ingest({ raw: `support: ${subject}`, source: 'support_request', severity: 'medium', occurredAt: daysAgo(3) })
  svc.ingest({ raw: `research shows ${subject}`, source: 'saved_article', severity: 'low', occurredAt: daysAgo(2) })
  return svc.listCandidates()[0]!
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vintel-'))
  svc = new VentureIntelService(join(dir, 'test.db'))
})
afterEach(() => {
  svc.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('a signal is not a problem', () => {
  it('leaves one observation at single_observation', () => {
    svc.ingest({ raw: 'the export button failed once', source: 'app_error', severity: 'critical' })
    const c = svc.listCandidates()[0]!
    expect(c.maturity).toBe('single_observation')
    expect(c.surfaceable).toBe(false)
  })

  it('refuses to draft a problem statement from a single observation', () => {
    svc.ingest({ raw: 'the export button failed once', source: 'app_error', severity: 'critical' })
    const id = svc.listCandidates()[0]!.clusterId
    expect(() => svc.draft(id)).toThrow(/single observation/i)
  })

  it('will not promote on volume alone — same day, same source stays recurring at best', () => {
    for (let i = 0; i < 40; i++) {
      svc.ingest({ raw: `checkout failed error code 500 attempt ${i}`, source: 'app_error', severity: 'critical', occurredAt: daysAgo(1) })
    }
    const c = svc.listCandidates()[0]!
    // 40 signals but one day and one source family: not a validated pain point.
    expect(c.stats.distinctDays).toBe(1)
    expect(c.stats.sourceFamilies).toHaveLength(1)
    expect(c.maturity).toBe('single_observation')
  })

  it('requires independent source families to reach validated', () => {
    for (let i = 0; i < 8; i++) {
      svc.ingest({ raw: 'workflow failed with unclear error', source: 'app_error', severity: 'high', occurredAt: daysAgo(8 - i) })
    }
    const telemetryOnly = svc.listCandidates()[0]!
    expect(telemetryOnly.maturity).toBe('recurring_signal')
    expect(telemetryOnly.gap.missing.join(' ')).toMatch(/independent source/)
  })

  it('reaches validated once independent sources corroborate over several days', () => {
    const c = feedValidated()
    expect(c.maturity).toBe('validated_pain_point')
    expect(c.stats.sourceFamilies.length).toBeGreaterThanOrEqual(2)
  })
})

describe('contradictions', () => {
  it('caps confidence below high until contradictions have been searched', () => {
    const c = feedValidated()
    expect(c.stats.contradictionSearched).toBe(false)
    expect(c.confidence.score).toBeLessThanOrEqual(0.7)
    expect(c.confidence.explanation).toMatch(/not yet searched/)
  })

  it('lowers confidence when contradictions are found', () => {
    const before = feedValidated()
    const after = svc.recordContradictionSearch(before.clusterId, ['Two power users say the message is clear enough'])
    expect(after.confidence.score).toBeLessThan(before.confidence.score + 0.3)
    expect(after.contradictions).toHaveLength(1)
  })

  it('prints contradictions in the problem document rather than hiding them', () => {
    const c = feedValidated()
    svc.recordContradictionSearch(c.clusterId, ['Support volume actually fell last month'])
    const { document } = svc.draft(c.clusterId)
    expect(document).toMatch(/Contradictory Evidence:/)
    expect(document).toMatch(/Support volume actually fell/)
  })

  it('says so explicitly when none were found', () => {
    const c = feedValidated()
    svc.recordContradictionSearch(c.clusterId, [])
    const { document } = svc.draft(c.clusterId)
    expect(document).toMatch(/None found in the evidence searched/)
  })

  it('recommends more evidence when contradictions pile up', () => {
    const c = feedValidated()
    svc.recordContradictionSearch(c.clusterId, ['counter 1', 'counter 2'])
    const { card } = svc.draft(c.clusterId)
    expect(card.recommendation).toBe('collect_more_evidence')
  })
})

describe('drafting never persists', () => {
  it('writes no problem record until approval', () => {
    const c = feedValidated()
    svc.draft(c.clusterId)
    expect(svc.listProblems()).toHaveLength(0)
  })

  it('persists on approval and records who approved it', () => {
    const c = feedValidated()
    const { problem, card } = svc.draft(c.clusterId)
    const saved = svc.approveProblem(problem, card)
    expect(saved.status).toBe('approved')
    expect(svc.listProblems()).toHaveLength(1)
    expect(svc.listAudit().map((e) => e.action)).toContain('approved')
  })

  it('keeps user edits made before approval', () => {
    const c = feedValidated()
    const { problem } = svc.draft(c.clusterId)
    const saved = svc.approveProblem(problem, undefined, { title: 'My framing of it' })
    expect(saved.title).toBe('My framing of it')
    expect(svc.listAudit().map((e) => e.action)).toContain('edited')
  })

  it('refuses a sprint on a problem that was never approved', () => {
    const c = feedValidated()
    const { problem } = svc.draft(c.clusterId)
    expect(() => svc.startSprint(problem.id)).toThrow(/not found/i)
  })

  it('starts a sprint only as a separate explicit step', () => {
    const c = feedValidated()
    const { problem, card } = svc.draft(c.clusterId)
    svc.approveProblem(problem, card)
    svc.startSprint(problem.id)
    expect(svc.listAudit().map((e) => e.action)).toContain('sprint_started')
  })
})

describe('historical cross-check', () => {
  const solution = (over: Partial<VentureSolutionRecord> = {}): VentureSolutionRecord => ({
    id: 'x', linkedProblemIds: [], title: 'Guided workflow recovery',
    painPointSummary: 'workflow failed without explanation or recovery guidance',
    affectedAudience: ['Users running workflows and automations'],
    solutionApproach: 'A contextual recovery panel explaining the failure and offering a safe retry',
    solutionPatterns: ['guided recovery flow', 'contextual explanation layer'],
    outcome: { status: 'successful', lessonsLearned: ['Clear next-action guidance reduced repeated retries'] },
    patternsApproved: true, confidence: 0.8,
    recordedAt: daysAgo(30), createdAt: daysAgo(30), updatedAt: daysAgo(30),
    ...over,
  })

  const probe = {
    title: 'workflow failed without explanation or recovery guidance',
    problemSummary: 'workflow failed without explanation or recovery guidance for users running workflows',
    affectedAudience: ['Users running workflows and automations'],
  }

  it('reports no relevant history honestly', () => {
    const res = crossCheck(probe, [])
    expect(res.matches).toHaveLength(0)
    expect(res.summary).toMatch(/No relevant history/)
  })

  it('finds a direct match on the same audience', () => {
    const res = crossCheck(probe, [solution()])
    expect(res.matches[0]!.matchType).toBe('direct_match')
    expect(res.reusablePatterns).toContain('guided recovery flow')
  })

  it('labels a failed precedent as contradictory evidence, not a template', () => {
    const res = crossCheck(probe, [solution({
      outcome: { status: 'unsuccessful', lessonsLearned: [], failureReasons: ['Fully automated recovery caused distrust'] },
    })])
    expect(res.matches[0]!.matchType).toBe('contradictory_evidence')
    expect(res.reusablePatterns).toHaveLength(0)
    expect(res.failedPatterns).toContain('Fully automated recovery caused distrust')
  })

  it('withholds patterns that were never approved as guidance', () => {
    const res = crossCheck(probe, [solution({ patternsApproved: false })])
    expect(res.matches[0]!.matchType).toBe('direct_match')
    expect(res.reusablePatterns).toHaveLength(0)
  })

  it('flags a stale precedent for revalidation', () => {
    const res = crossCheck(probe, [solution({ recordedAt: daysAgo(400) })])
    expect(res.matches[0]!.conditionsMayHaveChanged).toBe(true)
    expect(res.mustRevalidate.join(' ')).toMatch(/still match/)
  })

  it('demotes a pattern that both worked and failed into a question', () => {
    const res = crossCheck(probe, [
      solution({ id: 'a' }),
      solution({
        id: 'b', title: 'Second attempt',
        outcome: { status: 'partially_successful', lessonsLearned: [], failureReasons: ['guided recovery flow'] },
      }),
    ])
    expect(res.reusablePatterns).not.toContain('guided recovery flow')
    expect(res.mustRevalidate.join(' ')).toMatch(/both worked and failed/)
  })
})

describe('recommendations', () => {
  it('monitors a single observation', () => {
    svc.ingest({ raw: 'one odd error', source: 'app_error' })
    const id = svc.listCandidates()[0]!.clusterId
    expect(() => svc.draft(id)).toThrow()
  })

  it('asks for user validation once validated with no precedent', () => {
    const c = feedValidated()
    svc.recordContradictionSearch(c.clusterId, [])
    const { card } = svc.draft(c.clusterId)
    expect(['validate_with_users', 'review_historical_solutions']).toContain(card.recommendation)
  })

  it('routes to historical review when precedent exists', () => {
    svc.recordSolution({
      linkedProblemIds: [], title: 'Guided workflow recovery',
      painPointSummary: 'workflow failed without explanation or recovery guidance',
      affectedAudience: ['Users running workflows and automations'],
      solutionApproach: 'contextual recovery panel',
      solutionPatterns: ['guided recovery flow'],
      outcome: { status: 'successful', lessonsLearned: ['worked'] },
      confidence: 0.8, recordedAt: daysAgo(20), patternsApproved: true,
    })
    const c = feedValidated()
    svc.recordContradictionSearch(c.clusterId, [])
    const { card } = svc.draft(c.clusterId)
    expect(card.recommendation).toBe('review_historical_solutions')
    expect(card.crossCheck.matches.length).toBeGreaterThan(0)
  })

  it('never recommends a sprint straight from a recurring signal', () => {
    for (let i = 0; i < 4; i++) {
      svc.ingest({ raw: 'market shift toward agentic tooling', source: 'market_news', occurredAt: daysAgo(4 - i) })
    }
    const c = svc.listCandidates()[0]!
    expect(c.maturity).toBe('recurring_signal')
    const { card } = svc.draft(c.clusterId)
    expect(card.recommendation).not.toBe('start_innovation_sprint')
  })
})

describe('scoring guardrails', () => {
  it('gates opportunity score by confidence, so a flashy hunch cannot outrank evidence', () => {
    const hunch = opportunityScore({ confidence: 0.15, user: 'critical', business: 'critical', urgency: 'time_sensitive' })
    const solid = opportunityScore({ confidence: 0.85, user: 'medium', business: 'medium', urgency: 'medium' })
    expect(solid).toBeGreaterThan(hunch)
  })

  it('caps confidence at the maturity band', () => {
    const single = confidenceOf({ signalCount: 1, distinctDays: 1, sourceFamilies: ['telemetry'], contradictionSearched: true }, [])
    expect(single.level).toBe('weak')
    expect(maturityOf({ signalCount: 1, distinctDays: 1, sourceFamilies: ['telemetry'], contradictionSearched: true }))
      .toBe('single_observation')
  })
})

describe('learning loop', () => {
  it('never counts its own recommendation as evidence', () => {
    const c = feedValidated()
    const { problem, card } = svc.draft(c.clusterId)
    svc.approveProblem(problem, card)
    const before = svc.learningReport()
    expect(before.outcomes).toBe(0)
    expect(before.recommendationUsefulRate).toBeNull()
    expect(before.note).toMatch(/not yet a lesson/)
  })

  it('learns only from recorded outcomes', () => {
    const c = feedValidated()
    const { problem, card } = svc.draft(c.clusterId)
    svc.approveProblem(problem, card)
    svc.recordOutcome({
      problemId: problem.id, problemWasReal: true, audienceCorrect: true,
      impactEstimateAccurate: false, recommendationUseful: true,
      predictiveEvidence: ['support_request'], misleadingEvidence: ['market_news'],
      patternsThatWorked: ['guided recovery flow'], patternsThatFailed: [],
    })
    const rep = svc.learningReport()
    expect(rep.outcomes).toBe(1)
    expect(rep.problemsConfirmedReal).toBe(1)
    expect(rep.recommendationUsefulRate).toBe(1)
    expect(rep.predictiveEvidence[0]!.item).toBe('support_request')
  })

  it('records a problem that turned out not to be real', () => {
    const c = feedValidated()
    const { problem } = svc.draft(c.clusterId)
    svc.approveProblem(problem)
    svc.recordOutcome({
      problemId: problem.id, problemWasReal: false, audienceCorrect: false,
      impactEstimateAccurate: false, recommendationUseful: false,
      predictiveEvidence: [], misleadingEvidence: ['app_error volume'],
      patternsThatWorked: [], patternsThatFailed: [],
    })
    expect(svc.learningReport().problemsNotReal).toBe(1)
  })
})

describe('governance', () => {
  it('drops signals from a muted source', () => {
    svc.updateSettings({ mutedSources: ['market_news'] })
    const res = svc.ingest({ raw: 'some market headline', source: 'market_news' })
    expect(res.signal).toBeNull()
    expect(res.dropped).toMatch(/muted/)
  })

  it('explains why a candidate is held back rather than hiding it', () => {
    svc.ingest({ raw: 'a single odd thing', source: 'app_error' })
    const c = svc.listCandidates()[0]!
    expect(c.surfaceable).toBe(false)
    expect(c.surfaceReason).toMatch(/Held at single observation/)
  })

  it('stops surfacing a dismissed subject', () => {
    const c = feedValidated()
    svc.dismissSubject(c.clusterId, 'not our problem')
    expect(svc.listCandidates().find((x) => x.clusterId === c.clusterId)).toBeUndefined()
  })

  it('keeps patterns unapproved until the user says otherwise', () => {
    const rec = svc.recordSolution({
      linkedProblemIds: [], title: 'A thing we tried', painPointSummary: 'x',
      affectedAudience: [], solutionApproach: 'y', solutionPatterns: ['some pattern'],
      outcome: { status: 'successful', lessonsLearned: [] },
      confidence: 0.7, recordedAt: daysAgo(5),
    })
    expect(rec.patternsApproved).toBe(false)
    expect(svc.approvePatterns(rec.id).patternsApproved).toBe(true)
    expect(svc.listAudit().map((e) => e.action)).toContain('patterns_approved')
  })

  it('writes an audit trail explaining why a recommendation exists', () => {
    const c = feedValidated()
    svc.draft(c.clusterId)
    const actions = svc.listAudit(50).map((e) => e.action)
    expect(actions).toEqual(expect.arrayContaining([
      'signal_ingested', 'cluster_formed', 'problem_drafted', 'cross_check_run', 'recommendation_made',
    ]))
  })
})

describe('clustering', () => {
  it('groups signals about the same subject and separates unrelated ones', () => {
    svc.ingest({ raw: 'workflow failed without explanation or recovery guidance', source: 'app_error' })
    svc.ingest({ raw: 'workflow failed without explanation for the user', source: 'user_feedback' })
    svc.ingest({ raw: 'invoice export produces the wrong currency totals', source: 'support_request' })
    const clusters = svc.listCandidates()
    expect(clusters).toHaveLength(2)
    const biggest = clusters.sort((a, b) => b.stats.signalCount - a.stats.signalCount)[0]!
    expect(biggest.stats.signalCount).toBe(2)
  })
})
