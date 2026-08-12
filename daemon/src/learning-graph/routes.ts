// daemon/src/learning-graph/routes.ts
import type { FastifyInstance } from 'fastify'
import type { LearningGraphService } from './graphService.js'
import { buildBrief, buildWeeklyBrief } from './brief.js'
import { GRAPH_AUTOSAVE_CATEGORIES, MIN_VENTURE_SCORE, bandOf, type GraphAutosaveCategory } from './types.js'

export function registerLearningGraphRoutes(
  app: FastifyInstance,
  svc: LearningGraphService,
  requireAuth: (req: any, reply: any) => boolean,
): void {
  const bad = (reply: any, msg: string, code = 400) => reply.code(code).send({ error: msg })

  app.get('/learning-graph/stats', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return svc.stats()
  })

  // The whole graph, ready to render. Edges carry their confidence band so the
  // client can draw an inference differently from a confirmed fact without
  // having to re-derive the thresholds.
  app.get('/learning-graph/graph', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    const showInferred = q.showInferred === 'true' ? true : q.showInferred === 'false' ? false : undefined
    const edges = svc.listEdges({ showInferred })
    // "edges: 0" has two very different meanings: nothing has been related
    // yet, or everything related is still below the confidence needed to draw
    // it. A first observation scores in the candidate band by design, so a
    // freshly-populated graph looks empty unless the caller is told what is
    // being withheld and why.
    const all = svc.listEdges({ includeHidden: true })
    const shown = new Set(edges.map((e) => e.id))
    const withheld = all.filter((e) => !shown.has(e.id))
    return {
      nodes: svc.listNodes({ limit: q.limit ? Number(q.limit) : undefined }),
      edges: edges.map((e) => ({ ...e, band: bandOf(e.confidence) })),
      withheldEdges: {
        total: withheld.length,
        candidate: withheld.filter((e) => bandOf(e.confidence) === 'candidate').length,
        inferred: withheld.filter((e) => bandOf(e.confidence) === 'inferred').length,
        reason: 'Below the confidence needed to draw. Inferred links appear when "show inferred" is on; candidates need more evidence.',
      },
      settings: svc.getSettings(),
    }
  })

  app.post('/learning-graph/learn', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    if (!b.node?.label?.trim() || !b.node?.type) return bad(reply, 'node.label and node.type are required')
    if (!b.evidence?.detail?.trim()) return bad(reply, 'evidence.detail is required — a change with no justification is not knowledge')
    try { return svc.learn(b) }
    catch (e: any) { return bad(reply, String(e?.message ?? e)) }
  })

  // ── nodes ────────────────────────────────────────────────────────────────

  app.get('/learning-graph/nodes/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const id = (req.params as any).id
    const node = svc.getNode(id)
    if (!node) return bad(reply, 'node not found', 404)
    svc.touchViewed(id)
    const edges = svc.edgesOf(id)
    return {
      node,
      evidence: svc.evidenceFor(id),
      relationships: edges.map((e) => ({
        ...e,
        band: bandOf(e.confidence),
        otherNode: svc.getNode(e.sourceNodeId === id ? e.targetNodeId : e.sourceNodeId),
        direction: e.sourceNodeId === id ? 'out' : 'in',
      })),
      history: svc.listEvents({ limit: 50 }).filter((ev) => ev.nodeIds.includes(id)),
    }
  })

  /** Everything the graph is holding for a decision, with the evidence that
   *  put it there. Deliberately NOT part of the daily brief: the brief is
   *  scoped to a window, but something learned three days ago is still waiting
   *  today. Counting these in the brief while listing them nowhere is what
   *  made "35 items waiting for your decision" lead to an empty page. */
  app.get('/learning-graph/pending', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const all = svc.listNodes({ status: ['pending_review'] })

    // A scored idea below the bar has already been rejected by its own
    // evaluation. Asking again is asking twice. Held, not deleted — and
    // counted, because a queue that silently shrinks is untrustworthy.
    const belowBar = all.filter((n) =>
      n.type === 'venture_opportunity'
      && typeof (n.metadata as any)?.score === 'number'
      && (n.metadata as any).score < MIN_VENTURE_SCORE)
    const held = new Set(belowBar.map((n) => n.id))
    const nodes = all.filter((n) => !held.has(n.id))

    return {
      nodes: nodes.map((n) => ({
        ...n,
        // The card cannot ask for a decision without showing the basis for it.
        evidence: svc.evidenceFor(n.id).slice(0, 3),
      })),
      total: nodes.length,
      heldBelowBar: {
        count: belowBar.length,
        bar: MIN_VENTURE_SCORE,
        bestScore: belowBar.reduce((m, n) => Math.max(m, Number((n.metadata as any)?.score ?? 0)), 0),
        reason: `Venture ideas scoring under ${MIN_VENTURE_SCORE} are not put up for approval. They remain in Venture Flow.`,
      },
    }
  })

  app.post('/learning-graph/nodes/:id/confirm', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    try { return { node: svc.confirmNode((req.params as any).id) } }
    catch (e: any) { return bad(reply, String(e?.message ?? e), 404) }
  })

  app.post('/learning-graph/nodes/:id/status', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    try { return { node: svc.setNodeStatus((req.params as any).id, b.status, b.reason) } }
    catch (e: any) { return bad(reply, String(e?.message ?? e), 404) }
  })

  // ── edges ────────────────────────────────────────────────────────────────

  app.get('/learning-graph/edges/:id/evidence', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { evidence: svc.evidenceFor((req.params as any).id) }
  })

  app.post('/learning-graph/edges/:id/confirm', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    try { return { edge: svc.confirmEdge((req.params as any).id) } }
    catch (e: any) { return bad(reply, String(e?.message ?? e), 404) }
  })

  app.post('/learning-graph/edges/:id/reject', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    try { svc.rejectEdge((req.params as any).id, (req.body as any)?.reason); return { ok: true } }
    catch (e: any) { return bad(reply, String(e?.message ?? e), 404) }
  })

  // ── events, briefs, timeline ─────────────────────────────────────────────

  app.get('/learning-graph/events', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    return {
      events: svc.listEvents({
        since: q.since,
        limit: q.limit ? Number(q.limit) : 200,
        types: q.types ? String(q.types).split(',') as any : undefined,
        unreadOnly: q.unreadOnly === 'true',
      }),
    }
  })

  app.post('/learning-graph/events/read', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const ids = (req.body as any)?.ids
    return { marked: svc.markEventsRead(Array.isArray(ids) ? ids : []) }
  })

  app.post('/learning-graph/events/:id/acknowledge', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    svc.acknowledgeEvent((req.params as any).id)
    return { ok: true }
  })

  app.get('/learning-graph/brief', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    if (q.window === 'week') return buildWeeklyBrief(svc)
    return buildBrief(svc, {
      windowDays: q.days ? Number(q.days) : 1,
      since: q.sinceLastVisit === 'true' ? svc.getSettings().lastVisitedAt : undefined,
    })
  })

  app.post('/learning-graph/visited', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { lastVisitedAt: svc.markVisited() }
  })

  // ── maintenance ──────────────────────────────────────────────────────────

  app.get('/learning-graph/duplicates', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { duplicates: svc.duplicateCandidates() }
  })

  app.post('/learning-graph/merge', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    if (!b.keepId || !b.mergeId) return bad(reply, 'keepId and mergeId are required')
    try { return { node: svc.mergeNodes(b.keepId, b.mergeId) } }
    catch (e: any) { return bad(reply, String(e?.message ?? e), 404) }
  })

  app.post('/learning-graph/keep-separate', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    svc.keepSeparate(b.aId, b.bId)
    return { ok: true }
  })

  app.post('/learning-graph/maintenance', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return svc.runMaintenance()
  })

  // ── settings ─────────────────────────────────────────────────────────────

  app.get('/learning-graph/settings', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { settings: svc.getSettings(), autosaveCategories: GRAPH_AUTOSAVE_CATEGORIES }
  })

  app.patch('/learning-graph/settings', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { settings: svc.updateSettings((req.body ?? {}) as any) }
  })

  app.post('/learning-graph/settings/autosave', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    if (!GRAPH_AUTOSAVE_CATEGORIES.includes(b.category)) return bad(reply, `unknown category: ${b.category}`)
    return { settings: svc.setAutosave(b.category as GraphAutosaveCategory, !!b.enabled) }
  })
}
