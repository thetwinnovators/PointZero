// daemon/src/integrations/poschi/venture/analyse.ts
//
// The venture loop: what competitors let people do that POSCHI does not.
//
// ── What this report is, and what it refuses to repeat ───────────────────────
//
// One question: which capability would POSCHI adopt next, and why. Each row
// names the capability, the services that offer it, the user intent behind it,
// and what to build — with a prompt.
//
// It deliberately excludes two things. Anything POSCHI already has, tested
// against the source rather than assumed. And anything the other reports
// already cover — availability, discovery, payment collection, link previews,
// journey stages and instrumentation are findings elsewhere, and repeating them
// here as competitive gaps would pad this report with work already on a list.
//
// ── The column that can be wrong ─────────────────────────────────────────────
//
// "POSCHI does not have X" is the dangerous half. A wrong absence here becomes
// a scored recommendation to build something that exists. So every gap states
// how absence was established and that it means "not in the files read", and
// the report prints what it checked and did NOT report — the difference between
// a short list and a shallow one.

import { findGaps, CAPABILITY_CATALOGUE, type CapabilityGap, type GapResult } from './competitors.js'

export interface VentureReport {
  ranAt: string
  gaps: CapabilityGap[]
  present: GapResult['present']
  unknown: GapResult['unknown']
  /** How many catalogue entries were considered. */
  considered: number
  /** Every seeded row is knowledge rather than research; the cover says so. */
  researched: number
  provenance: { trusted: boolean; detail: string }
}

export interface VentureRunOptions {
  /** The files to test capability detectors against. */
  files: ReadonlyArray<{ path: string; text: string }>
  trustCheckout: boolean
  provenanceDetail: string
  now?: Date
}

export function runVentureLoop(opts: VentureRunOptions): VentureReport {
  const result = findGaps(opts.files)
  return {
    ranAt: (opts.now ?? new Date()).toISOString(),
    gaps: result.gaps,
    present: result.present,
    unknown: result.unknown,
    considered: CAPABILITY_CATALOGUE.length,
    researched: CAPABILITY_CATALOGUE.filter((c) => c.evidence === 'confirmed').length,
    provenance: { trusted: opts.trustCheckout, detail: opts.provenanceDetail },
  }
}
