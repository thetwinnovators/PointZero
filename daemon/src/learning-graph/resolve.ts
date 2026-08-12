// daemon/src/learning-graph/resolve.ts
//
// Identity and strength — the two places a learning graph quietly goes wrong.
//
// Identity: without resolution, "Flow Trade", "FlowTrade" and "Flow Agent
// trading module" become three nodes, the evidence for one thing is split
// three ways, and nothing ever looks well-supported. Strength: without a
// weighted model, an edge either never moves or jumps to certainty the second
// time anything is mentioned.

import { GRAPH_TUNING, NON_DECAYING_ORIGINS, NON_DECAYING_TYPES, type GraphNode } from './types.js'

const STOP = new Set(['the','a','an','of','and','for','to','in','on','with','by','flow','agent','flowagent','module','app'])

export const normaliseLabel = (s: string) =>
  String(s ?? '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()

/**
 * Light stemmer. Without it "trade" and "trading" are different words, so
 * "Flow Trade" and "Flow Agent trading module" never resolve to one another —
 * which is precisely the duplicate the spec asks us to avoid.
 */
export function stem(word: string): string {
  let w = word
  for (const suffix of ['ing', 'ed', 'es', 's']) {
    if (w.length - suffix.length >= 3 && w.endsWith(suffix)) { w = w.slice(0, -suffix.length); break }
  }
  // Collapse the silent trailing "e" so trade/trad and source/sourc agree.
  if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1)
  return w
}

/** Key used for exact-ish matching: normalised, stop-words dropped, stemmed,
 *  sorted. "Flow Trade", "FlowTrade" and "Flow Agent trading module" all
 *  reduce to the same key. */
export function labelKey(label: string): string {
  const words = normaliseLabel(label).split(' ').filter((w) => w && !STOP.has(w))
  // Split concatenations like "flowtrade" -> "flow trade" first.
  const expanded = words.flatMap((w) => splitConcat(w))
  const stemmed = expanded.filter((w) => !STOP.has(w)).map(stem).filter(Boolean)
  return [...new Set(stemmed)].sort().join(' ') || normaliseLabel(label)
}

const KNOWN_PARTS = ['flow', 'trade', 'agent', 'money', 'globe', 'graph', 'venture', 'memory', 'code', 'create']
function splitConcat(word: string): string[] {
  for (const p of KNOWN_PARTS) {
    if (word.length > p.length && word.startsWith(p)) {
      const rest = word.slice(p.length)
      if (rest.length >= 3) return [p, ...splitConcat(rest)]
    }
  }
  return [word]
}

export function labelSimilarity(a: string, b: string): number {
  const A = new Set(labelKey(a).split(' ').filter(Boolean))
  const B = new Set(labelKey(b).split(' ').filter(Boolean))
  if (!A.size || !B.size) return 0
  let shared = 0
  for (const w of A) if (B.has(w)) shared++
  return shared / Math.min(A.size, B.size)
}

/**
 * Find the node an incoming label refers to. Exact key match wins, then alias
 * match, then similarity within the same type — a topic never silently merges
 * into a company because their words overlap.
 */
export function resolveNode(
  label: string,
  type: string,
  candidates: readonly GraphNode[],
): { node: GraphNode; how: 'label_key' | 'alias' | 'similarity'; score: number } | null {
  const key = labelKey(label)
  const norm = normaliseLabel(label)

  for (const n of candidates) {
    if (n.type === type && labelKey(n.label) === key) return { node: n, how: 'label_key', score: 1 }
  }
  for (const n of candidates) {
    if (n.aliases.some((a) => normaliseLabel(a) === norm || labelKey(a) === key)) {
      return { node: n, how: 'alias', score: 1 }
    }
  }
  let best: { node: GraphNode; score: number } | null = null
  for (const n of candidates) {
    if (n.type !== type) continue
    const s = labelSimilarity(label, n.label)
    if (s >= GRAPH_TUNING.duplicateThreshold && (!best || s > best.score)) best = { node: n, score: s }
  }
  return best ? { node: best.node, how: 'similarity', score: best.score } : null
}

/**
 * Weighted evidence update, per the spec's model. Independent, reliable and
 * recent evidence moves an edge more; contradictions subtract. Clamped to
 * [0,1] so no amount of repetition manufactures certainty beyond the ceiling.
 */
export function calculateRelationshipStrength(
  previousStrength: number,
  supportingEvidenceWeight: number,
  sourceReliability: number,
  recencyWeight: number,
  contradictionPenalty: number,
): number {
  const updated = previousStrength
    + supportingEvidenceWeight * sourceReliability * recencyWeight
    - contradictionPenalty
  return Math.max(0, Math.min(1, Number(updated.toFixed(4))))
}

/** Newer evidence counts for more, but old evidence never counts for nothing. */
export function recencyWeight(observedAt: string, now = Date.now()): number {
  const days = Math.max(0, (now - Date.parse(observedAt)) / 86_400_000)
  return Math.max(0.35, Math.exp(-days / 90))
}

/**
 * Diminishing returns on repeat evidence from the SAME family. The fifth error
 * report from telemetry is not five times the evidence of the first — treating
 * it that way is how one noisy subsystem becomes a confident fact.
 */
export function evidenceWeight(existingFromSameFamily: number, distinctFamilies: number): number {
  const repeat = 1 / (1 + existingFromSameFamily)
  const breadth = Math.min(1.5, 0.7 + 0.25 * distinctFamilies)
  return 0.18 * repeat * breadth
}

export function calculateDecay(currentStrength: number, daysSinceLastEvidence: number, decayRate: number): number {
  return Number((currentStrength * Math.exp(-decayRate * daysSinceLastEvidence)).toFixed(4))
}

/** Whether an edge or node is protected from automatic weakening. */
export function isProtected(node: Pick<GraphNode, 'type' | 'provenance' | 'status'>): boolean {
  if (NON_DECAYING_TYPES.includes(node.type as any)) return true
  if (NON_DECAYING_ORIGINS.includes(node.provenance.origin)) return true
  if (node.provenance.createdBy === 'user') return true
  return false
}

export function confidenceLevelOf(score: number): GraphNode['confidence']['level'] {
  if (score >= 0.9) return 'confirmed'
  if (score >= 0.75) return 'high'
  if (score >= 0.55) return 'moderate'
  if (score >= 0.35) return 'emerging'
  return 'low'
}

export function decayFor(
  strength: number,
  lastObservedAt: string,
  opts: { protected: boolean; enabled: boolean },
  now = Date.now(),
): { strength: number; days: number; applied: boolean } {
  const days = Math.max(0, Math.floor((now - Date.parse(lastObservedAt)) / 86_400_000))
  if (!opts.enabled || opts.protected || days <= GRAPH_TUNING.graceDays) {
    return { strength, days, applied: false }
  }
  const over = days - GRAPH_TUNING.graceDays
  return { strength: calculateDecay(strength, over, GRAPH_TUNING.decayRate), days, applied: true }
}
