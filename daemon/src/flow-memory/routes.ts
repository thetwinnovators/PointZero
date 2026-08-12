// daemon/src/flow-memory/routes.ts
import type { FastifyInstance } from 'fastify'
import type { MemoryService } from './memoryService.js'
import { ALL_CATEGORIES, AUTOSAVABLE_CATEGORIES, CATEGORY_DOMAIN, type MemoryCategory } from './types.js'

export function registerFlowMemoryRoutes(
  app: FastifyInstance,
  svc: MemoryService,
  requireAuth: (req: any, reply: any) => boolean,
): void {
  const bad = (reply: any, msg: string, code = 400) => reply.code(code).send({ error: msg })

  // ── catalogue ────────────────────────────────────────────────────────────

  app.get('/flow-memory/categories', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return {
      categories: ALL_CATEGORIES.map((c) => ({
        category: c,
        domain: CATEGORY_DOMAIN[c],
        autosavable: AUTOSAVABLE_CATEGORIES.includes(c),
      })),
    }
  })

  app.get('/flow-memory/stats', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return svc.stats()
  })

  // ── the permission gate ──────────────────────────────────────────────────

  // FlowAI calls this when it believes something is worth remembering. It
  // never writes directly — the outcome tells the caller which UI to show.
  app.post('/flow-memory/suggest', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    try {
      return svc.suggest({
        title: String(b.title ?? ''),
        content: String(b.content ?? ''),
        category: b.category as MemoryCategory,
        rationale: b.rationale,
        evidenceSummary: b.evidenceSummary,
        validation: b.validation,
        source: b.source,
        tags: Array.isArray(b.tags) ? b.tags : [],
      })
    } catch (e: any) { return bad(reply, String(e?.message ?? e)) }
  })

  // Dry run: what WOULD happen, without recording anything. Lets a caller
  // preview the permission decision before committing to the interaction.
  app.post('/flow-memory/preview', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    const category = b.category as MemoryCategory
    if (!ALL_CATEGORIES.includes(category)) return bad(reply, `unknown category: ${category}`)
    const blocked = svc.rejectionReason({ title: b.title, content: b.content, category, validation: b.validation })
    const settings = svc.getSettings()
    return {
      blocked,
      wouldAutosave: settings.autosave[category] === true && settings.mode === 'autosave_approved',
      muted: settings.mutedCategories.includes(category),
      confidence: svc.gradeConfidence(category, b.validation),
      conflicts: svc.findConflicts(category, String(b.content ?? '')),
    }
  })

  // ── pending review queue ─────────────────────────────────────────────────

  app.get('/flow-memory/suggestions', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const all = (req.query as any)?.all === 'true'
    return { suggestions: svc.listSuggestions(all) }
  })

  app.post('/flow-memory/suggestions/:id/approve', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    try { return { memory: svc.approveSuggestion((req.params as any).id, b.edits ?? b) } }
    catch (e: any) { return bad(reply, String(e?.message ?? e), 404) }
  })

  app.post('/flow-memory/suggestions/:id/reject', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    try { svc.rejectSuggestion((req.params as any).id, (req.body as any)?.reason); return { ok: true } }
    catch (e: any) { return bad(reply, String(e?.message ?? e), 404) }
  })

  app.post('/flow-memory/suggestions/:id/defer', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    try { return { suggestion: svc.deferSuggestion((req.params as any).id, Number((req.body as any)?.hours ?? 24)) } }
    catch (e: any) { return bad(reply, String(e?.message ?? e), 404) }
  })

  app.post('/flow-memory/suggestions/clear', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { cleared: svc.clearSuggestions() }
  })

  // ── memories ─────────────────────────────────────────────────────────────

  app.get('/flow-memory/memories', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    return {
      memories: svc.list({
        domain: q.domain,
        category: q.category,
        statuses: q.status ? String(q.status).split(',') as any : undefined,
        limit: q.limit ? Number(q.limit) : undefined,
      }),
    }
  })

  // What FlowAI is allowed to reason with — deleted, archived, paused and
  // pending are absent by construction.
  app.get('/flow-memory/usable', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { memories: svc.getUsable((req.query as any)?.domain) }
  })

  app.get('/flow-memory/memories/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const m = svc.get((req.params as any).id)
    return m ? { memory: m } : bad(reply, 'memory not found', 404)
  })

  app.post('/flow-memory/memories', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    try { return { memory: svc.createManual({ ...b, category: b.category as MemoryCategory }) } }
    catch (e: any) { return bad(reply, String(e?.message ?? e)) }
  })

  app.patch('/flow-memory/memories/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    try { return { memory: svc.update((req.params as any).id, (req.body ?? {}) as any) } }
    catch (e: any) { return bad(reply, String(e?.message ?? e), 404) }
  })

  for (const [verb, fn] of [
    ['pause',   (id: string, r?: string) => svc.pause(id, r)],
    ['archive', (id: string) => svc.archive(id)],
    ['restore', (id: string) => svc.restore(id)],
    ['delete',  (id: string, r?: string) => svc.delete(id, r)],
  ] as const) {
    app.post(`/flow-memory/memories/:id/${verb}`, async (req, reply) => {
      if (!requireAuth(req, reply)) return
      try { return { memory: (fn as any)((req.params as any).id, (req.body as any)?.reason) } }
      catch (e: any) { return bad(reply, String(e?.message ?? e), 404) }
    })
  }

  app.post('/flow-memory/memories/:id/undo', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const res = svc.undo((req.params as any).id)
    return res.undone ? res : bad(reply, res.reason ?? 'cannot undo', 409)
  })

  app.post('/flow-memory/memories/:id/revalidate', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    try { return { memory: svc.revalidate((req.params as any).id, (req.body ?? {}) as any) } }
    catch (e: any) { return bad(reply, String(e?.message ?? e), 404) }
  })

  app.post('/flow-memory/used', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    svc.markUsed(Array.isArray(b.ids) ? b.ids : [], b.reason)
    return { ok: true }
  })

  app.post('/flow-memory/sweep-revalidation', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { flagged: svc.sweepRevalidation() }
  })

  // ── settings ─────────────────────────────────────────────────────────────

  app.get('/flow-memory/settings', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { settings: svc.getSettings() }
  })

  app.patch('/flow-memory/settings', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { settings: svc.updateSettings((req.body ?? {}) as any) }
  })

  // One category at a time — the isolation guarantee lives in the service.
  app.post('/flow-memory/settings/autosave', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    try { return { settings: svc.setAutosave(b.category as MemoryCategory, !!b.enabled) } }
    catch (e: any) { return bad(reply, String(e?.message ?? e)) }
  })

  app.post('/flow-memory/settings/autosave/disable-all', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { settings: svc.disableAllAutosave() }
  })

  app.post('/flow-memory/settings/mute', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    const cat = b.category as MemoryCategory
    if (!ALL_CATEGORIES.includes(cat)) return bad(reply, `unknown category: ${cat}`)
    return { settings: b.muted === false ? svc.unmuteCategory(cat) : svc.muteCategory(cat) }
  })

  // ── research topics ──────────────────────────────────────────────────────

  app.get('/flow-memory/topics', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { topics: svc.listTopics((req.query as any)?.status) }
  })

  app.post('/flow-memory/topics', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    if (!b.name?.trim()) return bad(reply, 'name is required')
    return {
      topic: svc.createTopic({
        name: String(b.name).trim(),
        description: b.description,
        category: b.category ?? 'market',
        source: b.source ?? 'user_created',
        status: b.status ?? 'active',
        monitoringEnabled: b.monitoringEnabled !== false,
        permissionStatus: b.permissionStatus ?? 'user_approved',
        confidenceScore: b.confidenceScore,
      }),
    }
  })

  app.patch('/flow-memory/topics/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    try { return { topic: svc.updateTopic((req.params as any).id, (req.body ?? {}) as any) } }
    catch (e: any) { return bad(reply, String(e?.message ?? e), 404) }
  })

  app.delete('/flow-memory/topics/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    svc.deleteTopic((req.params as any).id)
    return { ok: true }
  })

  // ── trend detection ──────────────────────────────────────────────────────

  app.post('/flow-memory/signals', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    if (!b.subject?.trim()) return bad(reply, 'subject is required')
    return {
      signal: svc.recordSignal({
        subject: String(b.subject),
        kind: b.kind ?? 'search',
        weight: Number(b.weight ?? 1),
        occurredAt: b.occurredAt ?? new Date().toISOString(),
        metadata: b.metadata,
      }),
    }
  })

  app.get('/flow-memory/trends', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    return {
      trends: svc.detectTrends({
        windowDays: q.windowDays ? Number(q.windowDays) : undefined,
        minOccurrences: q.minOccurrences ? Number(q.minOccurrences) : undefined,
      }),
    }
  })

  app.post('/flow-memory/trends/decline', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    if (!b.subject?.trim()) return bad(reply, 'subject is required')
    svc.declineSubject(String(b.subject))
    return { ok: true }
  })

  // ── audit + privacy ──────────────────────────────────────────────────────

  app.get('/flow-memory/audit', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    return { events: svc.listAudit(q.limit ? Number(q.limit) : 200, q.memoryId) }
  })

  app.get('/flow-memory/export', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    reply.header('Content-Disposition', 'attachment; filename="flowagent-memory-export.json"')
    return svc.exportAll()
  })

  app.post('/flow-memory/purge', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const domain = (req.body as any)?.domain
    if (domain !== 'flow_trade' && domain !== 'research') return bad(reply, 'domain must be flow_trade or research')
    return { purged: svc.purgeDomain(domain) }
  })
}
