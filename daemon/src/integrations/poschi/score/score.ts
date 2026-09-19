// daemon/src/integrations/poschi/score/score.ts
//
// One technical score for POSCHI, across five readings.
//
// ── A score is a collapse, so it is built to collapse as little as possible ──
//
// Every report in this integration exists to keep things apart that look alike:
// severity from confidence, absence from failure, "not in these files" from
// "not in the product". A single number undoes all of that, which is why the
// dimensions are the artefact here and the composite is a convenience printed
// beside them rather than the headline.
//
// Three rules hold it together.
//
// A dimension with no data scores null, never zero. Nobody having pulled the
// error feed is not the same as a product with no errors, and a zero would say
// the second while meaning the first.
//
// The composite is the mean of the dimensions that HAVE data, and it always
// states how many of the five that was. A score covering three of five is a
// different claim from one covering five, and printing them identically is the
// dishonesty a dashboard makes easiest.
//
// And the whole card carries provenance. A score computed from an unverified
// folder is a score about that folder. It is still printed — a refusal here
// would just hide the arithmetic — but it is labelled, because a number is the
// most quotable thing in any report and this one travels without its caveats.

import type { StoredAnalyses } from '../product/runAnalyses.js'
import type { Checklist } from '../errors/checklist.js'

export interface ScoreFact {
  k: string
  v: string
  /** Drawn as met or unmet. Undefined where the fact is context rather than a
   *  thing that can be good or bad — a count of screens is neither. */
  good?: boolean
}

export interface Dimension {
  id: 'errors' | 'product' | 'quality' | 'seo' | 'market'
  label: string
  /** 0–100, or null when nothing was available to score. */
  score: number | null
  /** What the number was computed from, in a sentence. */
  basis: string
  facts: ScoreFact[]
  /** Set when score is null: what is missing and who would supply it. */
  missing?: string
}

export interface TechnicalScore {
  dimensions: Dimension[]
  /** Mean of the scored dimensions, or null when none could be scored. */
  composite: number | null
  covered: number
  total: number
  /** The sentence a reader should leave with, including what it does not cover. */
  verdict: string
  provenance: { verified: boolean; detail: string }
}

const pct = (n: number, d: number) => (d === 0 ? 0 : Math.round((n / d) * 100))
const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)))

/** The error log: what has been triaged, not what exists. */
function errorsDimension(checklist: Checklist): Dimension {
  const rows = Object.values(checklist)
  const closed = rows.filter((r) => r.state === 'done' || r.state === 'wont_fix').length
  const open = rows.length - closed

  // ── Too few to score, rather than a flattering number from one row ──
  //
  // A checklist holding a single closed item scores 100, and that 100 then
  // drags the composite up by a fifth on the strength of one decision. The
  // percentage is arithmetically correct and says nothing, which is the worst
  // combination available to a score.
  const ENOUGH = 5
  if (rows.length < ENOUGH) {
    return {
      id: 'errors',
      label: 'Error log & reports',
      score: null,
      basis: rows.length === 0
        ? 'The triage checklist is empty.'
        : `Only ${rows.length} error${rows.length === 1 ? ' has' : 's have'} been triaged.`,
      facts: rows.length > 0 ? [{ k: 'Triaged', v: String(rows.length) }] : [],
      missing: rows.length === 0
        ? 'Nobody has pulled or triaged the error feed. That is an absence of looking, not an '
          + 'absence of errors, so this scores nothing rather than full marks.'
        : `A closed-rate over ${rows.length} row${rows.length === 1 ? '' : 's'} would be a `
          + `percentage with nothing behind it. It scores once ${ENOUGH} have been triaged.`,
    }
  }

  return {
    id: 'errors',
    label: 'Error log & reports',
    score: clamp(pct(closed, rows.length)),
    basis: 'The share of triaged errors that have been closed. It says nothing about errors nobody '
      + 'has triaged yet.',
    facts: [
      { k: 'Triaged', v: String(rows.length) },
      { k: 'Closed', v: String(closed), good: closed > 0 },
      { k: 'Still open', v: String(open), good: open === 0 },
    ],
  }
}

/** Product intel: can this product measure itself, and does it know who its
 *  screens are for. Both are about knowledge rather than about features. */
function productDimension(a: StoredAnalyses): Dimension {
  const funnels = a.product.audit.funnels
  const stages = funnels.reduce((n, f) => n + f.events.length, 0)
  const measurable = funnels.reduce((n, f) => n + f.measurable, 0)
  const routes = a.product.map.sitemap.length
  const resolved = routes - a.product.map.unresolved

  if (routes === 0 && stages === 0) {
    return {
      id: 'product',
      label: 'Product intel',
      score: null,
      basis: 'No router and no measurement contract were read.',
      facts: [],
      missing: 'Nothing was derived from the checkout, so there is nothing to score.',
    }
  }

  // Measurement counts double: a product that knows who its screens are for and
  // cannot tell whether anybody completes anything still cannot be improved on
  // evidence.
  const measured = pct(measurable, stages)
  const audience = pct(resolved, routes)
  return {
    id: 'product',
    label: 'Product intel',
    score: clamp((measured * 2 + audience) / 3),
    basis: 'Journey stages that emit anything, weighted double, against screens whose audience '
      + 'could be established.',
    facts: [
      { k: 'Measurable stages', v: `${measurable} of ${stages}`, good: measurable > 0 },
      { k: 'Screens with an audience', v: `${resolved} of ${routes}`, good: resolved === routes },
      { k: 'Route-level guards', v: a.product.map.guardsFound ? 'present' : 'none', good: a.product.map.guardsFound },
    ],
  }
}

/** Engineering quality: can this be changed safely. */
function qualityDimension(a: StoredAnalyses): Dimension {
  const m = a.quality.metrics
  const high = a.quality.findings.filter((f) => f.severity === 'high').length

  // Four things that decide whether a change is safe, plus a penalty for how
  // much of the codebase sits in files too large to hold in one head.
  const parts = [
    m.testFiles > 0 ? 100 : 0,
    m.hasTestRunner ? 100 : 0,
    m.hasCi ? 100 : 0,
    clamp(100 - m.outlierShare * 100),
  ]
  const base = parts.reduce((x, y) => x + y, 0) / parts.length
  return {
    id: 'quality',
    label: 'Engineering quality',
    // Each high-severity finding costs, with a floor: a product does not become
    // worthless at the eleventh finding, and a score that hits zero stops
    // distinguishing between bad and worse.
    score: clamp(Math.max(10, base - high * 6)),
    basis: 'Tests, a runner, CI and how concentrated the code is, less a penalty per high-severity '
      + 'finding.',
    facts: [
      { k: 'Test files', v: String(m.testFiles), good: m.testFiles > 0 },
      { k: 'Test runner', v: m.hasTestRunner ? 'configured' : 'none', good: m.hasTestRunner },
      { k: 'CI', v: m.hasCi ? 'configured' : 'none', good: m.hasCi },
      { k: 'High-severity findings', v: String(high), good: high === 0 },
    ],
  }
}

/** SEO and link previews: what a crawler and a chat app make of a shared link. */
function seoDimension(a: StoredAnalyses): Dimension {
  const f = a.seo.facts
  const head: Array<[string, boolean]> = [
    ['Title', !!f.title],
    ['Description', !!f.description],
    ['Language', !!f.lang],
    ['Canonical', f.canonical],
    ['Open Graph', f.openGraph.length > 0],
    ['Twitter card', f.twitter.length > 0],
    ['robots.txt', f.hasRobots],
    ['sitemap.xml', f.hasSitemapXml],
    ['Title per route', f.perRouteTitles],
    ['Server rendered', f.serverRendered],
  ]
  const present = head.filter(([, ok]) => ok).length
  const alt = f.images.total === 0 ? 100 : pct(f.images.withAlt, f.images.total)

  return {
    id: 'seo',
    label: 'SEO & link previews',
    score: clamp((pct(present, head.length) * 2 + alt) / 3),
    basis: 'Head elements present, weighted double, against images carrying alt text. Read from the '
      + 'entry HTML; a tag injected at the edge would not appear.',
    facts: [
      { k: 'Head elements', v: `${present} of ${head.length}`, good: present === head.length },
      { k: 'Open Graph', v: f.openGraph.length ? `${f.openGraph.length} tags` : 'none', good: f.openGraph.length > 0 },
      { k: 'Images with alt', v: `${f.images.withAlt} of ${f.images.total}`, good: f.images.withAlt === f.images.total },
      { k: 'Public routes', v: f.publicRoutes === null ? 'not established' : String(f.publicRoutes) },
    ],
  }
}

/** Marketplace health: the ceiling on liquidity, never the level. */
function marketDimension(a: StoredAnalyses): Dimension {
  const p = a.marketplace.primitives
  if (p.length === 0) {
    return {
      id: 'market',
      label: 'Marketplace health',
      score: null,
      basis: 'No primitives were looked for.',
      facts: [],
      missing: 'Nothing was derived from the checkout, so there is nothing to score.',
    }
  }

  const built = p.filter((x) => x.inApi).length
  const unreached = p.filter((x) => x.inApi && x.hasRoute === false).length
  const vocabularies = (a.marketplace.statusVocabularies.upper.length > 0 ? 1 : 0)
    + (a.marketplace.statusVocabularies.lower.length > 0 ? 1 : 0)

  // A built primitive nothing reaches counts as half: the engineering exists
  // and none of the value does.
  const effective = built - unreached * 0.5
  const base = pct(Math.round(effective * 10), p.length * 10)
  return {
    id: 'market',
    label: 'Marketplace health',
    // Two status vocabularies make every marketplace number wrong in a way
    // nobody can see, which is worth more than a rounding penalty.
    score: clamp(base - (vocabularies > 1 ? 15 : 0)),
    basis: 'Primitives built, with one reachable by nothing counted as half, less a penalty for a '
      + 'second status vocabulary.',
    facts: [
      { k: 'Primitives built', v: `${built} of ${p.length}`, good: built === p.length },
      { k: 'Built but unreachable', v: String(unreached), good: unreached === 0 },
      { k: 'Status vocabularies', v: String(vocabularies), good: vocabularies <= 1 },
    ],
  }
}

export interface ScoreInput {
  analyses: StoredAnalyses
  checklist: Checklist
  provenance: { verified: boolean; detail: string }
}

export function technicalScore(input: ScoreInput): TechnicalScore {
  const dimensions: Dimension[] = [
    errorsDimension(input.checklist),
    productDimension(input.analyses),
    qualityDimension(input.analyses),
    seoDimension(input.analyses),
    marketDimension(input.analyses),
  ]

  const scored = dimensions.filter((d) => d.score !== null)
  const composite = scored.length === 0
    ? null
    : Math.round(scored.reduce((n, d) => n + (d.score ?? 0), 0) / scored.length)

  const coverage = scored.length === dimensions.length
    ? 'all five readings'
    : `${scored.length} of the ${dimensions.length} readings — the rest had nothing to score`

  const verdict = composite === null
    ? 'Nothing could be scored. That is a statement about what has been run, not about the product.'
    : `${composite} out of 100, across ${coverage}.`
      + (input.provenance.verified
        ? ''
        : ' It describes the files that were read, and nothing proves those are the product.')

  return {
    dimensions,
    composite,
    covered: scored.length,
    total: dimensions.length,
    verdict,
    provenance: input.provenance,
  }
}
