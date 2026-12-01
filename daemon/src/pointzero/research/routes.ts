// daemon/src/pointzero/research/routes.ts — registered under /api.
//
//   GET  /research/settings                      SearXNG URL, freshness defaults, engines
//   PUT  /research/settings                      validate and save
//   GET  /research/health                        the last health report (null before the first check)
//   POST /research/test                          check now ("Test connection", RS-3)
//   POST /research/search                        one search, for competitive research: { query, timeRange?, categories? }
//   POST /sprints/:id/research/queries           proposed queries per pillar, to edit before a run: { pillars }
//   POST /sprints/:id/research                   start a run: { pillars, queries?, timeRange? } → 202 { runId }
//   GET  /sprints/:id/research/runs/:runId       the run record (progress, failures, warnings)
//   POST /sprints/:id/research/runs/:runId/cancel

import type { FastifyInstance } from 'fastify'
import type { ResearchService } from './service.js'
import { ResearchRunner, ResearchError } from './runner.js'
import { SearchError, type TimeRange } from './searxng.js'
import { PILLARS, sanitiseSnippet, type Pillar } from './grounding.js'
import { domainOf } from './text.js'
import type { SprintService } from '../sprints/service.js'

type Guard = (req: any, reply: any) => boolean
const TIME_RANGES = new Set(['day', 'month', 'year', 'any'])
const CATEGORIES = new Set(['general', 'news', 'science'])

export function registerResearchRoutes(
  app: FastifyInstance,
  d: { research: ResearchService; runner: ResearchRunner; sprints: SprintService },
  requireAuth: Guard,
): void {
  const fail = (reply: any, err: unknown) => {
    if (err instanceof ResearchError) return reply.code(err.status).send({ error: err.message })
    if (err instanceof SearchError) return reply.code(502).send({ error: err.message, kind: err.kind })
    return reply.code(400).send({ error: String((err as Error)?.message ?? err) })
  }

  app.get('/research/settings', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return d.research.getSettings()
  })

  app.put('/research/settings', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as Record<string, unknown>
    const patch: Record<string, unknown> = {}
    for (const k of ['searxngUrl', 'freshMonths', 'agingMonths', 'engines']) if (k in b) patch[k] = b[k]
    try { return d.research.updateSettings(patch) } catch (err) { return fail(reply, err) }
  })

  app.get('/research/health', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { health: d.research.getHealth() }
  })

  app.post('/research/test', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { health: await d.research.checkHealth() }
  })

  app.post('/research/search', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as Record<string, any>
    const query = String(b['query'] ?? '').trim().slice(0, 200)
    if (!query) return reply.code(400).send({ error: 'query required' })
    const timeRange = TIME_RANGES.has(b['timeRange']) ? b['timeRange'] as TimeRange : 'any'
    const categories = Array.isArray(b['categories']) ? b['categories'].filter((c: string) => CATEGORIES.has(c)) : undefined
    try {
      const r = await d.research.search({ query, timeRange, categories })
      return {
        // Snippets are stripped of HTML before they reach the browser (§4).
        results: r.results.slice(0, 15).map((x) => ({
          title: sanitiseSnippet(x.title, 140) || domainOf(x.url), url: x.url, domain: domainOf(x.url),
          snippet: sanitiseSnippet(x.content), publishedDate: x.publishedDate, engine: x.engine,
        })),
        failedEngines: r.unresponsive, timeRangeIgnored: r.timeRangeIgnored, cachedAt: r.cachedAt,
      }
    } catch (err) { return fail(reply, err) }
  })

  const pillarsOf = (v: unknown): Pillar[] => (Array.isArray(v) ? v : []).filter((p): p is Pillar => (PILLARS as readonly string[]).includes(p as string))

  app.post('/sprints/:id/research/queries', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const pillars = pillarsOf((req.body as any)?.pillars)
    try { return { queries: await d.runner.planQueries((req.params as any).id, pillars.length ? pillars : [...PILLARS]) } }
    catch (err) { return fail(reply, err) }
  })

  app.post('/sprints/:id/research', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as Record<string, any>
    const queries: Record<string, Array<{ query: string; category: 'general' | 'news' | 'science' }>> = {}
    if (b['queries'] && typeof b['queries'] === 'object') {
      for (const p of pillarsOf(Object.keys(b['queries']))) {
        queries[p] = (Array.isArray(b['queries'][p]) ? b['queries'][p] : [])
          .map((q: any) => ({ query: String(q?.query ?? '').trim().slice(0, 200), category: CATEGORIES.has(q?.category) ? q.category : 'general' }))
          .filter((q: { query: string }) => q.query)
          .slice(0, 4)
      }
    }
    try {
      const { runId } = d.runner.start((req.params as any).id, {
        pillars: pillarsOf(b['pillars']),
        queries,
        ...(TIME_RANGES.has(b['timeRange']) ? { timeRange: b['timeRange'] } : {}),
      })
      return reply.code(202).send({ runId })
    } catch (err) { return fail(reply, err) }
  })

  app.get('/sprints/:id/research/runs/:runId', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id, runId } = req.params as any
    const run = (d.sprints.getItem(id)?.['researchRuns'] ?? []).find((r: any) => r?.id === runId)
    if (!run) return reply.code(404).send({ error: 'not found' })
    return run
  })

  app.post('/sprints/:id/research/runs/:runId/cancel', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return d.runner.cancel((req.params as any).runId) ? { cancelled: true } : reply.code(404).send({ error: 'no such run in progress' })
  })
}
