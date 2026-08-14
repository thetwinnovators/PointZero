// daemon/src/producers/researchGoals.ts
//
// What the research is FOR.
//
// The first version searched followed topics, so FlowAgent spent its reading
// on "UX Design" and "Claude Design". Interesting, but neither moves either
// money goal, and a research loop with no purpose is just a clipping service.
//
// Every query here is derived from a measured gap:
//
//   trading      — the strategy and regime pairs that are actually losing, and
//                  the one closest to clearing the promotion ladder
//   ventures     — the pillars holding idea scores under 85. Feasibility has
//                  never exceeded 7 in fourteen attempts and Defensibility
//                  averages 5.5; those two are the whole gap, so those two are
//                  what gets read about
//   opportunity  — monetisation in the domains the user already works in
//
// A document filed by this loop carries the goal it serves and the gap it was
// meant to close, so "why is this in my library?" always has an answer.

import { humanise, type ObservableScorecardRow, type ObservableVentureItem } from './observe.js'
import { aggregateByStrategyRegime } from './observe.js'

export type GoalId = 'trading' | 'ventures' | 'opportunity'

export const GOAL_LABEL: Record<GoalId, string> = {
  trading: 'Trading edge',
  ventures: 'Idea quality',
  opportunity: 'New income',
}

export interface ResearchGoal {
  goal: GoalId
  query: string
  /** The measured gap this is meant to close. Stored on the document. */
  why: string
}

/** Enough sample to be a real result rather than a run of luck. */
const MIN_SAMPLE = 20
/** Pillar score below which a venture dimension is what is holding ideas back. */
const WEAK_PILLAR = 7

// ── Trading ──────────────────────────────────────────────────────────────────

/** Reads the scorecard for what is losing and what is nearly proven, and asks
 *  about those. Generic "day trading tips" would be worthless; "how to trade
 *  failed breakout fades in range-bound conditions" is a question about a
 *  specific measured hole. */
export function tradingQueries(rows: ObservableScorecardRow[]): ResearchGoal[] {
  const cells = aggregateByStrategyRegime(rows ?? []).filter((r) => (r.sample_size ?? 0) >= MIN_SAMPLE)
  if (!cells.length) return []

  const out: ResearchGoal[] = []
  const byExpectancy = [...cells].sort((a, b) => Number(a.expectancy_r ?? 0) - Number(b.expectancy_r ?? 0))

  const worst = byExpectancy[0]
  if (worst && Number(worst.expectancy_r ?? 0) < 0) {
    const s = humanise(worst.strategy).toLowerCase()
    const r = humanise(worst.regime).toLowerCase()
    out.push({
      goal: 'trading',
      query: `${s} strategy rules and failure modes in ${r} conditions`,
      why: `${humanise(worst.strategy)} loses ${Math.abs(Number(worst.expectancy_r)).toFixed(2)}R per trade in ${humanise(worst.regime)} over ${worst.sample_size} trades — the worst cell on the scorecard.`,
    })
  }

  // The cell with the most evidence behind it is the one nearest a real
  // promotion, so improving it is worth more than improving a thin one.
  const deepest = [...cells].sort((a, b) => (b.sample_size ?? 0) - (a.sample_size ?? 0))[0]
  if (deepest && deepest !== worst) {
    out.push({
      goal: 'trading',
      query: `improving expectancy and win rate for ${humanise(deepest.strategy).toLowerCase()} setups`,
      why: `${humanise(deepest.strategy)} has the deepest record (${deepest.sample_size} trades) so it is closest to clearing the ladder.`,
    })
  }

  // Drawdown is the hard ceiling: peak drawdown only ratchets up, so a cell
  // past the limit can never qualify however its expectancy recovers.
  const bleeding = cells.find((c) => Number(c.max_dd_r ?? 0) > 5)
  if (bleeding) {
    out.push({
      goal: 'trading',
      query: `reducing maximum drawdown in intraday ${humanise(bleeding.strategy).toLowerCase()} trading`,
      why: `${humanise(bleeding.strategy)} × ${humanise(bleeding.regime)} has drawn down ${Number(bleeding.max_dd_r).toFixed(1)}R against a ceiling of 5R, so it cannot be promoted as it stands.`,
    })
  }

  return out
}

// ── Ventures ─────────────────────────────────────────────────────────────────

export interface PillarSummary { name: string; average: number; best: number }

/** Average and best per pillar across scored ideas. The gap to 85 lives in
 *  whichever pillar never scores well, so that is what needs reading. */
export function summarisePillars(items: ObservableVentureItem[]): PillarSummary[] {
  const acc = new Map<string, number[]>()
  for (const item of items ?? []) {
    // Pillars live inside stage5, which is stored as JSON text on some rows
    // and as an object on others depending on how the item was written.
    let stage5: any = (item as any)?.stage5
    if (typeof stage5 === 'string') { try { stage5 = JSON.parse(stage5) } catch { stage5 = null } }
    const pillars = stage5?.pillars ?? (item as any)?.pillars
    if (!pillars || typeof pillars !== 'object') continue
    for (const [name, val] of Object.entries(pillars as Record<string, any>)) {
      const score = Number(val?.score)
      if (Number.isFinite(score)) (acc.get(name) ?? acc.set(name, []).get(name)!).push(score)
    }
  }
  return [...acc.entries()]
    .map(([name, arr]) => ({
      name,
      average: Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2)),
      best: Math.max(...arr),
    }))
    .sort((a, b) => a.average - b.average)
}

const PILLAR_QUERY: Record<string, string> = {
  Feasibility:       'what makes an AI product technically feasible to build and ship solo',
  Defensibility:     'building a durable moat for a small AI software product',
  Viability:         'pricing and unit economics for small B2B AI software',
  Desirability:      'validating demand for a B2B software product before building',
  Responsibility:    'responsible AI product design and compliance for small vendors',
  WillingnessToPay:  'getting business customers to pay for software and pricing research',
  ProblemSeverity:   'finding severe expensive business problems worth solving',
  CompetitivePressure: 'competing against incumbents as a small software vendor',
}

/** `WillingnessToPay` -> `willingness to pay`. The scorer invents pillar names,
 *  and a run-together word is an unsearchable query — the first live plan asked
 *  for "improving willingnesstopay in a software venture". */
export function splitPillarName(name: string): string {
  return String(name ?? '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

export function ventureQueries(items: ObservableVentureItem[]): ResearchGoal[] {
  const pillars = summarisePillars(items)
  const out: ResearchGoal[] = []

  for (const p of pillars.filter((x) => x.average < WEAK_PILLAR).slice(0, 2)) {
    out.push({
      goal: 'ventures',
      query: PILLAR_QUERY[p.name] ?? `improving ${splitPillarName(p.name)} for a small software business`,
      why: `${p.name} averages ${p.average}/10 across your scored ideas and has never beaten ${p.best} — it is a main reason none reach 85.`,
    })
  }

  // The best idea so far is the one worth closing the gap on, so look for what
  // already exists in its space rather than reading in the abstract.
  const best = [...(items ?? [])]
    .filter((i) => typeof i.compositeScore === 'number')
    .sort((a, b) => (b.compositeScore ?? 0) - (a.compositeScore ?? 0))[0]
  if (best?.title) {
    out.push({
      goal: 'ventures',
      query: `existing products and market size for ${String(best.title).slice(0, 60)}`,
      why: `"${best.title}" is your highest scoring idea at ${best.compositeScore}/100 — ${85 - (best.compositeScore ?? 0)} points short of the bar.`,
    })
  }

  return out
}

// ── Opportunity ──────────────────────────────────────────────────────────────

/** Monetisation in the domains the user already works in. Generic
 *  "how to make money online" would return spam; anchoring to their own
 *  subjects keeps it in territory they can actually act on. */
export function opportunityQueries(topics: string[]): ResearchGoal[] {
  const domain = (topics ?? []).map((t) => String(t ?? '').trim()).filter(Boolean)[0]
  const out: ResearchGoal[] = [{
    goal: 'opportunity',
    query: 'profitable small software businesses started by one person this year',
    why: 'Neither money goal is being met yet, so FlowAgent is looking for routes that have worked for others recently.',
  }]
  if (domain) {
    out.push({
      goal: 'opportunity',
      query: `how people are monetising ${domain.toLowerCase()} tools and services`,
      why: `${domain} is a subject you already follow, so a route to income there is one you could start from.`,
    })
  }
  return out
}

// ── Plan ─────────────────────────────────────────────────────────────────────

/**
 * The run's reading list, interleaved so one goal cannot crowd out the others
 * when a run is capped part-way through.
 */
export function buildResearchPlan(
  scorecard: ObservableScorecardRow[],
  ventureItems: ObservableVentureItem[],
  topics: string[],
): ResearchGoal[] {
  const buckets = [tradingQueries(scorecard), ventureQueries(ventureItems), opportunityQueries(topics)]
  const plan: ResearchGoal[] = []
  for (let i = 0; i < Math.max(...buckets.map((b) => b.length), 0); i++) {
    for (const b of buckets) if (b[i]) plan.push(b[i]!)
  }
  return plan
}
