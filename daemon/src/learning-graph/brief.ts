// daemon/src/learning-graph/brief.ts
//
// "What FlowAI Learned" — the answer to a question the graph alone cannot
// answer: what changed, and does any of it need me?
//
// Built from the event log rather than from current node state, because the
// interesting thing is the delta, and a node row only ever holds its latest
// value.

import type { LearningGraphService } from './graphService.js'
import type { GraphEvent, GraphEventType } from './types.js'
import { isHeldBelowBar } from './types.js'

export interface LearningBrief {
  since: string
  windowLabel: string
  counts: {
    newNodes: number
    newRelationships: number
    strengthened: number
    weakened: number
    contradicted: number
    evidenceAdded: number
    needsReview: number
  }
  /** The handful worth reading, most consequential first. */
  highlights: GraphEvent[]
  needsReview: GraphEvent[]
  /** One sentence naming the most consequential thing, or saying plainly that
   *  nothing important happened — a brief that manufactures significance on a
   *  quiet day teaches the user to ignore it. */
  headline: string
  groups: Array<{ label: string; events: GraphEvent[] }>
}

const IMPORTANCE_RANK = { critical: 3, high: 2, medium: 1, low: 0 } as const

const NEW_NODE: GraphEventType[] = ['node_created', 'topic_detected', 'problem_detected', 'insight_generated']
const NEW_EDGE: GraphEventType[] = ['relationship_discovered', 'edge_created', 'solution_matched']
const REVIEW: GraphEventType[] = ['revalidation_required']

function startOf(days: number): string {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - days)
  return d.toISOString()
}

export function buildBrief(
  svc: LearningGraphService,
  opts: { since?: string; windowDays?: number } = {},
): LearningBrief {
  const windowDays = opts.windowDays ?? 1
  const since = opts.since ?? startOf(windowDays - 1)
  const events = svc.listEvents({ since, limit: 1000 })

  const count = (types: GraphEventType[]) => events.filter((e) => types.includes(e.type)).length
  // Held-below-the-bar items are NOT waiting on the user — FlowAgent has
  // already decided not to ask about them. Counting them produced "12 items
  // waiting for your decision" above a queue showing zero, which is the same
  // dead-end the review queue was built to remove, one layer up.
  const pendingNodes = svc.listNodes({ status: ['pending_review', 'needs_revalidation'] })
    .filter((n) => !isHeldBelowBar(n))

  const counts = {
    newNodes: count(NEW_NODE),
    newRelationships: count(NEW_EDGE),
    strengthened: count(['edge_strengthened']),
    weakened: count(['edge_weakened']),
    contradicted: count(['edge_contradicted']),
    evidenceAdded: count(['evidence_added']),
    needsReview: pendingNodes.length + count(REVIEW),
  }

  const highlights = [...events]
    .sort((a, b) =>
      (IMPORTANCE_RANK[b.importance] - IMPORTANCE_RANK[a.importance])
      || (b.confidence - a.confidence)
      || (b.createdAt < a.createdAt ? -1 : 1))
    .slice(0, 8)

  const needsReview = events.filter((e) => REVIEW.includes(e.type) || e.type === 'edge_contradicted')

  const groups = [
    { label: 'New knowledge', events: events.filter((e) => NEW_NODE.includes(e.type)) },
    { label: 'New connections', events: events.filter((e) => NEW_EDGE.includes(e.type)) },
    { label: 'Strengthened', events: events.filter((e) => e.type === 'edge_strengthened') },
    { label: 'Weakened or contradicted', events: events.filter((e) => e.type === 'edge_weakened' || e.type === 'edge_contradicted') },
    { label: 'Needs your review', events: needsReview },
  ].filter((g) => g.events.length > 0)

  return {
    since,
    windowLabel: windowDays <= 1 ? 'today' : `the last ${windowDays} days`,
    counts,
    highlights,
    needsReview,
    headline: headlineFor(counts, highlights, windowDays),
    groups,
  }
}

function headlineFor(
  counts: LearningBrief['counts'],
  highlights: GraphEvent[],
  windowDays: number,
): string {
  const total = counts.newNodes + counts.newRelationships + counts.strengthened
    + counts.weakened + counts.contradicted + counts.evidenceAdded
  if (total === 0) {
    return windowDays <= 1
      ? 'Nothing new today. The graph is unchanged.'
      : `Nothing new in the last ${windowDays} days. The graph is unchanged.`
  }
  if (counts.contradicted > 0) {
    const c = highlights.find((h) => h.type === 'edge_contradicted')
    return c
      ? `Something FlowAI believed was contradicted: ${c.title}`
      : `${counts.contradicted} connection(s) were contradicted by newer evidence.`
  }
  const top = highlights[0]
  if (top && IMPORTANCE_RANK[top.importance] >= 1) return top.title
  return `${counts.newNodes} new node(s) and ${counts.newRelationships} new connection(s).`
}

/**
 * The weekly view adds what a day cannot show: which subjects are gathering
 * evidence, what crosses module boundaries, and what has gone quiet.
 */
export function buildWeeklyBrief(svc: LearningGraphService): LearningBrief & {
  risingTopics: Array<{ label: string; evidenceCount: number; nodeId: string }>
  crossModuleConnections: Array<{ edgeId: string; summary: string }>
  goingStale: Array<{ label: string; nodeId: string; daysQuiet: number }>
  duplicatesToReview: number
  growth: { nodes: number; edges: number }
} {
  const base = buildBrief(svc, { windowDays: 7 })
  const events = svc.listEvents({ since: base.since, limit: 2000 })

  const evidenceByNode = new Map<string, number>()
  for (const e of events.filter((x) => x.type === 'evidence_added')) {
    for (const id of e.nodeIds) evidenceByNode.set(id, (evidenceByNode.get(id) ?? 0) + 1)
  }
  const risingTopics = [...evidenceByNode.entries()]
    .map(([nodeId, evidenceCount]) => ({ nodeId, evidenceCount, label: svc.getNode(nodeId)?.label ?? 'unknown' }))
    .sort((a, b) => b.evidenceCount - a.evidenceCount)
    .slice(0, 5)

  // A connection between two different node types is where a cross-module
  // insight actually shows up — those are the ones worth naming.
  const crossModuleConnections = events
    .filter((e) => e.type === 'relationship_discovered' && e.nodeIds.length === 2)
    .filter((e) => {
      const a = svc.getNode(e.nodeIds[0]!), b = svc.getNode(e.nodeIds[1]!)
      return a && b && a.type !== b.type
    })
    .slice(0, 5)
    .map((e) => ({ edgeId: e.edgeIds[0] ?? e.id, summary: e.title }))

  const goingStale = svc.listNodes({ status: ['stale', 'needs_revalidation'] })
    .map((n) => ({
      nodeId: n.id, label: n.label,
      daysQuiet: Math.round((Date.now() - Date.parse(n.lastSeenAt)) / 86_400_000),
    }))
    .sort((a, b) => b.daysQuiet - a.daysQuiet)
    .slice(0, 5)

  const stats = svc.stats()
  return {
    ...base,
    windowLabel: 'the last 7 days',
    risingTopics,
    crossModuleConnections,
    goingStale,
    duplicatesToReview: svc.duplicateCandidates().length,
    growth: { nodes: stats.nodes ?? 0, edges: stats.edges ?? 0 },
  }
}
