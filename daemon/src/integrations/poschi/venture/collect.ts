// daemon/src/integrations/poschi/venture/collect.ts
//
// What POSCHI signals FlowAgent actually holds, turned into venture signals.
//
// ── The point of this file is what it refuses to collect ─────────────────────
//
// The venture loop climbs a maturity ladder whose rungs are corroboration from
// INDEPENDENT source families. That mechanism is only worth having if the
// families really are independent, so this module is deliberately strict about
// which family each source belongs to, and deliberately unhelpful about
// manufacturing more.
//
// Findings derived from the checkout are one family however many reports they
// came from: five documents produced from one folder are one source repeating
// itself, not five sources agreeing. Counting them as five would let a single
// analysis run promote its own output to "validated pain point", which is the
// loop lying to itself in the most convincing way available to it.
//
// ── And it refuses the checkout entirely when provenance is unproven ─────────
//
// Analysis findings enter as evidence about the product. If the folder they
// came from is not provably the product, they are evidence about a folder. A
// session of this integration produced six reports from a Figma Make export
// and presented them as findings about POSCHI; fed into this loop they would
// have become scored, corroborated opportunities to build things that already
// existed. So the gate is here, before ingest, rather than on the report.

import { readChecklist } from '../errors/checklist.js'
import type { IngestInput } from '../../../venture-intel/intelService.js'
import type { StoredAnalyses } from '../product/runAnalyses.js'

export interface CollectOptions {
  configDir: string
  /**
   * Whether findings derived from the checkout may be ingested at all.
   *
   * False when nothing proves the checkout is the product. The loop then runs
   * on live signals only, and the report says so rather than quietly thinning.
   */
  trustCheckout: boolean
  analyses?: StoredAnalyses | null
}

export interface Collected {
  signals: IngestInput[]
  /** Counted per source so the report can show where its evidence came from,
   *  and which families are missing entirely. */
  bySource: Record<string, number>
  /** Stated, not implied: what was deliberately left out and why. */
  excluded: string[]
}

/** A finding, whichever report it came from. They share a shape. */
interface AnyFinding {
  id: string
  title: string
  detail?: string
  area?: string
  severity?: string
}

const FINDING_SEVERITY: Record<string, IngestInput['severity']> = {
  high: 'high', medium: 'medium', low: 'low', info: 'info',
}

export function collectPoschiSignals(opts: CollectOptions): Collected {
  const signals: IngestInput[] = []
  const bySource: Record<string, number> = {}
  const excluded: string[] = []

  const add = (input: IngestInput) => {
    signals.push(input)
    bySource[input.source] = (bySource[input.source] ?? 0) + 1
  }

  // ── Live: what the deployed product actually did ──
  //
  // The only input here that is true of the product rather than of a folder.
  const checklist = readChecklist(opts.configDir)
  for (const [key, entry] of Object.entries(checklist)) {
    // A closed row is history. An open one is a live complaint about the
    // running product, which is what this loop is for.
    if (entry.state === 'done' || entry.state === 'wont_fix') continue
    add({
      raw: `${key}${entry.note ? ` — ${entry.note}` : ''}`,
      source: 'app_error',
      sourceRef: key,
      severity: 'medium',
      occurredAt: entry.updatedAt,
      types: ['application_issue'],
      metadata: { domain: 'poschi', state: entry.state },
    })
  }
  if (Object.keys(checklist).length === 0) {
    excluded.push('No open error-checklist rows, so the loop has no live telemetry this run.')
  }

  // ── Derived: what the checkout says, when the checkout can be trusted ──
  if (!opts.trustCheckout) {
    excluded.push(
      'Every finding derived from the checkout was excluded: nothing proves that folder is the '
      + 'product. Findings about an unverified folder are evidence about a folder.',
    )
    return { signals, bySource, excluded }
  }

  const a = opts.analyses
  if (!a) {
    excluded.push('No analysis has been run, so no derived findings were available to ingest.')
    return { signals, bySource, excluded }
  }

  // One family, deliberately. See the header: five reports from one folder are
  // one source repeating itself.
  const derived: Array<[string, AnyFinding[]]> = [
    ['quality', a.quality?.findings ?? []],
    ['monetization', a.monetization?.findings ?? []],
    ['seo', a.seo?.findings ?? []],
    ['marketplace', a.marketplace?.findings ?? []],
    ['journeys', a.journeys?.findings ?? []],
  ]
  for (const [kind, findings] of derived) {
    for (const f of findings) {
      add({
        raw: `${f.title}${f.detail ? ` — ${f.detail}` : ''}`,
        source: 'business_document',
        sourceRef: `${kind}:${f.id}`,
        severity: FINDING_SEVERITY[String(f.severity)] ?? 'low',
        occurredAt: a.analysedAt,
        types: ['application_issue'],
        metadata: { domain: 'poschi', report: kind, area: f.area },
      })
    }
  }

  for (const o of a.opportunities ?? []) {
    add({
      raw: `${o.title} — ${o.need}`,
      source: 'business_document',
      sourceRef: `opportunity:${o.id}`,
      severity: 'low',
      occurredAt: a.analysedAt,
      types: ['innovation_opportunity'],
      metadata: { domain: 'poschi', area: o.area },
    })
  }

  return { signals, bySource, excluded }
}

/**
 * The families this loop could reach, and the ones nothing is feeding.
 *
 * Printed by the report because the ladder's rungs are family counts: a run
 * carrying two families cannot produce a high-confidence problem no matter how
 * many signals it holds, and a reader is owed the reason rather than a short
 * list of candidates that looks like a quiet week.
 */
export const FAMILIES_THE_LOOP_NEEDS: Array<{ family: string; from: string; why: string }> = [
  {
    family: 'telemetry',
    from: 'the error feed and the checklist',
    why: 'What the running product actually did. Already connected.',
  },
  {
    family: 'user',
    from: 'support requests, feedback, feature requests',
    why: 'The only family that can say what people want rather than what broke. Nothing feeds it.',
  },
  {
    family: 'market',
    from: 'competitor pages, market news, industry reports',
    why: 'What competitors offer, which is what a gap analysis compares against. Nothing feeds it.',
  },
  {
    family: 'research',
    from: 'saved articles, searches, the knowledge base',
    why: 'Outside evidence that a pain point is real beyond this product.',
  },
  {
    family: 'internal',
    from: 'analysis findings, business documents, meeting notes',
    why: 'What the codebase and the team already know. Connected, and gated on provenance.',
  },
]
