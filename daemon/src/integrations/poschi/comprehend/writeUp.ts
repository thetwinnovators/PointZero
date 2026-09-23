// daemon/src/integrations/poschi/comprehend/writeUp.ts
//
// The model reads the findings and writes them up, one section at a time.
//
// ── Why this is a second stage and not part of the analysis ──────────────────
//
// `runAnalyses` is synchronous and finishes in about two and a half seconds
// over eighteen hundred files. That is a property worth keeping: the
// measurement is deterministic, it is the same every run, and nothing about it
// depends on a model being installed, loaded or fast today. Folding model calls
// into it would make the whole thing async, slow, and occasionally absent.
//
// So the measurement stays as it is and this runs after it. What that buys:
//
//   - The numbers appear immediately and the prose fills in behind them.
//   - A write-up can fail halfway and the analysis is still complete.
//   - It can be re-run against an unchanged analysis without re-measuring.
//   - A section at a time is observable, which is what it was asked to be.
//
// ── The prose never changes the claim ────────────────────────────────────────
//
// The analyser's own title and its evidence are canonical. The model gets to
// say what a finding means for THIS product and what to do about it; it cannot
// change a severity, add a file, or alter what was measured. Everything it
// returns is stored beside the finding rather than over it, so the two can be
// read against each other.
//
// ── Adjudication can withdraw, within a limit ────────────────────────────────
//
// Before the prose, each section is checked against the code it cites, and a
// finding the evidence does not support is withdrawn WITH ITS REASON PRINTED.
// That is a real answer and the report says it out loud. The cap on how much
// one pass may withdraw lives in `adjudicateSection`, because a model having a
// bad day must not be able to empty a section.

import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import {
  normalizeCommonFinding, type PoschiCommonFinding,
} from '../../../flow-reports/analyzers/normalize.js'
import { rewriteFinding, type TailoredText } from '../../../flow-reports/comprehend/rewrite.js'
import { adjudicateSection } from '../../../flow-reports/comprehend/adjudicate.js'
import type { ProductModel } from '../../../flow-reports/comprehend/understand.js'
import type { Finding, ReportCategory } from '../../../flow-reports/types.js'
import type { StoredAnalyses } from '../product/runAnalyses.js'

const FILE = 'poschi-writeup.json'

export interface SourceFile { path: string; text: string }

/**
 * Which reading maps to which stored key, and how.
 *
 * ── Each section brings its own mapping, and it has to ───────────────────────
 *
 * Six of these carry the same finding shape and go through the shared
 * normaliser. `opportunities` does not: it has `need`, `measure`, `validation`
 * and `blockedBy` where the others have `detail`, `severity` and `because`.
 * Running it through the shared normaliser produced a finding with no
 * `summary`, and the adjudicator threw on the first one it read.
 *
 * So the mapping is per section rather than assumed. An opportunity is also
 * not damage, which is why it is mapped at `info` — writing one up as though a
 * severity had been measured would be the prose telling a different story from
 * the numbers.
 *
 * Security QA is absent: its findings carry a third shape with its own
 * normaliser, and mapping it badly here is worse than leaving it for a change
 * that can be tested on its own.
 */
const SECTIONS: Array<{
  key: string
  category: ReportCategory
  label: string
  toFindings: (a: StoredAnalyses) => Finding[]
}> = [
  {
    key: 'product',
    category: 'product_intel',
    label: 'Product intel',
    toFindings: (a) => (a.opportunities as unknown as Array<Record<string, unknown>>).map((o) =>
      normalizeCommonFinding({
        id: String(o.id ?? ''),
        area: String(o.area ?? 'product'),
        title: String(o.title ?? ''),
        severity: 'info',
        confidence: 'indicated',
        detail: String(o.need ?? o.evidence ?? ''),
        files: Array.isArray(o.files) ? o.files as string[] : [],
        because: String(o.statusBecause ?? ''),
        next: String(o.validation ?? o.measure ?? ''),
        isAbsence: false,
        prompt: (o.prompt as string | null | undefined) ?? null,
      }, 'product_intel')),
  },
  { key: 'quality', category: 'engineering_quality', label: 'Engineering quality', toFindings: (a) => common(a.quality.findings, 'engineering_quality') },
  { key: 'monetization', category: 'monetization', label: 'Monetization', toFindings: (a) => common(a.monetization.findings, 'monetization') },
  { key: 'seo', category: 'seo', label: 'SEO & link previews', toFindings: (a) => common(a.seo.findings, 'seo') },
  { key: 'marketplace', category: 'marketplace_health', label: 'Marketplace health', toFindings: (a) => common(a.marketplace.findings, 'marketplace_health') },
  { key: 'journeys', category: 'role_journeys', label: 'Role journeys', toFindings: (a) => common(a.journeys.findings, 'role_journeys') },
  { key: 'compliance', category: 'compliance', label: 'Compliance', toFindings: (a) => common(a.compliance.findings, 'compliance') },
]

/** The six that share a shape. */
function common(findings: unknown[], category: ReportCategory): Finding[] {
  return (findings as PoschiCommonFinding[]).map((f) => normalizeCommonFinding(f, category))
}

export interface SectionProgress {
  key: string
  label: string
  findings: number
  written: number
  withdrawn: number
  ms: number
  /**
   * Why the rest produced nothing, counted by stage.
   *
   * "No prose" has four causes that call for opposite responses — no model
   * installed, no reply, an incomplete reply, and a reply that named nothing
   * real — and a single missing-count cannot tell a broken write-up from a
   * strict one. Kept per section so the page can say which it was.
   */
  skipped: Record<string, number>
}

export interface WriteUp {
  /** The analysis this describes. A write-up whose `forAnalysisAt` is not the
   *  current `analysedAt` is stale and must not be shown beside newer numbers. */
  forAnalysisAt: string
  startedAt: string
  completedAt: string | null
  status: 'running' | 'completed' | 'failed' | 'no_model'
  /** Finding id -> what the model wrote. */
  tailored: Record<string, TailoredText>
  /** Finding id -> why the evidence did not support it. */
  withdrawn: Record<string, string>
  sections: SectionProgress[]
  error?: string
}

/**
 * A product model from what the analysis already established.
 *
 * Deliberately not `understandRepository`: that is another model call over a
 * file sample, and everything it would produce for this repository has already
 * been measured deterministically. Reading it from the analysis keeps the
 * write-up describing the same product the numbers describe.
 */
export function productFrom(a: StoredAnalyses): ProductModel {
  const roles = Object.values(a.product.map.roles ?? {}) as Array<{ role?: string }>
  const actors = [...new Set(roles.map((r) => r.role).filter(Boolean) as string[])]
  return {
    whatItIs: 'Read from this repository by static analysis.',
    domain: 'unknown',
    isTwoSidedMarketplace: false,
    actors: actors.map((name) => ({ name, whatTheyDo: '' })) as never,
    coreFlows: [] as never,
    entities: [],
    externalServices: [],
    architecture: '',
    unknowns: [],
  }
}

export interface WriteUpOptions {
  model?: string
  timeoutMs?: number
  signal?: AbortSignal
  /** Called after each section, so a caller can persist progress and a page can
   *  show which reading is being written. */
  onSection?: (p: SectionProgress, partial: WriteUp) => void
}

/**
 * Write up every section of a stored analysis.
 *
 * Sections run in order and findings within a section run one at a time. That
 * is slower than firing them together and it is the reason this works at all:
 * the batch version handed one model nine findings and asked for three fields
 * each, and three of the nine came back usable.
 */
export async function writeUpAnalyses(
  stored: StoredAnalyses,
  files: SourceFile[],
  o: WriteUpOptions = {},
): Promise<WriteUp> {
  const product = productFrom(stored)
  const out: WriteUp = {
    forAnalysisAt: stored.analysedAt,
    startedAt: new Date().toISOString(),
    completedAt: null,
    status: 'running',
    tailored: {},
    withdrawn: {},
    sections: [],
  }

  for (const s of SECTIONS) {
    if (o.signal?.aborted) break
    const t0 = Date.now()
    const findings = s.toFindings(stored)

    let withdrawn = 0
    if (findings.length > 0) {
      const verdicts = await adjudicateSection(s.label, findings, product, files, o)
      for (const [id, v] of verdicts) {
        // Only a rejection is returned, and only with a reason. A withdrawal
        // with nothing to say for itself is not one.
        if (v?.reason) { out.withdrawn[id] = v.reason; withdrawn++ }
      }
    }

    let written = 0
    const skipped: Record<string, number> = {}
    for (const f of findings) {
      if (o.signal?.aborted) break
      if (out.withdrawn[f.id]) continue
      const text = await rewriteFinding(f, product, files, {
        ...o,
        onSkip: (reason) => { skipped[reason] = (skipped[reason] ?? 0) + 1 },
      })
      if (text) { out.tailored[f.id] = text; written++ }
    }

    const progress: SectionProgress = {
      key: s.key,
      label: s.label,
      findings: findings.length,
      written,
      withdrawn,
      ms: Date.now() - t0,
      skipped,
    }
    out.sections.push(progress)
    o.onSection?.(progress, out)
  }

  out.completedAt = new Date().toISOString()
  // Nothing written across every section means the model was unreachable or
  // refused everything. Said as its own state rather than as a success with an
  // empty result, which would read as "there was nothing to say".
  out.status = out.sections.length > 0 && Object.keys(out.tailored).length === 0
    ? 'no_model'
    : 'completed'
  return out
}

// ── Storage ─────────────────────────────────────────────────────────────────

export function readWriteUp(configDir: string): WriteUp | null {
  const p = join(configDir, FILE)
  if (!existsSync(p)) return null
  try {
    return JSON.parse(readFileSync(p, 'utf8')) as WriteUp
  } catch {
    return null
  }
}

/** Written through a temp file, so a crash mid-write leaves the previous
 *  write-up rather than half of the new one. */
export function writeWriteUp(configDir: string, w: WriteUp): void {
  const target = join(configDir, FILE)
  const tmp = `${target}.tmp`
  writeFileSync(tmp, JSON.stringify(w), 'utf8')
  renameSync(tmp, target)
}

/** A write-up only belongs to the analysis it was made from. */
export function isCurrent(w: WriteUp | null, stored: StoredAnalyses | null): boolean {
  return Boolean(w && stored && w.forAnalysisAt === stored.analysedAt)
}
