// daemon/src/core/agents/causal.ts
//
// How strongly the evidence supports a claim about cause.
//
// ── Why this is separate, and why it is a ceiling ───────────────────────────
//
// The Critic's other checks ask how *well supported* a conclusion is: how many
// sources, how diverse, how calibrated. None of them asks what kind of claim
// the evidence can support at all, and those are different questions. Twelve
// clean sources all observing the same association support an association
// twelve times over; they do not begin to support a cause.
//
// That gap matters most exactly where FlowAgent is heading. Booking data will
// say that providers without a deposit policy have more no-shows. Both the
// obvious readings — deposits prevent no-shows, and providers who already have
// reliable clients never bother setting a deposit — fit that observation
// perfectly, and only one of them survives actually changing the policy.
// Product decisions get made on the first reading all the time.
//
// So this returns a CEILING, never a score. Nothing downstream may frame a
// claim more strongly than the evidence design allows, however much of it there
// is and however good it looks.

import type { FlowEvidence } from '../contracts/index.js'

/**
 * What the evidence design can support, from weakest to strongest.
 *
 * The ladder is about how the data was *gathered*, not how much there is.
 * Moving up it requires a different kind of evidence, not more of the same.
 */
export type CausalConfidence =
  /** Nothing to reason from. */
  | 'none'
  /** One observation, or several that cannot be told apart from one. */
  | 'anecdotal'
  /** An association observed in data nobody intervened in. The ceiling for
   *  business analytics, however clean and however large. */
  | 'correlational'
  /** A before-and-after, a natural experiment, a cohort comparison. Rules out
   *  some explanations; not the ones that move with the thing being measured. */
  | 'quasi_experimental'
  /** A controlled comparison where the intervention was assigned rather than
   *  chosen. The only design that supports "this caused that". */
  | 'controlled'

/** How a claim at each level may be worded. The point of naming these is that
 *  a recommendation is written by something that will otherwise reach for the
 *  strongest available phrasing. */
export type Framing = 'no_claim' | 'observation' | 'association' | 'likely_cause'

const FRAMING_FOR: Record<CausalConfidence, Framing> = {
  none: 'no_claim',
  anecdotal: 'observation',
  correlational: 'association',
  quasi_experimental: 'association',
  controlled: 'likely_cause',
}

export const CAUSAL_ORDER: readonly CausalConfidence[] = [
  'none', 'anecdotal', 'correlational', 'quasi_experimental', 'controlled',
] as const

/** Evidence kinds that are observational whatever else is true of them. Data
 *  from a running product records what people did, never what they would have
 *  done otherwise. */
const OBSERVATIONAL_KINDS = new Set(['application_data', 'measurement', 'web_source', 'document', 'user_statement'])

/** The one kind that can carry a controlled comparison, and only when the
 *  experiment it came from actually had one. */
const EXPERIMENTAL_KIND = 'experiment_result'

export interface CausalAssessment {
  confidence: CausalConfidence
  /** The strongest wording this claim is entitled to. */
  framing: Framing
  /** Why it sits here. Written for a person about to argue with it. */
  reasons: string[]
  /** What would have to be true to move up one rung. */
  toStrengthen: string
}

/**
 * Where the evidence puts a claim on the ladder.
 *
 * `hasControlledOutcome` is passed in rather than inferred: whether an
 * experiment had a control group is a fact about how it was run, and no amount
 * of reading its result records can recover it. Defaulting it to false is the
 * safe direction — an experiment wrongly treated as observational understates a
 * real finding, while the reverse licenses a causal claim nobody earned.
 */
export function assessCausality(
  evidence: Array<Pick<FlowEvidence, 'kind' | 'sourceRef' | 'stance'>>,
  opts: { hasControlledOutcome?: boolean } = {},
): CausalAssessment {
  const reasons: string[] = []

  if (evidence.length === 0) {
    return {
      confidence: 'none',
      framing: 'no_claim',
      reasons: ['No evidence at all, so there is no claim to make about cause or association.'],
      toStrengthen: 'Gather any observation of the thing you want to reason about.',
    }
  }

  const experimental = evidence.filter((e) => e.kind === EXPERIMENTAL_KIND)
  const observational = evidence.filter((e) => OBSERVATIONAL_KINDS.has(e.kind))

  if (experimental.length > 0 && opts.hasControlledOutcome) {
    reasons.push(
      `${experimental.length} experiment result(s) from a controlled comparison, so the intervention was `
      + 'assigned rather than chosen.',
    )
    return {
      confidence: 'controlled',
      framing: 'likely_cause',
      reasons,
      toStrengthen: 'Repeat it on a different cohort before treating the effect size as stable.',
    }
  }

  if (experimental.length > 0) {
    // An experiment without a control is a before-and-after. It rules out some
    // explanations and not the ones that moved at the same time.
    reasons.push(
      `${experimental.length} experiment result(s), but no controlled comparison was recorded — `
      + 'this is a before-and-after, which anything else that changed in the same period also explains.',
    )
    return {
      confidence: 'quasi_experimental',
      framing: 'association',
      reasons,
      toStrengthen: 'Run it against a held-back group chosen the same way, so the comparison is to a real counterfactual.',
    }
  }

  if (observational.length === 0) {
    return {
      confidence: 'anecdotal',
      framing: 'observation',
      reasons: ['The evidence is of a kind this cannot place — treated as a single observation.'],
      toStrengthen: 'Record where each piece of evidence came from and how it was gathered.',
    }
  }

  // Distinct sources, because ten rows pulled from one table are one
  // observation of one system, not ten independent ones.
  const distinctSources = new Set(observational.map((e) => e.sourceRef)).size
  if (distinctSources < 2) {
    reasons.push(
      `All evidence comes from a single source, so there is one observation here however many records it holds.`,
    )
    return {
      confidence: 'anecdotal',
      framing: 'observation',
      reasons,
      toStrengthen: 'Find the same pattern in a second, independently gathered source.',
    }
  }

  const fromProduct = observational.filter((e) => e.kind === 'application_data').length
  reasons.push(
    fromProduct > 0
      ? `${fromProduct} record(s) come from product data, which records what people did and never what they `
        + 'would have done otherwise.'
      : `${distinctSources} independent observational source(s).`,
  )
  reasons.push('Nobody intervened, so every explanation that fits the same numbers is still open.')

  return {
    confidence: 'correlational',
    framing: 'association',
    reasons,
    toStrengthen:
      'Change one thing for a group chosen at random and compare against a group you left alone. '
      + 'Nothing short of that separates the explanations.',
  }
}

/** Whether a claim may be worded as causal. The single gate everything that
 *  writes a recommendation has to pass. */
export function mayClaimCause(assessment: Pick<CausalAssessment, 'framing'>): boolean {
  return assessment.framing === 'likely_cause'
}

/** Words that assert a cause. Checked against generated text so a
 *  recommendation cannot reach for the strongest available phrasing when the
 *  evidence does not carry it. */
const CAUSAL_LANGUAGE = [
  /\bcause[sd]?\b/i, /\bcausing\b/i, /\bbecause of\b/i, /\bdue to\b/i,
  /\bleads? to\b/i, /\bdrives?\b/i, /\bdriving\b/i, /\bresults? in\b/i,
  /\bmakes?\b.{0,20}\b(more|less|likely)\b/i, /\bimproves?\b/i, /\bincreases?\b/i,
  /\breduces?\b/i, /\bprevents?\b/i, /\bfixes\b/i, /\bsolves\b/i,
]

export function containsCausalLanguage(text: string): boolean {
  return CAUSAL_LANGUAGE.some((re) => re.test(String(text ?? '')))
}

/**
 * Restate a claim at the strength the evidence allows.
 *
 * Not a rewrite — the original stays visible, and this is what gets shown
 * beside it. Softening the wording silently would be worse than leaving it
 * strong, because the reader could no longer tell the claim had been checked.
 */
export function reframe(claim: string, assessment: CausalAssessment): string {
  const c = String(claim ?? '').trim()
  if (!c) return ''
  switch (assessment.framing) {
    case 'likely_cause':
      return c
    case 'association':
      return containsCausalLanguage(c)
        ? `Associated, not shown to cause: ${c}`
        : `Observed association: ${c}`
    case 'observation':
      return `Single observation, not a pattern: ${c}`
    case 'no_claim':
    default:
      return `Not supported by evidence: ${c}`
  }
}
