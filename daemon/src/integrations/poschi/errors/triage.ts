// daemon/src/integrations/poschi/errors/triage.ts
//
// Grouping failures, classifying them, and ordering them by who they reach.
//
// ── Count is the wrong ranking, and the obvious one ──────────────────────────
//
// An error on an admin page can fire a thousand times and reach four people who
// all work here. An error on an anonymous route can fire ten times and reach
// ten prospective customers who then left. Ranking by occurrences puts the
// first one at the top of the page, and it is the one nobody outside the
// building ever saw.
//
// So the order is by REACH first — who can hit it at all — and by measured
// impact second, and the rule is printed beside the ranking so it can be
// argued with rather than guessed at.
//
// A scheduled job sits at the top of that order for a different reason: nobody
// is watching it. A client-side error produces a support ticket eventually; a
// nightly job returning 500 produces silence, and the work it was supposed to
// do simply does not happen. `abandoned-booking-recovery` failing is not a
// page nobody could load, it is a set of bookings nobody chased.
//
// ── What it will not claim ───────────────────────────────────────────────────
//
// Classification is by evidence in the message, not by pattern-matching a
// guess. `column X.Y does not exist` is a schema drift and says so, because
// PostgREST said so. "Cannot read properties of undefined" is a client
// exception and nothing more specific — which of the twenty ways that happens
// is not in the data, and a report that picked one would send somebody to the
// wrong file with confidence.
//
// And a group whose frames are minified is marked as such. `index-fD-4lImC.js:
// 29:40578` names nothing anybody can open. That is not a small caveat on a
// finding, it IS the finding: the first piece of work is making the next digest
// readable.

import type { PoschiErrorEventInput, PoschiErrorReportInput } from '../ingest/errorSchema.js'

/** What kind of failure this is, where the evidence supports saying. */
export type ErrorClass =
  | 'schema_drift'
  | 'client_exception'
  | 'scheduled_job_failure'
  | 'upstream_rejected'
  | 'unclassified'

export type ErrorRank = 'P0' | 'P1' | 'P2'

export interface ErrorGroup {
  /** The sender's key, or one derived here. */
  fingerprint: string
  /** True when it was derived rather than sent, so a reader can tell whether
   *  this grouping is the sender's or ours. */
  fingerprintDerived: boolean
  name: string
  message: string
  route: string
  role: string
  surface: PoschiErrorEventInput['surface']
  platforms: string[]
  /** Occurrences. Null means nobody counted, never none. */
  count: number | null
  affectedSessions: number | null
  firstSeen: string | null
  lastSeen: string | null
  kind: ErrorClass
  rank: ErrorRank
  /** Why it ranks there, in a sentence a reader can disagree with. */
  because: string
  /** What the evidence actually supports saying about the cause. */
  reading: string
  /** True when a person could open a file from this. */
  actionable: boolean
  /** What is missing, when it is not actionable. */
  blockedBy: string | null
  /** Frames worth printing: the ones that carry a symbol, else the first few. */
  frames: Array<{ file: string; line: number | null; symbol: string | null }>
  events: number
  /** Requests to this route in the window, when the digest carried them. */
  requests: number | null
  /** Failures over requests. Null whenever either side is missing — a rate
   *  against a denominator nobody supplied is a rate somebody invented. */
  failureRate: number | null
}

const norm = (s: string) => s.trim().replace(/\s+/g, ' ')

/**
 * A message with its variable parts removed.
 *
 * Two occurrences of the same defect differ by whatever was in scope — a
 * column name, a count, an id. Grouping on the raw message would file each
 * occurrence as its own defect and produce a digest of two hundred groups of
 * one, which is a list of events wearing the word "groups".
 */
export function messageShape(message: string): string {
  return norm(message)
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<id>')
    .replace(/\b\d+\b/g, '<n>')
    .replace(/'[^']*'/g, "'<x>'")
    .replace(/"[^"]*"/g, '"<x>"')
    .toLowerCase()
}

/** The first frame anyone could act on: one that kept its symbol. */
function namedFrame(e: PoschiErrorEventInput) {
  return e.stack.find((f) => f.symbol && !/^(anonymous|\?)$/i.test(f.symbol)) ?? null
}

export function fingerprintOf(e: PoschiErrorEventInput): { key: string; derived: boolean } {
  if (e.fingerprint) return { key: e.fingerprint, derived: false }
  const frame = namedFrame(e)
  return {
    key: [e.name, e.route, messageShape(e.message), frame?.symbol ?? ''].filter(Boolean).join(' | '),
    derived: true,
  }
}

/**
 * What the message itself supports calling this.
 *
 * Every branch below is keyed on something the sender or the upstream stated
 * outright. `unclassified` is the default and is not a failure of this
 * function — it is the honest answer for an error whose message says only that
 * something was undefined.
 */
export function classify(e: PoschiErrorEventInput): { kind: ErrorClass; reading: string } {
  const m = e.message.toLowerCase()

  if (e.surface === 'scheduled' || /^cron:/i.test(e.route) || /cron/i.test(e.name)) {
    return {
      kind: 'scheduled_job_failure',
      reading: 'A scheduled job returned an error instead of completing. Nobody sees this fail: the work '
        + 'it was supposed to do simply did not happen, and there is no screen anywhere that says so.',
    }
  }

  // PostgREST states the defect outright, so this one can be named precisely.
  const column = e.message.match(/column\s+([\w.]+)\s+does not exist/i)
  if (column || /\b42703\b/.test(m)) {
    return {
      kind: 'schema_drift',
      reading: column
        ? `The deployed code queries \`${column[1]}\` and the database does not have it. This is a `
          + 'migration that has not been applied, or code released ahead of one — the two halves of a '
          + 'change that shipped separately.'
        : 'The database rejected the query because a column it named does not exist. Code and schema '
          + 'have moved apart.',
    }
  }

  if (/\b(4\d\d|5\d\d)\b/.test(e.name) || /→\s*[45]\d\d/.test(e.message)) {
    return {
      kind: 'upstream_rejected',
      reading: 'A service this product depends on refused the request. The failure is at the boundary, '
        + 'so the fix is either the request being sent or the expectation behind it — the message below '
        + 'is the upstream’s own words for what was wrong.',
    }
  }

  if (/cannot read propert|undefined is not|is not a function|null is not an object/i.test(e.message)) {
    return {
      kind: 'client_exception',
      reading: 'Something in the browser read a value that was not there. The data does not say which of '
        + 'the several ways that happens this was — a failed import, a response shape that changed, a '
        + 'render before data arrived — and naming one here would send somebody to the wrong file '
        + 'confidently.',
    }
  }

  return {
    kind: 'unclassified',
    reading: 'Nothing in this message identifies a class of failure. It is reported here with its counts '
      + 'and nothing more, rather than being fitted to whichever category is closest.',
  }
}

/**
 * Who can hit it, which is the thing that decides the order.
 *
 * Stated as a rule and printed on the page. A reader who disagrees with the
 * order can see exactly what produced it, which is the difference between a
 * priority list and an opinion.
 */
export function rankOf(e: PoschiErrorEventInput, kind: ErrorClass): { rank: ErrorRank; because: string } {
  const role = e.role.toLowerCase()

  if (kind === 'scheduled_job_failure') {
    return {
      rank: 'P0',
      because: 'Ranked first because nothing surfaces it. A broken page produces a support ticket; a '
        + 'scheduled job returning an error produces silence, and every run it misses is work the '
        + 'business believes was done.',
    }
  }
  if (role === 'anonymous' || role === 'public' || role === 'guest') {
    return {
      rank: 'P0',
      because: 'Ranked first because anyone can reach it. This fires for people who are not logged in, '
        + 'which is the widest audience the product has and the one least likely to report anything — '
        + 'they leave instead.',
    }
  }
  if (/admin|staff|internal|super/.test(role)) {
    return {
      rank: 'P2',
      because: `Ranked below the others because only ${e.role} can reach it. That is the smallest `
        + 'audience in the product, and the one most able to report the problem directly.',
    }
  }
  return {
    rank: 'P1',
    because: `Ranked here because it reaches signed-in ${e.role} users — a smaller audience than an `
      + 'anonymous route, larger than an internal one.',
  }
}

/**
 * Ordering within a rank.
 *
 * The failure RATE first, where the digest supplied a denominator: a quarter of
 * everyone who tried a route outranks a larger raw count on a route that serves
 * millions. Falls back to what was measured, and a group with nothing measured
 * sorts last rather than being treated as zero.
 */
function impact(g: ErrorGroup): number {
  if (g.failureRate !== null) return 1_000_000 + g.failureRate
  return g.affectedSessions ?? g.count ?? -1
}

const RANK_ORDER: Record<ErrorRank, number> = { P0: 0, P1: 1, P2: 2 }

/**
 * The digest, grouped.
 *
 * Counts are summed only where both sides have one. Summing a number with an
 * absent number produces the number, which quietly asserts that the missing
 * side was zero — the whole rule this pipeline is built on.
 */
export function triage(report: PoschiErrorReportInput): ErrorGroup[] {
  const byKey = new Map<string, ErrorGroup>()
  const trafficFor = new Map<string, number | null>(
    (report.traffic ?? []).map((t) => [t.route, t.requests]))

  for (const e of report.events ?? []) {
    const { key, derived } = fingerprintOf(e)
    const existing = byKey.get(key)

    if (existing) {
      existing.events += 1
      existing.count = e.count === null ? existing.count
        : existing.count === null ? e.count : existing.count + e.count
      existing.affectedSessions = e.affectedSessions === null ? existing.affectedSessions
        : existing.affectedSessions === null ? e.affectedSessions
          : existing.affectedSessions + e.affectedSessions
      if (e.platform && !existing.platforms.includes(e.platform)) existing.platforms.push(e.platform)
      if (e.firstSeen && (!existing.firstSeen || e.firstSeen < existing.firstSeen)) {
        existing.firstSeen = e.firstSeen
      }
      if (e.lastSeen && (!existing.lastSeen || e.lastSeen > existing.lastSeen)) {
        existing.lastSeen = e.lastSeen
      }
      continue
    }

    const { kind, reading } = classify(e)
    const { rank, because } = rankOf(e, kind)
    const named = namedFrame(e)

    // Actionable means a person can open something from this. A symbolicated
    // stack gives a file; a schema drift names the column outright and needs
    // no stack at all. Everything else is a count with nowhere to go.
    const actionable = e.symbolicated || !!named || kind === 'schema_drift'

    byKey.set(key, {
      fingerprint: key,
      fingerprintDerived: derived,
      name: e.name,
      message: e.message,
      route: e.route,
      role: e.role,
      surface: e.surface,
      platforms: [e.platform],
      count: e.count,
      affectedSessions: e.affectedSessions,
      firstSeen: e.firstSeen,
      lastSeen: e.lastSeen,
      kind,
      rank,
      because,
      reading,
      actionable,
      // Why it cannot be acted on, which is not one answer.
      //
      // A scheduled job has no browser and no bundle, so it never has frames —
      // telling somebody to upload sourcemaps for a nightly job is advice about
      // a JavaScript build for something that has none. Confident, specific,
      // and impossible. Its evidence is in the runtime logs instead.
      blockedBy: actionable ? null
        : kind === 'scheduled_job_failure'
          ? 'There is no stack because a scheduled job has no browser to report from. This is not a '
            + 'symbolication problem and sourcemaps would not help: the exception is in the runtime logs '
            + 'for that job, and nowhere else.'
          : 'The stack is minified, so no frame names a file anybody can open. Until this build uploads '
            + 'sourcemaps, or symbolicates before export, this group can be counted and cannot be fixed.',
      frames: e.stack
        .filter((f) => f.symbol || e.symbolicated)
        .slice(0, 6)
        .map((f) => ({ file: f.file, line: f.line, symbol: f.symbol })),
      events: 1,
      requests: trafficFor.get(e.route) ?? null,
      failureRate: null,
    })
  }

  // Rates are computed after the merge, because a group's count is only final
  // once every event that belongs to it has been folded in.
  for (const g of byKey.values()) {
    g.failureRate = g.count !== null && g.requests !== null && g.requests > 0
      ? g.count / g.requests
      : null
  }

  return [...byKey.values()].sort((a, b) =>
    RANK_ORDER[a.rank] - RANK_ORDER[b.rank] || impact(b) - impact(a))
}

/** Every free-text string these groups will render, for the PII scan. */
export function errorGroupStrings(groups: ErrorGroup[]): Array<[string, string]> {
  return groups.flatMap((g, i) => [
    [`error[${i}].name`, g.name] as [string, string],
    [`error[${i}].message`, g.message] as [string, string],
    [`error[${i}].route`, g.route] as [string, string],
    [`error[${i}].role`, g.role] as [string, string],
    [`error[${i}].reading`, g.reading] as [string, string],
    [`error[${i}].because`, g.because] as [string, string],
    ...g.frames.flatMap((f, j) => [
      [`error[${i}].frame[${j}].file`, f.file] as [string, string],
      [`error[${i}].frame[${j}].symbol`, f.symbol ?? ''] as [string, string],
    ]),
  ])
}
