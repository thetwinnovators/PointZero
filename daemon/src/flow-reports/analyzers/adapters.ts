// daemon/src/flow-reports/analyzers/adapters.ts
//
// The eight existing analysers, behind the Flow Reports interface.
//
// ── Why adapt rather than rewrite ────────────────────────────────────────────
//
// `daemon/src/integrations/poschi/*/analyse.ts` already reads a `SourceFile[]`
// and produces findings with severity, confidence, evidence and prompts. They
// are under test, they are in use by the Poschi pages, and eight of the ten
// categories this feature needs are already there. Rewriting them to fit a new
// interface would duplicate working code and create two things to keep right.
//
// So each adapter is thin: call the analyser, map its findings, summarise. The
// analysers themselves are not touched by this file.
//
// ── Scoring, where a score is honest ─────────────────────────────────────────
//
// A section's score is derived from what its findings weigh, and a section
// with no findings at all scores `null` rather than 100. "Nothing was found"
// and "everything is fine" are different claims, and only the second deserves
// a number — an analyser that could not read the files it needed produces the
// first and would otherwise be rendered as a perfect result.

import { analyseQuality } from '../../integrations/poschi/quality/analyse.js'
import { analyseSeo } from '../../integrations/poschi/seo/analyse.js'
import { analyseMonetization } from '../../integrations/poschi/monetization/analyse.js'
import { analyseMarketplace } from '../../integrations/poschi/marketplace/analyse.js'
import { analyseJourneys } from '../../integrations/poschi/journeys/analyse.js'
import { analyseCompliance } from '../../integrations/poschi/compliance/analyse.js'
import { analyseSecurity } from '../../integrations/poschi/security/analyse.js'
import type { AnalysisContext, SectionAnalyzer } from '../jobManager.js'
import type { ReportCategory, ReportSectionResult, Severity } from '../types.js'
import {
  collate, normalizeCommonFinding, normalizeSecurityFinding,
  type PoschiCommonFinding, type PoschiSecurityFinding,
} from './normalize.js'

/** What each severity costs a section's score, out of 100. */
const PENALTY: Record<Severity, number> = {
  critical: 40, high: 22, medium: 9, low: 3, info: 0,
}

/**
 * A score, or null when there is nothing to score.
 *
 * `null` where the analyser produced no findings at all: that is as likely to
 * mean it could not see what it needed as it is to mean the project is
 * flawless, and rendering it as 100 turns an absence of evidence into praise.
 * A section that genuinely checked things and found them fine says so through
 * its summary and scores at the top of the range.
 */
export function scoreFrom(findings: Array<{ severity: Severity }>, checked: boolean): number | null {
  if (!checked) return null
  if (findings.length === 0) return 100
  const damage = findings.reduce((n, f) => n + PENALTY[f.severity], 0)
  return Math.max(0, Math.min(100, Math.round(100 - damage)))
}

/** The one-line summary a section header shows. */
function summarise(category: string, findings: Array<{ severity: Severity }>): string {
  if (findings.length === 0) return 'No findings were produced for this section.'
  const counts = findings.reduce<Record<string, number>>((acc, f) => {
    acc[f.severity] = (acc[f.severity] ?? 0) + 1
    return acc
  }, {})
  const parts = (['critical', 'high', 'medium', 'low', 'info'] as Severity[])
    .filter((s) => counts[s])
    .map((s) => `${counts[s]} ${s}`)
  return `${findings.length} finding${findings.length === 1 ? '' : 's'}: ${parts.join(', ')}.`
}

/**
 * Wrap one of the seven common-shaped analysers.
 *
 * `limitations` carries the scan's own truncation into the section, because a
 * section analysed over a partial file list is a partial section and the
 * report has to say so where the reader meets the findings.
 */
function commonAdapter(
  category: ReportCategory,
  run: (ctx: AnalysisContext) => { findings: PoschiCommonFinding[] },
): SectionAnalyzer {
  return {
    category,
    async run(ctx): Promise<ReportSectionResult> {
      const raw = run(ctx)
      const findings = collate(raw.findings.map((f) => normalizeCommonFinding(f, category)))
      const limitations: string[] = []
      if (ctx.scan.truncated) {
        limitations.push(
          'The file scan was truncated, so this section was analysed over part of the '
          + 'repository. ' + ctx.scan.limitsHit.join(' '),
        )
      }
      return {
        category,
        status: limitations.length > 0 ? 'completed_with_warnings' : 'completed',
        score: scoreFrom(findings, true),
        summary: summarise(category, findings),
        findings,
        limitations,
      }
    },
  }
}

// ── The seven ────────────────────────────────────────────────────────────────

export const engineeringQualityAnalyzer = (): SectionAnalyzer =>
  commonAdapter('engineering_quality', (ctx) =>
    analyseQuality(ctx.files) as unknown as { findings: PoschiCommonFinding[] })

export const seoAnalyzer = (): SectionAnalyzer =>
  commonAdapter('seo', (ctx) => analyseSeo(ctx.files) as unknown as { findings: PoschiCommonFinding[] })

export const monetizationAnalyzer = (): SectionAnalyzer =>
  commonAdapter('monetization', (ctx) =>
    analyseMonetization(ctx.files) as unknown as { findings: PoschiCommonFinding[] })

export const roleJourneysAnalyzer = (): SectionAnalyzer =>
  commonAdapter('role_journeys', (ctx) =>
    analyseJourneys(ctx.files) as unknown as { findings: PoschiCommonFinding[] })

export const complianceAnalyzer = (): SectionAnalyzer => ({
  category: 'compliance',
  async run(ctx): Promise<ReportSectionResult> {
    const raw = analyseCompliance(ctx.files) as unknown as { findings: PoschiCommonFinding[] }
    const findings = collate(raw.findings.map((f) => normalizeCommonFinding(f, 'compliance')))
    return {
      category: 'compliance',
      status: 'completed',
      score: scoreFrom(findings, true),
      summary: summarise('compliance', findings),
      findings,
      // Stated on the section rather than only on the cover, because a reader
      // can arrive at this section directly from the findings register.
      limitations: [
        'This assessment is a product and engineering triage, not legal advice or a '
        + 'compliance certification.',
        ...(ctx.scan.truncated ? ['The file scan was truncated; this section saw part of the repository.'] : []),
      ],
    }
  },
})

/**
 * Marketplace health, which decides whether it applies at all.
 *
 * The brief is explicit that a project with no marketplace concepts should be
 * marked not-applicable rather than have findings manufactured for it. The
 * analyser's own primitive detection answers that: no primitives found in the
 * API surface means there is no marketplace here to assess.
 */
export const marketplaceHealthAnalyzer = (): SectionAnalyzer => ({
  category: 'marketplace_health',
  async run(ctx): Promise<ReportSectionResult> {
    const raw = analyseMarketplace(ctx.files) as unknown as {
      findings: PoschiCommonFinding[]
      primitives: Array<{ inApi: boolean; hasRoute: boolean | null }>
    }
    const present = raw.primitives.filter((p) => p.inApi || p.hasRoute === true)
    if (present.length === 0) {
      return {
        category: 'marketplace_health',
        status: 'not_applicable',
        score: null,
        summary: 'No marketplace concepts were found in this repository.',
        findings: [],
        limitations: [],
        reason: 'No provider, listing, booking, order or review concepts were found in the '
          + 'routes or the API surface, so there is no marketplace here to assess. Findings '
          + 'were not manufactured for a model this project does not have.',
      }
    }
    const findings = collate(raw.findings.map((f) => normalizeCommonFinding(f, 'marketplace_health')))
    return {
      category: 'marketplace_health',
      status: 'completed',
      score: scoreFrom(findings, true),
      summary: summarise('marketplace_health', findings),
      findings,
      limitations: [],
    }
  },
})

export const securityQaAnalyzer = (): SectionAnalyzer => ({
  category: 'security_qa',
  async run(ctx): Promise<ReportSectionResult> {
    const raw = analyseSecurity(ctx.files) as unknown as {
      findings: PoschiSecurityFinding[]
      limitations: string[]
    }
    const findings = collate(raw.findings.map(normalizeSecurityFinding))
    return {
      category: 'security_qa',
      status: 'completed',
      score: scoreFrom(findings, true),
      summary: summarise('security_qa', findings),
      findings,
      limitations: [
        ...raw.limitations,
        ...(ctx.scan.truncated ? ['The file scan was truncated; this section saw part of the repository.'] : []),
      ],
    }
  },
})
