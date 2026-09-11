// daemon/src/core/agents/reviewDetail.ts
//
// The part of a review that makes it arguable.
//
// ── Why these fields, and why they are required ─────────────────────────────
//
// "Proceed" and "research more" are the review's conclusion. On their own they
// are not reviewable — you cannot disagree with a verdict whose inputs are not
// stated. So a review has to say what was observed, of whom, how much of it
// there was, what it was compared against, what the data cannot tell you,
// what else would explain it, and what would settle it.
//
// Each of those has a specific failure it prevents:
//
//   observed / segment   "no-shows are up" is not a finding until you know
//                        up among whom, from what
//   sampleSize           a rate over 8 bookings and a rate over 8000 are
//                        different claims that render identically
//   baseline             a number with nothing to compare it to is a number
//   limits               absence of a field is not absence of the thing
//   alternatives         the first explanation that fits is rarely the only one
//   confounders          the reason product decisions go wrong on clean data
//   causalConfidence     what kind of claim this can support at all
//   nextBestTest         a criticism with no next step is an obstacle
//
// ── The confounders are candidates, not findings ────────────────────────────
//
// Nothing here detects a confounder. It cannot: a confounder is a fact about
// the world, and this has only the claim's wording. What it does is raise the
// ones that are known to matter for the kind of claim being made, so they are
// answered rather than unconsidered. They are labelled as prompts throughout,
// because a list of suspicions presented as findings would be its own
// fabrication.

import type { CausalConfidence } from './causal.js'

export interface ReviewDetail {
  /** What was actually measured or read. */
  observed: string
  /** Who or what it covers. "All providers" and "providers who joined this
   *  quarter" support different claims. */
  segment: string
  /** How many records stand behind it. Null when nothing said — which is not
   *  the same as zero, and must not render as it. */
  sampleSize: number | null
  /** What the observation is compared against. Null when nothing was. */
  baseline: string | null
  /** What this data cannot tell you, whatever it says. */
  dataQualityLimits: string[]
  /** Other readings that fit the same observation. */
  alternativeExplanations: string[]
  /** Things that could move both the cause and the effect. Prompts to answer,
   *  not detected facts. */
  confounders: string[]
  causalConfidence: CausalConfidence
  /** The cheapest thing that would separate the explanations. */
  nextBestTest: string
}

/**
 * Confounders worth raising, by the kind of claim.
 *
 * Chosen because each has actually reversed a product conclusion somewhere, not
 * because it sounds rigorous. Matched on the claim's own wording — crude, and
 * honest about being crude: a prompt that is sometimes irrelevant costs a
 * moment, and a confounder nobody raised costs a quarter.
 */
// Stems carry an explicit \w* and never a trailing word boundary. A trailing
// boundary requires the stem to END the word, so "no-show" would miss
// "no-shows" and "activat" would match nothing at all - the same mistake that
// once left four of the Ask panel's own advertised questions unanswerable.
const CONFOUNDER_PROMPTS: Array<{ when: RegExp; prompts: string[] }> = [
  {
    when: /\b(no.?show\w*|cancel\w*|miss\w* appointment\w*|attendance)/i,
    prompts: [
      'Seasonality — no-show rates move with holidays, weather and term dates, and a policy change made in one season is compared against another.',
      'Service type — short, cheap appointments are missed more often than long expensive ones, so a mix that shifted will move the rate on its own.',
      'Booking lead time — appointments booked further ahead are missed more, independently of anything the provider does.',
    ],
  },
  {
    when: /\b(deposit\w*|payment\w*|pric\w*|fee\w*|charg\w*)/i,
    prompts: [
      'Selection — providers who already have reliable clients may never bother setting a deposit, so the policy marks out who had the problem rather than solving it.',
      'Price level — a deposit is a different proposition on a £20 service and a £200 one.',
    ],
  },
  {
    when: /\b(activat\w*|onboard\w*|set.?up|first booking\w*|sign.?up\w*)/i,
    prompts: [
      'Acquisition channel — providers who arrive through a referral activate at a different rate from those who find you in search, whatever the onboarding does.',
      'Cohort maturity — a cohort measured at 30 days and one measured at 90 are not comparable, and the newest cohort is always the least activated.',
      'Survivorship — providers who left are not in the data, so activation among those who stayed flatters itself.',
    ],
  },
  {
    when: /\b(retention|retain\w*|churn\w*|rebook\w*|repeat\w*|return\w*|loyal\w*)/i,
    prompts: [
      'Tenure mix — retention measured across cohorts of different ages moves when the mix changes, with no change in behaviour.',
      'Client type — one-off clients and regulars are different populations, and a shift between them looks like a retention change.',
    ],
  },
  {
    when: /\b(marketing|campaign\w*|promotion\w*|discount\w*|ambassador\w*)/i,
    prompts: [
      'Concurrent activity — a campaign running in the same window explains the same movement, and rarely appears in the data being read.',
    ],
  },
]

/** Raised for any claim resting on observational data, because they apply to
 *  all of it. */
const UNIVERSAL_PROMPTS = [
  'Instrumentation change — a metric that moved when the tracking changed did not move in the world.',
  'Anything else shipped in the same window. Product changes rarely arrive alone.',
]

export function confoundersFor(claim: string, causal: CausalConfidence): string[] {
  // A controlled comparison is what rules these out. Raising them anyway would
  // teach the reader to skip the list.
  if (causal === 'controlled') return []
  const text = String(claim ?? '')
  const out: string[] = []
  for (const { when, prompts } of CONFOUNDER_PROMPTS) {
    if (when.test(text)) out.push(...prompts)
  }
  if (causal === 'correlational' || causal === 'quasi_experimental') out.push(...UNIVERSAL_PROMPTS)
  // Deduplicated, and capped: a list nobody reads to the end protects nobody.
  return [...new Set(out)].slice(0, 6)
}

/**
 * Readings that fit the same observation.
 *
 * Deliberately generic, and deliberately stated. The specific alternative is
 * the reviewer's job; naming the *shapes* is what stops the first explanation
 * being treated as the only one.
 */
export function alternativeExplanationsFor(claim: string, causal: CausalConfidence): string[] {
  if (causal === 'controlled') {
    return ['The effect is real but smaller outside the tested group.']
  }
  const out = [
    'Reverse direction — the thing being called an effect may be what produced the supposed cause.',
    'A third factor moves both, and neither is acting on the other.',
    'The difference is between who ended up in each group, not between what happened to them.',
  ]
  if (causal === 'anecdotal' || causal === 'none') {
    out.unshift('There is no pattern here yet — one observation is consistent with almost anything.')
  }
  return out
}

/**
 * What this kind of data cannot tell you.
 *
 * Written about the data's shape rather than its content, because that is what
 * can be known without reading it. The Poschi line is the one that matters
 * most: a field that is absent in an export is absent from the export.
 */
export function dataQualityLimitsFor(opts: {
  causal: CausalConfidence
  fromProductData: boolean
  redactedFields: number
  sampleSize: number | null
}): string[] {
  const limits: string[] = []
  if (opts.sampleSize === null) {
    limits.push('The sample size was not stated, so the precision of any rate here is unknown.')
  } else if (opts.sampleSize < 30) {
    limits.push(`${opts.sampleSize} record(s) — small enough that ordinary variation will move any rate computed from it.`)
  }
  if (opts.fromProductData) {
    limits.push('Product data records what people did, not why, and not what they would have done otherwise.')
    limits.push('Only users who reached the instrumented step appear at all, so anyone who dropped out earlier is invisible.')
  }
  if (opts.redactedFields > 0) {
    // The distinction the redactor exists to preserve, restated where it is
    // about to be reasoned from.
    limits.push(
      `${opts.redactedFields} personal value(s) were withheld before this was read — their absence here is not `
      + 'evidence that Poschi does not hold them.',
    )
  }
  if (opts.causal !== 'controlled') {
    limits.push('Nothing was assigned, so the groups being compared differ in ways beyond the one being studied.')
  }
  return limits
}

/** The cheapest thing that would move the claim up a rung. */
export function nextBestTestFor(causal: CausalConfidence, claim: string): string {
  switch (causal) {
    case 'controlled':
      return 'Repeat on a different cohort to see whether the effect size holds outside the tested group.'
    case 'quasi_experimental':
      return 'Hold back a comparable group chosen the same way, so the before-and-after has something to be measured against.'
    case 'correlational':
      return 'Change the one thing for a randomly chosen half and leave the rest alone. '
        + 'Until something is assigned rather than chosen, the explanations cannot be separated.'
    case 'anecdotal':
      return 'Find the same pattern in a second, independently gathered source before designing anything around it.'
    case 'none':
    default:
      return 'Gather any measurement of the thing in question.'
  }
}
