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
import { analyseLocal } from '../../integrations/poschi/product/fromLocal.js'
import { analyseErrorHandling } from './errorLog.js'
import { analyseCompetitiveGaps } from './competitive.js'
import { sectionScore } from '../report/summarize.js'
import type { AnalysisContext, SectionAnalyzer } from '../jobManager.js'
import type { Finding, ReportCategory, ReportSectionResult, Severity } from '../types.js'
import {
  collate, normalizeCommonFinding, normalizeSecurityFinding,
  type PoschiCommonFinding, type PoschiSecurityFinding,
} from './normalize.js'

/**
 * A score, or null when there is nothing to score.
 *
 * ── One curve for the whole report ───────────────────────────────────────────
 *
 * The arithmetic is `sectionScore`'s and is not repeated here. This file used
 * to subtract a fixed penalty per finding from 100, which is a different rule
 * from the one the executive summary uses, and a run against Poschi showed what
 * that costs: marketplace health scored 0 and compliance 4, while the overall
 * number for the same run was computed on the other curve. A section at 0 reads
 * as ruined when it means "more than about six findings", and two scoring rules
 * in one document means at least one of the numbers is not what it claims.
 *
 * ── Zero findings scores `null`, not 100 ─────────────────────────────────────
 *
 * That is as likely to mean the analyser could not see what it needed as it is
 * to mean the project is flawless, and rendering it as a perfect score turns an
 * absence of evidence into praise. Written the other way round first, and a run
 * against a real repository showed the cost immediately: role journeys came
 * back with no findings and scored 100 on a product that plainly has three
 * roles.
 *
 * The same reasoning covers a section holding only observations. These
 * analysers record what they noticed; none of them records that a check passed.
 * So "nothing damaging was noticed" is not evidence that anything was verified,
 * and `Insufficient evidence` stays the honest answer.
 */
export function scoreFrom(findings: Array<{ severity: Severity }>, checked: boolean): number | null {
  if (!checked) return null
  return sectionScore(findings as Finding[])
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

// ── The three that are not straight wrappers ─────────────────────────────────

/**
 * Error handling, from `errorLog.ts`.
 *
 * New rather than adapted: Poschi's error section is a live feed from a
 * deployed product's API, which says nothing about an arbitrary repository.
 */
export const errorLogAnalyzer = (): SectionAnalyzer =>
  commonAdapter('error_log', (ctx) =>
    analyseErrorHandling(ctx.files) as unknown as { findings: PoschiCommonFinding[] })

/**
 * Competitive gaps, from `competitive.ts`.
 *
 * Carries its own limitations onto the section, because the constraint that it
 * has not looked at any competitor has to reach the reader who arrives at this
 * section directly.
 */
export const competitiveGapsAnalyzer = (): SectionAnalyzer => ({
  category: 'competitive_gaps',
  async run(ctx): Promise<ReportSectionResult> {
    const raw = analyseCompetitiveGaps(ctx.files, {
      networkResearch: ctx.settings.networkResearch,
    })
    if (!raw.category) {
      return {
        category: 'competitive_gaps',
        status: 'not_applicable',
        score: null,
        summary: 'The kind of product could not be identified.',
        findings: [],
        limitations: raw.limitations,
        reason: 'The files that were read did not identify what kind of product this is, so no '
          + 'category expectations were applied. Guessing would produce findings about a '
          + 'product that does not exist.',
      }
    }
    const findings = collate(
      raw.findings.map((f) => normalizeCommonFinding(f as unknown as PoschiCommonFinding, 'competitive_gaps')))
    return {
      category: 'competitive_gaps',
      status: 'completed',
      // Unscored on purpose. These are hypotheses about what a product of this
      // kind usually has, and a number would give them an authority the
      // evidence does not support.
      score: null,
      summary: `Compared against capabilities common to a ${raw.category}. `
        + summarise('competitive_gaps', findings),
      findings,
      limitations: raw.limitations,
    }
  },
})

/**
 * Product intel, from the existing structural analyser.
 *
 * `analyseLocal` is given the DISPLAY NAME where it expects a root. With a
 * pre-built source it only echoes that value into its result, so passing the
 * display name keeps a local path out of everything downstream.
 */
export const productIntelAnalyzer = (): SectionAnalyzer => ({
  category: 'product_intel',
  async run(ctx): Promise<ReportSectionResult> {
    const local = analyseLocal(ctx.repositoryDisplayName, {
      source: {
        root: ctx.repositoryDisplayName,
        files: ctx.files,
        total: ctx.files.length + ctx.scan.skipped.length,
        newest: null,
      },
    })

    const screens = local.map?.sitemap?.length ?? 0
    const findings: PoschiCommonFinding[] = []

    const readme = ctx.files.find((f) => /(^|\/)readme\.md$/i.test(f.path))
    if (!readme) {
      findings.push({
        id: 'PRD-001', area: 'positioning',
        title: 'No README explains what this product is',
        severity: 'medium', confidence: 'verified',
        detail: 'No README was found, so nothing in the repository states what the product does '
          + 'or who it is for. Everyone arriving at it has to infer that from the routes.',
        files: [], because: 'Read directly from the file list.',
        next: 'Add a README opening with one sentence on what this is and who it is for.',
        isAbsence: true, prompt: null,
      })
    } else if (readme.text.trim().length < 200) {
      findings.push({
        id: 'PRD-002', area: 'positioning',
        title: 'The README is too short to explain the product',
        severity: 'low', confidence: 'verified',
        detail: `The README is ${readme.text.trim().length} characters. That is usually a title `
          + 'and an install command rather than an explanation of what the product does.',
        files: [readme.path], because: 'Measured from the file.',
        next: 'Say what problem it solves and who for, before how to run it.',
        isAbsence: false, prompt: null,
      })
    }

    if (screens === 0) {
      findings.push({
        id: 'PRD-003', area: 'structure',
        title: 'No routes or screens were identified',
        severity: 'low', confidence: 'indicated',
        detail: 'No router configuration was recognised, so the product\'s surface could not be '
          + 'mapped. It may use a routing approach this analysis does not parse.',
        files: [], because: 'An absence, and route parsing covers only the common dialects.',
        next: 'Confirm how routes are defined here.',
        isAbsence: true, prompt: null,
      })
    }

    const normalized = collate(findings.map((f) => normalizeCommonFinding(f, 'product_intel')))
    return {
      category: 'product_intel',
      status: 'completed',
      score: scoreFrom(normalized, true),
      summary: screens > 0
        ? `${screens} screen${screens === 1 ? '' : 's'} were mapped from the router. `
          + summarise('product_intel', normalized)
        : summarise('product_intel', normalized),
      findings: normalized,
      limitations: [
        'Product intent is inferred from structure and documentation. Anything about users, '
        + 'demand or value is a question for discovery, not something a repository can answer.',
      ],
    }
  },
})

/**
 * All ten sections, in report order.
 *
 * The registry is the single place that says what a full run covers, so a
 * section cannot be added to the model and forgotten here.
 */
export function allAnalyzers(): SectionAnalyzer[] {
  return [
    errorLogAnalyzer(),
    productIntelAnalyzer(),
    engineeringQualityAnalyzer(),
    monetizationAnalyzer(),
    seoAnalyzer(),
    marketplaceHealthAnalyzer(),
    roleJourneysAnalyzer(),
    competitiveGapsAnalyzer(),
    complianceAnalyzer(),
    securityQaAnalyzer(),
  ]
}
