// daemon/src/venture-intel/detect.ts
//
// Normalisation, classification, clustering and scoring — all deterministic.
//
// None of this asks a model anything. A 7B model asked "is this a real
// business problem?" will happily say yes, and its yes carries no evidence.
// Counting corroboration across independent sources does carry evidence, so
// the ladder is arithmetic and the model is only ever used later to phrase
// what the arithmetic already decided.

import {
  MATURITY_RULE, SOURCE_FAMILY, ALL_SIGNAL_TYPES,
  type ImpactLevel, type IntelConfidence, type Maturity, type SignalSource,
  type Urgency, type VentureSignal, type VentureSignalType,
} from './types.js'

const STOP = new Set([
  'the','and','for','with','that','this','from','have','has','are','was','were','been','during',
  'when','than','into','over','under','a','an','of','in','on','to','is','it','be','at','by','or',
  'as','but','not','can','cannot','will','would','should','could','they','their','them','our','we',
  'you','users','user','after','before','because','why','how','what','which','some','more','most',
])

export const normalise = (s: string) =>
  String(s ?? '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()

export const terms = (s: string) =>
  new Set(normalise(s).split(' ').filter((w) => w.length > 3 && !STOP.has(w)))

/** Jaccard-style overlap, 0–1, normalised by the smaller set so a short signal
 *  can still match a long one about the same thing. */
export function similarity(a: string, b: string): number {
  const A = terms(a), B = terms(b)
  if (!A.size || !B.size) return 0
  let shared = 0
  for (const w of A) if (B.has(w)) shared++
  return shared / Math.min(A.size, B.size)
}

/** A stable key for grouping: the salient terms, sorted. */
export function subjectKey(text: string): string {
  return [...terms(text)].sort().slice(0, 8).join(' ') || normalise(text).slice(0, 60)
}

// ── classification ─────────────────────────────────────────────────────────

/** Keyword evidence per signal type. Transparent on purpose: the user can be
 *  told exactly why a signal was classified the way it was. */
const TYPE_MARKERS: Record<VentureSignalType, RegExp[]> = {
  application_issue:           [/\b(error|crash|broken|bug|fails?|failed|exception|500|404)\b/i],
  technical_reliability_issue: [/\b(timeout|slow|latency|outage|degraded|retry|retries|unstable|flaky)\b/i],
  user_pain_point:             [/\b(confus\w+|frustrat\w+|hard to|difficult|unclear|can'?t find|struggl\w+)\b/i],
  workflow_friction:           [/\b(too many steps|manual|repetitive|tedious|workaround|re-?enter|copy.?paste)\b/i],
  business_problem:            [/\b(cost|revenue loss|churn|margin|budget|overrun|compliance)\b/i],
  operational_inefficiency:    [/\b(bottleneck|backlog|queue|duplicat\w+|handoff|delay|idle)\b/i],
  market_shift:                [/\b(market|demand|adoption|regulat\w+|shift|declin\w+|growth)\b/i],
  customer_need:               [/\b(wish|need|want|request\w*|would like|asking for|feature request)\b/i],
  competitive_gap:             [/\b(competitor|rival|alternative|switch\w*|vs\.?|compared to)\b/i],
  emerging_trend:              [/\b(trend|emerging|increasingly|rising|new wave|momentum)\b/i],
  innovation_opportunity:      [/\b(opportunit\w+|could enable|unlock|new capability|whitespace)\b/i],
  revenue_opportunity:         [/\b(upsell|monetis\w+|monetiz\w+|pricing|willing to pay|revenue)\b/i],
  risk_or_threat:              [/\b(risk|threat|vulnerab\w+|exposure|breach|penalty|liability)\b/i],
}

/** Sources that imply a type regardless of wording. */
const SOURCE_TYPE_HINT: Partial<Record<SignalSource, VentureSignalType>> = {
  app_error: 'application_issue',
  app_performance: 'technical_reliability_issue',
  workflow_run: 'workflow_friction',
  support_request: 'user_pain_point',
  feature_request: 'customer_need',
  competitor: 'competitive_gap',
  market_news: 'market_shift',
  industry_report: 'market_shift',
}

export function classify(raw: string, source: SignalSource): VentureSignalType[] {
  const found = ALL_SIGNAL_TYPES.filter((t) => TYPE_MARKERS[t].some((re) => re.test(raw)))
  const hint = SOURCE_TYPE_HINT[source]
  if (hint && !found.includes(hint)) found.unshift(hint)
  // Never return an empty classification — an unclassifiable signal is still a
  // signal, and burying it would hide evidence.
  return found.length ? found : ['user_pain_point']
}

/** Why it was classified that way, for the audit trail and the evidence panel. */
export function classificationReasons(raw: string, source: SignalSource): string[] {
  const out: string[] = []
  for (const t of ALL_SIGNAL_TYPES) {
    for (const re of TYPE_MARKERS[t]) {
      const m = raw.match(re)
      if (m) { out.push(`${t}: matched “${m[0]}”`); break }
    }
  }
  const hint = SOURCE_TYPE_HINT[source]
  if (hint) out.push(`${hint}: implied by source ${source}`)
  return out
}

// ── clustering ─────────────────────────────────────────────────────────────

export const CLUSTER_THRESHOLD = 0.45

/** Best existing cluster for a signal, or null to start a new one. */
export function bestCluster(
  signalSubject: string,
  clusters: Array<{ id: string; subjectKey: string; label: string }>,
): { id: string; score: number } | null {
  let best: { id: string; score: number } | null = null
  for (const c of clusters) {
    const score = Math.max(similarity(signalSubject, c.subjectKey), similarity(signalSubject, c.label))
    if (score >= CLUSTER_THRESHOLD && (!best || score > best.score)) best = { id: c.id, score }
  }
  return best
}

// ── maturity ───────────────────────────────────────────────────────────────

export interface ClusterStats {
  signalCount: number
  distinctDays: number
  sourceFamilies: string[]
  contradictionSearched: boolean
}

export function statsOf(signals: readonly VentureSignal[]): ClusterStats {
  const days = new Set(signals.map((s) => s.occurredAt.slice(0, 10)))
  const families = new Set(signals.map((s) => SOURCE_FAMILY[s.source] ?? 'other'))
  return {
    signalCount: signals.length,
    distinctDays: days.size,
    sourceFamilies: [...families],
    contradictionSearched: false,
  }
}

/**
 * Which rung the evidence supports. Every rung is a conjunction — volume alone
 * never promotes, because a hundred errors from one subsystem on one afternoon
 * is one event reported a hundred times, not a validated pain point.
 */
export function maturityOf(stats: ClusterStats): Maturity {
  const { signalCount: n, distinctDays: d, sourceFamilies: f, contradictionSearched: c } = stats
  const R = MATURITY_RULE
  if (n >= R.highConf.minSignals && d >= R.highConf.minDistinctDays
      && f.length >= R.highConf.minSourceFamilies && c) return 'high_confidence_problem'
  if (n >= R.validated.minSignals && d >= R.validated.minDistinctDays
      && f.length >= R.validated.minSourceFamilies) return 'validated_pain_point'
  if (n >= R.recurring.minSignals && d >= R.recurring.minDistinctDays) return 'recurring_signal'
  return 'single_observation'
}

/** What is still missing to reach the next rung — shown so the user can see
 *  the loop is progressing rather than stalled. */
export function gapToNext(stats: ClusterStats): { next: Maturity | null; missing: string[] } {
  const cur = maturityOf(stats)
  const R = MATURITY_RULE
  const need = (
    target: Maturity,
    rule: { minSignals: number; minDistinctDays: number; minSourceFamilies: number; contradictionSearched?: boolean },
  ) => {
    const missing: string[] = []
    if (stats.signalCount < rule.minSignals) missing.push(`${rule.minSignals - stats.signalCount} more signal(s)`)
    if (stats.distinctDays < rule.minDistinctDays) missing.push(`${rule.minDistinctDays - stats.distinctDays} more distinct day(s)`)
    if (stats.sourceFamilies.length < rule.minSourceFamilies) {
      missing.push(`corroboration from ${rule.minSourceFamilies - stats.sourceFamilies.length} more independent source type(s)`)
    }
    if (rule.contradictionSearched && !stats.contradictionSearched) missing.push('a search for contradictory evidence')
    return { next: target, missing }
  }
  if (cur === 'single_observation') return need('recurring_signal', { ...R.recurring })
  if (cur === 'recurring_signal') return need('validated_pain_point', { ...R.validated })
  if (cur === 'validated_pain_point') return need('high_confidence_problem', { ...R.highConf })
  return { next: null, missing: [] }
}

// ── scoring ────────────────────────────────────────────────────────────────

const SEVERITY_WEIGHT = { info: 0.2, low: 0.4, medium: 0.6, high: 0.85, critical: 1 } as const

export function impactOf(signals: readonly VentureSignal[]): { user: ImpactLevel; business: ImpactLevel } {
  if (!signals.length) return { user: 'low', business: 'low' }
  const avg = signals.reduce((s, x) => s + SEVERITY_WEIGHT[x.severity], 0) / signals.length
  const level = (v: number): ImpactLevel => (v >= 0.85 ? 'critical' : v >= 0.65 ? 'high' : v >= 0.4 ? 'medium' : 'low')
  const businessish = signals.filter((s) =>
    s.types.some((t) => ['business_problem', 'operational_inefficiency', 'revenue_opportunity', 'risk_or_threat'].includes(t)))
  const bizAvg = businessish.length
    ? businessish.reduce((s, x) => s + SEVERITY_WEIGHT[x.severity], 0) / businessish.length
    : avg * 0.7
  return { user: level(avg), business: level(bizAvg) }
}

export function urgencyOf(signals: readonly VentureSignal[], stats: ClusterStats): Urgency {
  if (!signals.length) return 'low'
  const last = signals.reduce((m, s) => (s.occurredAt > m ? s.occurredAt : m), signals[0]!.occurredAt)
  const daysSince = (Date.now() - Date.parse(last)) / 86_400_000
  const hasCritical = signals.some((s) => s.severity === 'critical')
  const marketTimed = signals.some((s) => s.types.includes('market_shift') || s.types.includes('competitive_gap'))
  if (hasCritical && daysSince < 3) return 'time_sensitive'
  if (marketTimed && stats.signalCount >= MATURITY_RULE.validated.minSignals && daysSince < 14) return 'time_sensitive'
  if (daysSince < 7 && stats.signalCount >= MATURITY_RULE.validated.minSignals) return 'high'
  if (daysSince < 21) return 'medium'
  return 'low'
}

/**
 * Confidence in the PROBLEM, not in the recommendation.
 *
 * Deliberately capped by maturity: no amount of volume or severity lets a
 * single observation read as validated. Contradictory evidence lowers it, and
 * never having looked for contradictions caps it below high confidence — an
 * unchallenged belief is not a confident one.
 */
export function confidenceOf(
  stats: ClusterStats,
  contradictions: readonly string[],
): IntelConfidence {
  const maturity = maturityOf(stats)
  const base: Record<Maturity, number> = {
    single_observation: 0.15,
    recurring_signal: 0.4,
    validated_pain_point: 0.65,
    high_confidence_problem: 0.85,
    confirmed_opportunity: 0.9,
  }
  let score = base[maturity]

  // Breadth of corroboration nudges within the band, never across it.
  score += Math.min(0.08, Math.max(0, stats.sourceFamilies.length - 2) * 0.04)

  // Contradictions cost real confidence — this is the point of looking.
  if (contradictions.length) score -= Math.min(0.3, 0.1 * contradictions.length)
  if (!stats.contradictionSearched) score = Math.min(score, 0.7)

  score = Math.max(0, Math.min(1, Number(score.toFixed(3))))
  const level: IntelConfidence['level'] =
    score >= 0.8 ? 'high_confidence' : score >= 0.6 ? 'validated' : score >= 0.35 ? 'emerging' : 'weak'

  const bits = [
    `${stats.signalCount} signal(s)`,
    `${stats.distinctDays} distinct day(s)`,
    `${stats.sourceFamilies.length} independent source type(s): ${stats.sourceFamilies.join(', ')}`,
    stats.contradictionSearched
      ? (contradictions.length ? `${contradictions.length} contradiction(s) found` : 'no contradictions found')
      : 'contradictions not yet searched',
  ]
  return { score, level, explanation: bits.join(' · ') }
}

/**
 * Opportunity score, 0–100. Impact and urgency matter, but confidence gates
 * the whole thing — a thrilling idea with no evidence must not outrank a
 * well-evidenced dull one, which is exactly how novelty-chasing starts.
 */
export function opportunityScore(args: {
  confidence: number
  user: ImpactLevel
  business: ImpactLevel
  urgency: Urgency
}): number {
  const impact = { low: 0.25, medium: 0.5, high: 0.8, critical: 1 } as const
  const urg = { low: 0.3, medium: 0.55, high: 0.8, time_sensitive: 1 } as const
  const raw = 0.45 * ((impact[args.user] + impact[args.business]) / 2) + 0.25 * urg[args.urgency] + 0.30 * args.confidence
  return Math.round(raw * args.confidence * 100)
}
