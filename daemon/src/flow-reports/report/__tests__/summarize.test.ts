// The executive summary, and the number at the top of it.
//
// The overall score is the sentence most readers keep, so it has to be a
// function of the findings rather than a judgement typed into a template. Two
// properties matter more than the arithmetic:
//
//   - A section nobody could assess must not drag the score down. Scoring a
//     not-applicable marketplace as zero would punish a project for not being
//     a marketplace.
//   - The score must keep distinguishing. The first version subtracted a fixed
//     penalty per finding and hit the floor at nine, so a section with nine
//     problems and one with forty both read as 0.

import { describe, it, expect } from 'vitest'
import { sectionScore, summarizeRun } from '../summarize.js'
import type { Finding, ReportSectionResult, Severity } from '../../types.js'

const finding = (severity: Severity, over: Partial<Finding> = {}): Finding => ({
  id: `f-${Math.random().toString(36).slice(2, 8)}`,
  category: 'security_qa',
  title: `A ${severity} finding`,
  summary: 's', severity, confidence: 'high', status: 'open',
  impact: 'i', recommendation: 'r', rationale: 'ra',
  evidence: [], claudeCodePrompts: [], ...over,
})

const section = (over: Partial<ReportSectionResult> = {}): ReportSectionResult => ({
  category: 'security_qa', status: 'completed', score: 80,
  summary: '', findings: [], limitations: [], ...over,
})

describe('a section score that keeps distinguishing', () => {
  it('falls as findings accumulate', () => {
    const one = sectionScore([finding('high')])!
    const three = sectionScore([finding('high'), finding('high'), finding('high')])!
    expect(three).toBeLessThan(one)
  })

  // The bug this replaced: nine findings and forty both scored 0, so the
  // number stopped saying anything exactly where a reader most wants it to.
  it('still separates a bad section from a much worse one', () => {
    const nine = sectionScore(Array.from({ length: 9 }, () => finding('high')))!
    const forty = sectionScore(Array.from({ length: 40 }, () => finding('high')))!
    expect(nine).toBeGreaterThan(forty)
    expect(nine - forty).toBeGreaterThan(2)
  })

  it('weighs a critical finding more heavily than a low one', () => {
    expect(sectionScore([finding('critical')])!).toBeLessThan(sectionScore([finding('low')])!)
  })

  it('ignores informational findings, which are observations rather than faults', () => {
    expect(sectionScore([finding('info'), finding('info')])).toBeNull()
  })

  it('returns null for no findings, because that is not the same as perfect', () => {
    expect(sectionScore([])).toBeNull()
  })

  it('stays within range', () => {
    const many = Array.from({ length: 500 }, () => finding('critical'))
    const s = sectionScore(many)!
    expect(s).toBeGreaterThanOrEqual(0)
    expect(s).toBeLessThanOrEqual(100)
  })
})

describe('the overall score', () => {
  // Two ordinary sections, so this tests the average rather than the weighting.
  // Security, reliability and compliance count double, which the weighting test
  // below covers separately.
  it('averages the sections that produced one', () => {
    const s = summarizeRun([
      section({ category: 'seo', score: 90, findings: [finding('low')] }),
      section({ category: 'monetization', score: 50, findings: [finding('high')] }),
    ], { filesScanned: 10, filesSkipped: 0, truncated: false, limitsHit: [] })
    expect(s.overallScore).toBe(70)
  })

  // Punishing a project for not being a marketplace is the clearest way to
  // make the number meaningless.
  it('excludes a not-applicable section rather than scoring it zero', () => {
    const s = summarizeRun([
      section({ category: 'seo', score: 90, findings: [finding('low')] }),
      section({ category: 'monetization', score: 90, findings: [finding('low')] }),
      section({ category: 'product_intel', score: 90, findings: [finding('low')] }),
      section({ category: 'marketplace_health', status: 'not_applicable', score: null }),
    ], { filesScanned: 10, filesSkipped: 0, truncated: false, limitsHit: [] })
    expect(s.overallScore).toBe(90)
  })

  it('excludes a failed section, which is an absence of evidence not a bad result', () => {
    const s = summarizeRun([
      section({ category: 'seo', score: 90, findings: [finding('low')] }),
      section({ category: 'product_intel', score: 90, findings: [finding('low')] }),
      section({ category: 'role_journeys', score: 90, findings: [finding('low')] }),
      section({ category: 'monetization', status: 'failed', score: null, reason: 'threw' }),
    ], { filesScanned: 10, filesSkipped: 0, truncated: false, limitsHit: [] })
    expect(s.overallScore).toBe(90)
  })

  // The guard that caught the fixtures above: an average of one or two
  // sections out of ten would read as a verdict on the whole repository.
  it('withholds a score when only a couple of sections were assessed', () => {
    const s = summarizeRun([
      section({ category: 'seo', score: 90, findings: [finding('low')] }),
      section({ category: 'monetization', status: 'not_applicable', score: null }),
      section({ category: 'compliance', status: 'failed', score: null }),
      section({ category: 'security_qa', status: 'failed', score: null }),
    ], { filesScanned: 10, filesSkipped: 0, truncated: false, limitsHit: [] })
    expect(s.overallScore).toBeNull()
  })

  it('weighs security and reliability above the rest', () => {
    const securityBad = summarizeRun([
      section({ category: 'security_qa', score: 20, findings: [finding('critical')] }),
      section({ category: 'seo', score: 90, findings: [finding('low')] }),
    ], { filesScanned: 10, filesSkipped: 0, truncated: false, limitsHit: [] })
    const seoBad = summarizeRun([
      section({ category: 'security_qa', score: 90, findings: [finding('low')] }),
      section({ category: 'seo', score: 20, findings: [finding('critical')] }),
    ], { filesScanned: 10, filesSkipped: 0, truncated: false, limitsHit: [] })
    expect(securityBad.overallScore!).toBeLessThan(seoBad.overallScore!)
  })

  it('refuses a score when too little was assessed to mean anything', () => {
    const s = summarizeRun([
      section({ category: 'seo', score: 90, findings: [finding('low')] }),
      section({ category: 'compliance', status: 'not_applicable', score: null }),
      section({ category: 'security_qa', status: 'failed', score: null }),
    ], { filesScanned: 10, filesSkipped: 0, truncated: false, limitsHit: [] })
    expect(s.overallScore).toBeNull()
    expect(s.scoreExplanation).toMatch(/not enough|insufficient/i)
  })

  it('always explains how the number was reached', () => {
    const s = summarizeRun([
      section({ category: 'seo', score: 90, findings: [finding('low')] }),
      section({ category: 'security_qa', score: 80, findings: [finding('medium')] }),
      section({ category: 'compliance', score: 70, findings: [finding('medium')] }),
    ], { filesScanned: 10, filesSkipped: 0, truncated: false, limitsHit: [] })
    expect(s.scoreExplanation).toBeTruthy()
    expect(s.scoreExplanation).toMatch(/section/i)
  })
})

describe('what the summary carries', () => {
  const run = () => summarizeRun([
    section({
      category: 'security_qa', score: 40,
      findings: [finding('critical', { title: 'Unauthenticated write' }), finding('low')],
    }),
    section({
      category: 'seo', score: 85,
      findings: [finding('medium', { title: 'No meta description' })],
    }),
    section({ category: 'marketplace_health', status: 'not_applicable', score: null }),
  ], { filesScanned: 120, filesSkipped: 8, truncated: false, limitsHit: [] })

  it('counts findings by severity', () => {
    expect(run().severityCounts.critical).toBe(1)
    expect(run().severityCounts.medium).toBe(1)
  })

  it('leads the priorities with the most severe finding', () => {
    expect(run().priorities[0]).toMatch(/Unauthenticated write/)
  })

  it('reports what was scanned and what was skipped', () => {
    expect(run().filesScanned).toBe(120)
    expect(run().filesSkipped).toBe(8)
  })

  // Always present, even when empty: a report with no "could not verify"
  // section reads as though everything was verified.
  it('always lists what could not be verified', () => {
    expect(Array.isArray(run().couldNotVerify)).toBe(true)
  })

  it('names a not-applicable section among the things it did not assess', () => {
    expect(run().couldNotVerify.join(' ')).toMatch(/marketplace/i)
  })

  it('says when the scan was truncated, because the whole report is then partial', () => {
    const s = summarizeRun([section({ score: 80, findings: [finding('low')] })], {
      filesScanned: 100, filesSkipped: 0, truncated: true,
      limitsHit: ['Stopped at the 100-file limit; the repository has more.'],
    })
    expect(s.couldNotVerify.join(' ')).toMatch(/truncat|limit/i)
    expect(s.narrative).toMatch(/part of|partial|truncat/i)
  })
})
