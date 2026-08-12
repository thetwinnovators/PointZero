// daemon/src/venture-intel/routes.ts
import type { FastifyInstance } from 'fastify'
import type { VentureIntelService } from './intelService.js'
import { INTEL_AUTOSAVE_CATEGORIES, type IntelAutosaveCategory } from './types.js'

export function registerVentureIntelRoutes(
  app: FastifyInstance,
  svc: VentureIntelService,
  requireAuth: (req: any, reply: any) => boolean,
): void {
  const bad = (reply: any, msg: string, code = 400) => reply.code(code).send({ error: msg })

  app.get('/venture-intel/stats', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return svc.stats()
  })

  // ── signals ──────────────────────────────────────────────────────────────

  app.post('/venture-intel/signals', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    if (Array.isArray(b.signals)) {
      const results = b.signals.map((s: any) => svc.ingest(s))
      return { ingested: results.filter((r: any) => r.signal).length, dropped: results.filter((r: any) => !r.signal).length }
    }
    const res = svc.ingest(b)
    return res.signal ? res : bad(reply, res.dropped ?? 'signal rejected')
  })

  // ── candidates ───────────────────────────────────────────────────────────

  // Everything the loop is tracking, including what is being held back and why.
  app.get('/venture-intel/candidates', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const all = svc.listCandidates()
    return {
      surfaceable: all.filter((c) => c.surfaceable),
      held: all.filter((c) => !c.surfaceable),
    }
  })

  app.get('/venture-intel/candidates/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const c = svc.candidate((req.params as any).id)
    return c ? { candidate: c } : bad(reply, 'cluster not found', 404)
  })

  app.post('/venture-intel/candidates/:id/contradictions', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    try {
      return { candidate: svc.recordContradictionSearch((req.params as any).id, Array.isArray(b.contradictions) ? b.contradictions : []) }
    } catch (e: any) { return bad(reply, String(e?.message ?? e), 404) }
  })

  app.post('/venture-intel/candidates/:id/dismiss', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    try { svc.dismissSubject((req.params as any).id, (req.body as any)?.reason); return { ok: true } }
    catch (e: any) { return bad(reply, String(e?.message ?? e), 404) }
  })

  // Draft is a preview: it writes nothing durable.
  app.post('/venture-intel/candidates/:id/draft', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    try { return svc.draft((req.params as any).id) }
    catch (e: any) { return bad(reply, String(e?.message ?? e)) }
  })

  // ── problems (the approval gate) ─────────────────────────────────────────

  app.get('/venture-intel/problems', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { problems: svc.listProblems((req.query as any)?.status) }
  })

  app.get('/venture-intel/problems/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const p = svc.getProblem((req.params as any).id)
    return p ? { problem: p } : bad(reply, 'problem not found', 404)
  })

  app.post('/venture-intel/problems/approve', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    if (!b.problem?.id) return bad(reply, 'problem payload is required')
    try { return { problem: svc.approveProblem(b.problem, b.card, b.edits) } }
    catch (e: any) { return bad(reply, String(e?.message ?? e)) }
  })

  app.post('/venture-intel/candidates/:id/reject', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    svc.rejectProblem((req.params as any).id, (req.body as any)?.reason)
    return { ok: true }
  })

  app.post('/venture-intel/problems/:id/start-sprint', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    try { return { problem: svc.startSprint((req.params as any).id) } }
    catch (e: any) { return bad(reply, String(e?.message ?? e)) }
  })

  app.get('/venture-intel/problems/:id/cross-check', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    try { return { crossCheck: svc.crossCheckProblem((req.params as any).id) } }
    catch (e: any) { return bad(reply, String(e?.message ?? e), 404) }
  })

  // ── historical solutions ─────────────────────────────────────────────────

  app.get('/venture-intel/solutions', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { solutions: svc.listSolutions() }
  })

  app.post('/venture-intel/solutions', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    if (!b.title?.trim()) return bad(reply, 'title is required')
    return {
      solution: svc.recordSolution({
        linkedProblemIds: b.linkedProblemIds ?? [],
        title: b.title,
        painPointSummary: b.painPointSummary ?? '',
        affectedAudience: b.affectedAudience ?? [],
        marketContext: b.marketContext,
        businessContext: b.businessContext,
        solutionApproach: b.solutionApproach ?? '',
        solutionPatterns: b.solutionPatterns ?? [],
        experimentType: b.experimentType,
        implementationNotes: b.implementationNotes,
        outcome: b.outcome ?? { status: 'ongoing', lessonsLearned: [] },
        reusableAssets: b.reusableAssets,
        confidence: b.confidence ?? 0.5,
        recordedAt: b.recordedAt ?? new Date().toISOString(),
        patternsApproved: b.patternsApproved,
      }),
    }
  })

  app.post('/venture-intel/solutions/:id/approve-patterns', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    try { return { solution: svc.approvePatterns((req.params as any).id, (req.body as any)?.approved !== false) } }
    catch (e: any) { return bad(reply, String(e?.message ?? e), 404) }
  })

  // ── outcomes and learning ────────────────────────────────────────────────

  app.post('/venture-intel/outcomes', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    if (!b.problemId) return bad(reply, 'problemId is required')
    return {
      outcome: svc.recordOutcome({
        problemId: b.problemId,
        recommendationId: b.recommendationId,
        problemWasReal: b.problemWasReal ?? null,
        audienceCorrect: b.audienceCorrect ?? null,
        impactEstimateAccurate: b.impactEstimateAccurate ?? null,
        recommendationUseful: b.recommendationUseful ?? null,
        predictiveEvidence: b.predictiveEvidence ?? [],
        misleadingEvidence: b.misleadingEvidence ?? [],
        patternsThatWorked: b.patternsThatWorked ?? [],
        patternsThatFailed: b.patternsThatFailed ?? [],
        notes: b.notes,
      }),
    }
  })

  app.get('/venture-intel/outcomes', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { outcomes: svc.listOutcomes((req.query as any)?.problemId) }
  })

  app.get('/venture-intel/learning', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return svc.learningReport()
  })

  // ── settings + audit ─────────────────────────────────────────────────────

  app.get('/venture-intel/settings', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { settings: svc.getSettings() }
  })

  app.patch('/venture-intel/settings', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { settings: svc.updateSettings((req.body ?? {}) as any) }
  })

  app.post('/venture-intel/settings/autosave', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    if (!INTEL_AUTOSAVE_CATEGORIES.includes(b.category)) return bad(reply, `unknown category: ${b.category}`)
    return { settings: svc.setAutosave(b.category as IntelAutosaveCategory, !!b.enabled) }
  })

  app.get('/venture-intel/audit', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    return { events: svc.listAudit(q.limit ? Number(q.limit) : 200, q.subjectId) }
  })
}
