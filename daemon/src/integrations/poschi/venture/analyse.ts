// daemon/src/integrations/poschi/venture/analyse.ts
//
// The venture loop, run against POSCHI on request.
//
// ── What this report is for ──────────────────────────────────────────────────
//
// Two questions: what are people actually struggling with, and where is the
// product behind what the market offers. Both are answered by the same
// mechanism — signals clustered by subject, climbing a maturity ladder whose
// rungs are corroboration from independent sources.
//
// ── Why the ceiling is the finding ───────────────────────────────────────────
//
// A run that produces four weak candidates looks like a quiet week. Usually it
// means the loop is being fed by one kind of source, and no amount of volume
// from that source can promote anything: the ladder wants independent families,
// not more of the same. So the report leads with the ceiling — the highest rung
// anything CAN reach given what is connected — and names the family that would
// raise it.
//
// That inverts the usual failure of an intelligence loop, which is to present
// thin evidence confidently because the alternative is an empty page.
//
// ── Its own database ─────────────────────────────────────────────────────────
//
// POSCHI signals go to a POSCHI store rather than into Flow's venture intel.
// Clustering is by subject similarity, so a shared store would let a POSCHI
// error and an unrelated Flow signal corroborate each other — two sources
// agreeing about nothing.

import { join } from 'node:path'
import { VentureIntelService, type CandidateView } from '../../../venture-intel/intelService.js'
import {
  MATURITY_ORDER, type IntelConfidence, type Maturity,
} from '../../../venture-intel/types.js'
import { collectPoschiSignals, FAMILIES_THE_LOOP_NEEDS, type Collected } from './collect.js'
import type { StoredAnalyses } from '../product/runAnalyses.js'

export interface VentureCandidate {
  clusterId: string
  label: string
  maturity: Maturity
  signalCount: number
  distinctDays: number
  sourceFamilies: string[]
  contradictionSearched: boolean
  contradictions: string[]
  confidence: IntelConfidence
  opportunityScore: number
  /** The next rung, and what it would take. Straight from the ladder, so the
   *  report cannot describe a requirement the engine does not enforce. */
  next: Maturity | null
  missing: string[]
  /** Kept even when it is not worth surfacing, with the reason — a candidate
   *  withheld silently is indistinguishable from one that was never found. */
  surfaceable: boolean
  surfaceReason: string
  sample: string[]
}

export interface VentureReport {
  ranAt: string
  /** What went in, by source, and what was deliberately left out. */
  ingested: { accepted: number; dropped: number; bySource: Record<string, number> }
  excluded: string[]
  familiesPresent: string[]
  familiesMissing: Array<{ family: string; from: string; why: string }>
  /** The highest rung anything could reach with the families connected. */
  ceiling: { rung: Maturity; because: string }
  candidates: VentureCandidate[]
  byMaturity: Record<string, number>
  provenance: { trusted: boolean; detail: string }
}

export interface VentureRunOptions {
  configDir: string
  trustCheckout: boolean
  provenanceDetail: string
  analyses?: StoredAnalyses | null
  now?: Date
  /** Overridden in tests so a run does not touch the real store. */
  dbPath?: string
}

/** The best rung reachable with this many independent families, before any
 *  candidate is looked at. Mirrors MATURITY_RULE and is asserted in tests. */
function ceilingFor(families: number): { rung: Maturity; because: string } {
  if (families >= 3) {
    return {
      rung: 'high_confidence_problem',
      because: 'Three or more independent source families are connected, so a candidate with '
        + 'enough signals over enough days can reach the top rung — once somebody has searched '
        + 'for evidence against it, which is the last requirement and the one only a person does.',
    }
  }
  if (families === 2) {
    return {
      rung: 'validated_pain_point',
      because: 'Two independent source families are connected. A candidate can be validated and '
        + 'no further: the next rung needs a third family, and more volume from these two cannot '
        + 'substitute for it.',
    }
  }
  if (families === 1) {
    return {
      rung: 'recurring_signal',
      because: 'One source family is connected, so nothing can climb past recurring however many '
        + 'signals arrive. One source repeating itself is not corroboration, and the ladder is '
        + 'built to refuse it.',
    }
  }
  // Zero is not "one, nearly". Saying a family is connected when none is would
  // be the report describing a loop that is running when it is only installed.
  return {
    rung: 'single_observation',
    because: 'No source is feeding the loop yet, so there is nothing to cluster and no rung to '
      + 'climb. This is a statement about what is connected, not about the product.',
  }
}

function toCandidate(c: CandidateView): VentureCandidate {
  const g = c.gap
  return {
    clusterId: c.clusterId,
    label: c.label,
    maturity: c.maturity,
    signalCount: c.stats.signalCount,
    distinctDays: c.stats.distinctDays,
    sourceFamilies: c.stats.sourceFamilies,
    contradictionSearched: c.stats.contradictionSearched,
    contradictions: c.contradictions,
    confidence: c.confidence,
    opportunityScore: c.opportunityScore,
    next: g.next,
    missing: g.missing,
    surfaceable: c.surfaceable,
    surfaceReason: c.surfaceReason,
    // A few raw observations, so a reader can check the label against what was
    // actually seen rather than taking the clustering on trust.
    sample: c.signals.slice(0, 3).map((s) => s.raw),
  }
}

export function runVentureLoop(opts: VentureRunOptions): VentureReport {
  const ranAt = (opts.now ?? new Date()).toISOString()
  const collected: Collected = collectPoschiSignals({
    configDir: opts.configDir,
    trustCheckout: opts.trustCheckout,
    analyses: opts.analyses,
  })

  const dbPath = opts.dbPath ?? join(opts.configDir, 'poschi-venture-intel.db')
  const svc = new VentureIntelService(dbPath)
  let accepted = 0
  let dropped = 0
  try {
    for (const input of collected.signals) {
      const r = svc.ingest(input)
      if (r.signal) accepted += 1
      else dropped += 1
    }
    const candidates = svc.listCandidates().map(toCandidate)

    const familiesPresent = [...new Set(candidates.flatMap((c) => c.sourceFamilies))].sort()
    const familiesMissing = FAMILIES_THE_LOOP_NEEDS.filter(
      (f) => !familiesPresent.includes(f.family),
    )

    const byMaturity: Record<string, number> = {}
    for (const m of MATURITY_ORDER) byMaturity[m] = 0
    for (const c of candidates) byMaturity[c.maturity] = (byMaturity[c.maturity] ?? 0) + 1

    return {
      ranAt,
      ingested: { accepted, dropped, bySource: collected.bySource },
      excluded: collected.excluded,
      familiesPresent,
      familiesMissing,
      ceiling: ceilingFor(familiesPresent.length),
      // Highest opportunity first, then by how far up the ladder it got. A
      // reader scanning the top of the list should see the ones worth a
      // decision, not the ones that happened to cluster first.
      candidates: candidates.sort(
        (a, b) => b.opportunityScore - a.opportunityScore
          || MATURITY_ORDER.indexOf(b.maturity) - MATURITY_ORDER.indexOf(a.maturity),
      ),
      byMaturity,
      provenance: { trusted: opts.trustCheckout, detail: opts.provenanceDetail },
    }
  } finally {
    svc.close()
  }
}
