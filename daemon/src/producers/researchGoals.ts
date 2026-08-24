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
//   knowledge    — the subjects the library claims to care about and barely
//                  holds anything on, and the ones whose newest document is
//                  old enough that the field has moved on without it
//   trading      — the strategy and regime pairs that are actually losing, and
//                  the one closest to clearing the promotion ladder
//   ventures     — the pillars holding idea scores under 85
//   opportunity  — monetisation in the domains the user already works in
//
// A document filed by this loop carries the goal it serves and the gap it was
// meant to close, so "why is this in my library?" always has an answer.
//
// ── Query vs subject ─────────────────────────────────────────────────────────
//
// Each goal carries two strings, and the split is the reason this loop went
// from filing nothing to filing something. `query` is what a search engine is
// asked. `subject` is the handful of words an article must genuinely be about
// to be worth keeping.
//
// They used to be one string, judged against itself, and it quietly guaranteed
// zero results. A run on 2026-08-24 asked for "reducing maximum drawdown in
// intraday failed breakout fade trading", fetched ten articles, and rejected
// all ten at 0-7% term overlap — because no publisher writes the phrase
// "failed breakout fade", so a genuinely good article about drawdown control
// could not possibly contain enough of the question to survive being asked it.
// The filter looked strict. It was measuring the wrong thing.
//
// ── Angles ───────────────────────────────────────────────────────────────────
//
// Each gap emits several angles rather than one query. Two reasons. A gap has
// more than one useful reading, and — the practical one — a fixed query goes
// permanently barren: rejected URLs are remembered so they are not re-fetched
// every run, so a deterministic query returning the same twenty results has
// nothing fresh left by its second run. The same run found two of its four
// topics at `fresh: 0` for exactly this reason. Angles give the existing
// least-recently-searched cursor something to rotate through.

import { humanise, type ObservableScorecardRow, type ObservableVentureItem } from './observe.js'
import { aggregateByStrategyRegime } from './observe.js'

export type GoalId = 'knowledge' | 'trading' | 'ventures' | 'opportunity'

export const GOAL_LABEL: Record<GoalId, string> = {
  knowledge: 'Knowledge base',
  trading: 'Trading edge',
  ventures: 'Idea quality',
  opportunity: 'New income',
}

export interface ResearchGoal {
  goal: GoalId
  /** What the search engine is asked. */
  query: string
  /** What a kept article must actually be about. Judged against the fetched
   *  body — see the note above on why this is not the same as `query`. */
  subject: string
  /** The measured gap this is meant to close. Stored on the document. */
  why: string
}

/** Enough sample to be a real result rather than a run of luck. */
const MIN_SAMPLE = 20
/** Pillar score below which a venture dimension is what is holding ideas back. */
const WEAK_PILLAR = 7
/** A subject with no more than this many documents is one the library claims
 *  to follow and cannot actually answer a question about. */
export const THIN_COVERAGE = 2
/** Nothing added to a subject in this long means the reading is stale, however
 *  much of it there is. */
export const STALE_DAYS = 45
/** Empty followed subjects offered per plan. The live library has 22 followed
 *  topics and documents tagged for one of them, so this is a queue, not a
 *  shortlist — it just needs to be wider than one so a subject the web cannot
 *  answer does not stall the whole goal. */
export const MAX_EMPTY_SUBJECTS = 3
/** Tags that describe how a document arrived, or what shape it is, rather than
 *  what it is about. Researching "auto-research" would be a loop reading about
 *  itself; researching "landing-page" would file marketing advice under the
 *  claim that it closed a knowledge gap. */
const NON_SUBJECT_TAGS = new Set([
  // Provenance.
  'auto-research', 'untagged', 'imported', 'inbox', 'unsorted', 'misc', 'other', 'text',
  // Artefact types — what the document IS. All of these are live tags in the
  // library, applied by FlowAgent's own generators.
  'experiment-plan', 'product-prototype', 'one-pager', 'landing-page', 'build-kit',
  'brief', 'draft', 'note', 'notes', 'template', 'checklist', 'transcript',
  ...Object.values(GOAL_LABEL).map((v) => v.toLowerCase()),
])

/**
 * Whether a tag names something worth researching.
 *
 * Beyond the explicit list, a lowercase hyphenated slug is treated as an
 * artefact type rather than a subject. It is a heuristic, and it is stated as
 * one: every machine-applied tag in the library is a slug of that shape while
 * every subject tag is written the way a person writes a subject — "Claude
 * Code", "Agentic AI". The failure it risks is dropping a real subject someone
 * tagged in lowercase, so a tag the user explicitly follows always counts,
 * whatever its shape. The asymmetry is deliberate: missing a subject costs one
 * research angle, whereas researching "landing-page" puts documents in the
 * library under a false claim about why they are there.
 */
export function isResearchableSubject(tag: string, followed: string[] = []): boolean {
  const t = String(tag ?? '').trim()
  if (!t) return false
  if (NON_SUBJECT_TAGS.has(t.toLowerCase())) return false
  if ((followed ?? []).some((f) => String(f ?? '').trim().toLowerCase() === t.toLowerCase())) return true
  return !(t === t.toLowerCase() && t.includes('-'))
}

/** Internal enums that are not the words a publisher would use. Everything not
 *  listed is already ordinary trading vocabulary — `momentum_breakout`,
 *  `pullback_continuation` and `vwap_reclaim` are all searchable as they are. */
const STRATEGY_VOCAB: Record<string, string> = {
  orb: 'opening range breakout',
  failed_breakout_fade: 'false breakout fade',
  vwap_failure: 'VWAP rejection',
  pattern_rejection: 'chart pattern failure',
}

/** `failed_breakout_fade` -> `false breakout fade`. */
export function strategyPhrase(strategy: string): string {
  const key = String(strategy ?? '').trim().toLowerCase()
  return STRATEGY_VOCAB[key] ?? humanise(key).toLowerCase()
}

/** Longest subject this will insert into a query. Combined with templates of
 *  at most four fixed words it holds every query to seven, which is the
 *  practical ceiling before a search engine starts matching on whichever word
 *  it liked and returning noise. */
export const MAX_SUBJECT_WORDS = 3

/** Free text down to something short enough to be both searched and judged.
 *  A tag, an idea title and a regime enum all arrive here as sentences. */
export function subjectOf(text: string): string {
  return String(text ?? '').replace(/\s+/g, ' ').trim().split(' ').slice(0, MAX_SUBJECT_WORDS).join(' ')
}

// ── Knowledge base ───────────────────────────────────────────────────────────

export interface ObservableLibraryDoc {
  id: string
  title?: string
  tags?: string[]
  createdAt?: string
  updatedAt?: string | null
}

export interface SubjectCoverage {
  subject: string
  documents: number
  /** Days since the newest document on this subject. */
  ageDays: number
}

/**
 * How well the library covers each subject it holds. Counted from tags,
 * because a tag is the user's own statement that a document is about
 * something — inferring subjects from body text would let one long article
 * invent a dozen subjects nobody asked for.
 */
export function summariseCoverage(
  docs: ObservableLibraryDoc[],
  opts: { now?: Date; followed?: string[] } = {},
): SubjectCoverage[] {
  const now = opts.now ?? new Date()
  const acc = new Map<string, { count: number; newest: number }>()
  for (const doc of docs ?? []) {
    const stamp = Date.parse(String(doc?.updatedAt ?? doc?.createdAt ?? '')) || 0
    for (const raw of doc?.tags ?? []) {
      const tag = String(raw ?? '').trim()
      if (!isResearchableSubject(tag, opts.followed)) continue
      const prev = acc.get(tag)
      if (prev) { prev.count++; prev.newest = Math.max(prev.newest, stamp) }
      else acc.set(tag, { count: 1, newest: stamp })
    }
  }
  const nowMs = now.getTime()
  return [...acc.entries()]
    .map(([subject, v]) => ({
      subject,
      documents: v.count,
      // No usable date on any document is not the same as "added today", and
      // rounding it to zero would hide a whole subject from the stale check.
      ageDays: v.newest ? Math.max(0, Math.round((nowMs - v.newest) / 86_400_000)) : Number.POSITIVE_INFINITY,
    }))
    .sort((a, b) => a.documents - b.documents)
}

/**
 * Reading that makes the library better at answering questions, rather than
 * bigger. Two gaps, both measured: subjects held too thinly to answer anything,
 * and subjects whose newest material predates whatever has happened since.
 *
 * `followed` covers the case the coverage count cannot see — a subject the user
 * followed and never saved a single document about has no tag to be counted, so
 * it would otherwise never register as the biggest hole of all.
 */
export function knowledgeQueries(
  docs: ObservableLibraryDoc[],
  followed: string[] = [],
  now: Date = new Date(),
): ResearchGoal[] {
  const coverage = summariseCoverage(docs, { now, followed })
  const out: ResearchGoal[] = []
  const covered = new Set(coverage.map((c) => c.subject.toLowerCase()))

  // Followed subjects with nothing filed under them at all. More than one is
  // offered because a subject the search cannot answer would otherwise wedge
  // the goal on it permanently; the loop advances on its own as each fills,
  // since a kept document is tagged with the subject it was read for.
  const empty = (followed ?? [])
    .map((t) => String(t ?? '').trim())
    .filter((t) => t && !covered.has(t.toLowerCase()) && isResearchableSubject(t, followed))
    .slice(0, MAX_EMPTY_SUBJECTS)
  for (const subject of empty) {
    const s = subjectOf(subject)
    out.push({
      goal: 'knowledge',
      query: `introduction to ${s}`,
      subject: s,
      why: `You follow ${subject} but the library holds no document filed under it — there is nothing here to answer a question about it.`,
    })
  }

  const thin = coverage.find((c) => c.documents <= THIN_COVERAGE)
  if (thin) {
    const s = subjectOf(thin.subject)
    const n = `${thin.documents} document${thin.documents === 1 ? '' : 's'}`
    out.push(
      {
        goal: 'knowledge',
        query: `${s} explained in depth`,
        subject: s,
        why: `${thin.subject} has ${n} behind it — too thin to answer a real question from.`,
      },
      {
        goal: 'knowledge',
        query: `${s} common mistakes`,
        subject: s,
        why: `${thin.subject} has ${n} behind it, and none of them describe what goes wrong.`,
      },
    )
  }

  // Staleness is judged among subjects with enough material to have a spine.
  // A one-document subject is thin first; calling it stale as well would file
  // the same gap twice.
  const stale = coverage
    .filter((c) => c.documents > THIN_COVERAGE && c.ageDays >= STALE_DAYS)
    .sort((a, b) => b.ageDays - a.ageDays)[0]
  if (stale) {
    const age = Number.isFinite(stale.ageDays) ? `${stale.ageDays} days ago` : 'at an unknown date'
    const s = subjectOf(stale.subject)
    out.push({
      goal: 'knowledge',
      query: `what changed in ${s}`,
      subject: s,
      why: `Your newest document on ${stale.subject} was filed ${age}, across ${stale.documents} documents — the subject has moved and the library has not.`,
    })
  }

  return out
}

// ── Trading ──────────────────────────────────────────────────────────────────

/** Reads the scorecard for what is losing and what is nearly proven, and asks
 *  about those. Generic "day trading tips" would be worthless; a question
 *  about a specific measured hole is worth reading. */
export function tradingQueries(rows: ObservableScorecardRow[]): ResearchGoal[] {
  const cells = aggregateByStrategyRegime(rows ?? []).filter((r) => (r.sample_size ?? 0) >= MIN_SAMPLE)
  if (!cells.length) return []

  const out: ResearchGoal[] = []
  const byExpectancy = [...cells].sort((a, b) => Number(a.expectancy_r ?? 0) - Number(b.expectancy_r ?? 0))

  const worst = byExpectancy[0]
  if (worst && Number(worst.expectancy_r ?? 0) < 0) {
    const s = subjectOf(strategyPhrase(worst.strategy))
    const r = subjectOf(humanise(worst.regime).toLowerCase())
    const why = `${humanise(worst.strategy)} loses ${Math.abs(Number(worst.expectancy_r)).toFixed(2)}R per trade in ${humanise(worst.regime)} over ${worst.sample_size} trades — the worst cell on the scorecard.`
    out.push(
      { goal: 'trading', query: `${s} strategy rules`, subject: s, why },
      { goal: 'trading', query: `when ${s} setups fail`, subject: s, why },
      // The regime angle is asked without the strategy in it. Both together
      // made a query so specific that nothing on the web matched it.
      { goal: 'trading', query: `trading strategies for ${r} markets`, subject: r, why },
    )
  }

  // The cell with the most evidence behind it is the one nearest a real
  // promotion, so improving it is worth more than improving a thin one.
  const deepest = [...cells].sort((a, b) => (b.sample_size ?? 0) - (a.sample_size ?? 0))[0]
  if (deepest && deepest !== worst) {
    const s = subjectOf(strategyPhrase(deepest.strategy))
    const why = `${humanise(deepest.strategy)} has the deepest record (${deepest.sample_size} trades) so it is closest to clearing the ladder.`
    out.push(
      { goal: 'trading', query: `${s} entry and exit`, subject: s, why },
      { goal: 'trading', query: `${s} win rate`, subject: s, why },
    )
  }

  // Drawdown is the hard ceiling: peak drawdown only ratchets up, so a cell
  // past the limit can never qualify however its expectancy recovers.
  const bleeding = cells.find((c) => Number(c.max_dd_r ?? 0) > 5)
  if (bleeding) {
    const why = `${humanise(bleeding.strategy)} × ${humanise(bleeding.regime)} has drawn down ${Number(bleeding.max_dd_r).toFixed(1)}R against a ceiling of 5R, so it cannot be promoted as it stands.`
    out.push(
      { goal: 'trading', query: 'how to reduce drawdown in day trading', subject: 'drawdown', why },
      { goal: 'trading', query: 'position sizing rules to limit drawdown', subject: 'position sizing', why },
    )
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

/** Query and the subject an article must be about, per pillar. The subject is
 *  short on purpose: a page genuinely about moats says "moat", it does not say
 *  "building a durable moat for a small AI software product". */
const PILLAR_QUERY: Record<string, { query: string; subject: string }> = {
  Feasibility:       { query: 'shipping software as a solo founder', subject: 'solo founder' },
  Defensibility:     { query: 'how software startups build a moat', subject: 'moat' },
  Viability:         { query: 'SaaS pricing and unit economics', subject: 'pricing' },
  Desirability:      { query: 'validating demand before building a product', subject: 'customer validation' },
  Responsibility:    { query: 'responsible AI product design and compliance', subject: 'compliance' },
  WillingnessToPay:  { query: 'how to price software for business customers', subject: 'pricing' },
  ProblemSeverity:   { query: 'finding expensive business problems worth solving', subject: 'customer problems' },
  CompetitivePressure: { query: 'competing against incumbents as a small vendor', subject: 'competition' },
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
    const mapped = PILLAR_QUERY[p.name]
    const subject = subjectOf(mapped?.subject ?? splitPillarName(p.name))
    out.push({
      goal: 'ventures',
      query: mapped?.query ?? `${subject} in software startups`,
      subject,
      why: `${p.name} averages ${p.average}/10 across your scored ideas and has never beaten ${p.best} — it is a main reason none reach 85.`,
    })
  }

  // The best idea so far is the one worth closing the gap on, so look for what
  // already exists in its space rather than reading in the abstract.
  const best = [...(items ?? [])]
    .filter((i) => typeof i.compositeScore === 'number')
    .sort((a, b) => (b.compositeScore ?? 0) - (a.compositeScore ?? 0))[0]
  if (best?.title) {
    // An idea title is a sentence, and a sentence is not a subject: the live
    // plan searched "existing products and market size for Reinsurance
    // Solution" and matched nothing.
    const subject = subjectOf(best.title)
    const why = `"${best.title}" is your highest scoring idea at ${best.compositeScore}/100 — ${85 - (best.compositeScore ?? 0)} points short of the bar.`
    out.push(
      { goal: 'ventures', query: `${subject} market size`, subject, why },
      { goal: 'ventures', query: `${subject} competitors`, subject, why },
    )
  }

  return out
}

// ── Opportunity ──────────────────────────────────────────────────────────────

/** Routes to income. Anchored to the user's own subjects where possible —
 *  generic "how to make money online" returns spam, and a route in territory
 *  they already know is one they could actually start from. */
export function opportunityQueries(topics: string[]): ResearchGoal[] {
  const why = 'Neither money goal is being met yet, so FlowAgent is looking for routes that have worked for others recently.'
  const out: ResearchGoal[] = [
    { goal: 'opportunity', query: 'bootstrapped software business revenue', subject: 'bootstrapped', why },
    { goal: 'opportunity', query: 'indie hacker revenue breakdown', subject: 'revenue', why },
    { goal: 'opportunity', query: 'productised service business model', subject: 'productised service', why },
  ]

  const domain = (topics ?? []).map((t) => String(t ?? '').trim()).filter(Boolean)[0]
  if (domain) {
    const s = subjectOf(domain.toLowerCase())
    out.push({
      goal: 'opportunity',
      query: `making money with ${s}`,
      subject: s,
      why: `${domain} is a subject you already follow, so a route to income there is one you could start from.`,
    })
  }
  return out
}

// ── Plan ─────────────────────────────────────────────────────────────────────

export interface PlanInputs {
  scorecard: ObservableScorecardRow[]
  ventureItems: ObservableVentureItem[]
  documents: ObservableLibraryDoc[]
  topics: string[]
  now?: Date
}

/**
 * The run's reading list, interleaved so one goal cannot crowd out the others
 * when a run is capped part-way through — a cap that matters, because a run
 * searches four queries out of a plan that is now considerably longer than
 * four. The interleave is what keeps all four goals progressing rather than
 * spending every run on whichever produced the most angles.
 */
export function buildResearchPlan(inputs: PlanInputs): ResearchGoal[] {
  const buckets = [
    knowledgeQueries(inputs.documents, inputs.topics, inputs.now),
    tradingQueries(inputs.scorecard),
    ventureQueries(inputs.ventureItems),
    opportunityQueries(inputs.topics),
  ]
  const plan: ResearchGoal[] = []
  const seen = new Set<string>()
  for (let i = 0; i < Math.max(...buckets.map((b) => b.length), 0); i++) {
    for (const b of buckets) {
      const g = b[i]
      // Two gaps can land on the same question — a thin subject that is also
      // the user's first followed topic, say. Searching it twice in one run
      // would spend two of the four slots on one query.
      if (g && !seen.has(g.query)) { seen.add(g.query); plan.push(g) }
    }
  }
  return plan
}
