// daemon/src/pointzero/research/runner.ts
//
// One research run: for each requested pillar, plan queries, search, date the
// results, summarise them with citations, and attach the claims to the sprint
// as evidence drafts.
//
// Rules this file keeps (research update §3, §4, §10):
//  - Opt-in: a run is refused unless the sprint's researchSettings.enabled.
//  - The health check runs first; an unhealthy service ends the run with its
//    message and leaves the sprint as it was (RS-4, RS-5).
//  - A failed query, page fetch or summary is recorded and the run goes on; a
//    failed run never fails the sprint. Progress is saved after every query.
//  - The only scoring data written is `evidence` items with source 'llm' and
//    no confirmedAt. compositeScore, verdict and verdictRationale are never
//    touched; `writeBack` copies them from the stored sprint, so even a bug
//    elsewhere in this file could not change them.
//  - Raw SearXNG responses and raw model output are kept in researchRaw.

import { randomBytes } from 'node:crypto'
import type { SprintService, Sprint } from '../sprints/service.js'
import type { ResearchService } from './service.js'
import { SearchError, type TimeRange, type EngineFailure } from './searxng.js'
import {
  PILLARS, type Pillar, type PlannedQuery, type FoundResult, type SourceRecord,
  queryPrompt, parseQueries, fallbackQueries, toSources, budgetSources, summaryPrompt, parseClaims, validateClaims, CLAIMS_SCHEMA,
} from './grounding.js'
import { estimateTokens } from './text.js'
import type { PageDateResult } from './pageDate.js'

export interface RunRequest {
  pillars: Pillar[]
  /** Optional per-pillar queries the user edited; otherwise they are planned. */
  queries?: Partial<Record<Pillar, PlannedQuery[]>>
  timeRange?: TimeRange
}

export interface QueryRecord {
  pillar: Pillar
  query: string
  category: string
  timeRange: string
  appliedTimeRange: string | null
  timeRangeIgnored: boolean
  status: 'pending' | 'done' | 'failed'
  resultCount: number
  engines: string[]
  failedEngines: EngineFailure[]
  cachedAt: string | null
  error: string | null
}

export interface PillarRecord {
  pillar: Pillar
  status: 'pending' | 'searching' | 'summarising' | 'done' | 'failed' | 'skipped'
  sources: number
  droppedForSpace: number
  claims: number
  unsourced: Array<{ text: string; sources: string[]; reason: string }>
  datesFromPages: number
  /** What reading each undated result's page found (for the evidence panel). */
  pageDates: Array<{ url: string; publishedDate: string | null; reason: string | null }>
  error: string | null
}

export interface RunRecord {
  id: string
  startedAt: string
  finishedAt: string | null
  status: 'running' | 'complete' | 'partial' | 'failed' | 'cancelled'
  timeRange: string
  health: { ok: boolean; message: string | null; failedEngines: EngineFailure[] } | null
  pillars: PillarRecord[]
  queries: QueryRecord[]
  warnings: string[]
  message: string | null
}

export interface RunnerDeps {
  sprints: SprintService
  research: ResearchService
  /**
   * The model's answer. With `schema`, the server asks through callModel
   * (structured output, checked, one repair) and returns the usable text.
   */
  generate(prompt: string, opts: { maxTokens: number; temperature: number; schema?: Record<string, unknown>; label?: string }): Promise<string>
  pageDate(url: string, signal: AbortSignal): Promise<PageDateResult>
  now?: () => Date
}

export class ResearchError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

const MAX_PAGE_FETCHES = 5

export class ResearchRunner {
  private readonly active = new Map<string, { sprintId: string; ctrl: AbortController; done: Promise<void> }>()
  constructor(private readonly d: RunnerDeps) {}

  private now() { return (this.d.now ?? (() => new Date()))() }

  /** Proposed queries per pillar, for the user to edit before running (RS-7). */
  async planQueries(sprintId: string, pillars: Pillar[]): Promise<Record<string, PlannedQuery[]>> {
    const sprint = this.load(sprintId)
    const brief = { title: sprint.title, problemStatement: sprint.problemStatement }
    const out: Record<string, PlannedQuery[]> = {}
    for (const p of pillars) {
      try {
        const text = await this.d.generate(queryPrompt(brief, p, this.now()), { maxTokens: 200, temperature: 0.3 })
        const q = parseQueries(text)
        out[p] = q.length ? q : fallbackQueries(brief, p)
      } catch {
        out[p] = fallbackQueries(brief, p)
      }
    }
    return out
  }

  /** Start a run; returns at once with its id. One run per sprint at a time. */
  start(sprintId: string, req: RunRequest): { runId: string; done: Promise<void> } {
    const sprint = this.load(sprintId)
    if (!sprint['researchSettings']?.enabled) throw new ResearchError(409, 'Web research is off for this project. Turn it on in the project\'s research settings first.')
    const pillars = [...new Set(req.pillars)].filter((p): p is Pillar => (PILLARS as readonly string[]).includes(p))
    if (!pillars.length) throw new ResearchError(400, `Choose at least one pillar: ${PILLARS.join(', ')}.`)
    for (const r of this.active.values()) if (r.sprintId === sprintId) throw new ResearchError(409, 'A research run is already in progress for this project.')

    const timeRange: TimeRange = req.timeRange ?? sprint['researchSettings']?.timeRange ?? 'year'
    const run: RunRecord = {
      id: `rr_${this.now().getTime().toString(36)}_${randomBytes(3).toString('hex')}`,
      startedAt: this.now().toISOString(), finishedAt: null, status: 'running', timeRange,
      health: null, queries: [], warnings: [], message: null,
      pillars: pillars.map((p) => ({ pillar: p, status: 'pending', sources: 0, droppedForSpace: 0, claims: 0, unsourced: [], datesFromPages: 0, pageDates: [], error: null })),
    }
    if (timeRange === 'any') run.warnings.push('Searching any time: older results are included and will be marked aging or stale.')
    this.save(sprintId, run, {})

    const ctrl = new AbortController()
    const done = this.execute(sprintId, run, req, ctrl.signal)
      .catch((err) => { run.status = 'failed'; run.message = String(err?.message ?? err); this.save(sprintId, run, {}) })
      .finally(() => this.active.delete(run.id))
    this.active.set(run.id, { sprintId, ctrl, done })
    return { runId: run.id, done }
  }

  cancel(runId: string): boolean {
    const r = this.active.get(runId)
    if (!r) return false
    r.ctrl.abort()
    return true
  }

  private load(id: string): Sprint {
    const s = this.d.sprints.getItem(id)
    if (!s) throw new ResearchError(404, 'not found')
    return s
  }

  /**
   * Write the run record, raw data and new evidence drafts onto the latest
   * stored sprint. Scoring fields are taken from what is stored, never from
   * anything the run produced.
   */
  private save(sprintId: string, run: RunRecord, add: { evidence?: Record<string, object[]>; raw?: Record<string, unknown> }): void {
    const cur = this.d.sprints.getItem(sprintId)
    if (!cur) return
    const runs = Array.isArray(cur['researchRuns']) ? [...cur['researchRuns']] : []
    const i = runs.findIndex((r: any) => r?.id === run.id)
    if (i >= 0) runs[i] = structuredClone(run); else runs.push(structuredClone(run))
    const raw = { ...(cur['researchRaw'] ?? {}) } as Record<string, any>
    if (add.raw) raw[run.id] = { ...(raw[run.id] ?? {}), ...add.raw }

    let stage5 = cur['stage5']
    if (add.evidence && stage5?.pillars) {
      stage5 = structuredClone(stage5)
      for (const [pillar, items] of Object.entries(add.evidence)) {
        const p = stage5.pillars[pillar]
        if (!p) continue
        p.evidence = [...(Array.isArray(p.evidence) ? p.evidence : []), ...items]
      }
    }
    this.d.sprints.upsertItem({
      ...cur,
      stage5,
      researchRuns: runs,
      researchRaw: raw,
      // Never written by research:
      compositeScore: cur['compositeScore'],
      verdict: cur['verdict'],
      verdictRationale: cur['verdictRationale'],
    })
  }

  private async execute(sprintId: string, run: RunRecord, req: RunRequest, signal: AbortSignal): Promise<void> {
    const raw: Record<string, unknown> = { queries: [], model: {} }
    const health = await this.d.research.checkHealth()
    run.health = { ok: health.ok, message: health.message, failedEngines: health.failedEngines }
    if (!health.ok) {
      run.status = 'failed'
      run.message = health.message ?? 'Web research is unavailable.'
      for (const p of run.pillars) p.status = 'skipped'
      run.finishedAt = this.now().toISOString()
      this.save(sprintId, run, { raw })
      return
    }

    const sprint = this.load(sprintId)
    const brief = { title: sprint.title, problemStatement: sprint.problemStatement }
    const planned = req.queries ?? {}
    const missing = run.pillars.filter((p) => !planned[p.pillar]?.length).map((p) => p.pillar)
    const generatedQueries = missing.length ? await this.planQueries(sprintId, missing) : {}

    for (const pr of run.pillars) {
      if (signal.aborted) break
      const pillar = pr.pillar
      if (!sprint['stage5']?.pillars?.[pillar]) {
        pr.status = 'skipped'
        pr.error = 'This pillar has no score yet. Run the analysis first, so there is a pillar to attach evidence to.'
        this.save(sprintId, run, {})
        continue
      }
      pr.status = 'searching'
      const queries = (planned[pillar]?.length ? planned[pillar]! : generatedQueries[pillar] ?? fallbackQueries(brief, pillar)).slice(0, 4)
      const found: FoundResult[] = []
      for (const q of queries) {
        if (signal.aborted) break
        const rec: QueryRecord = {
          pillar, query: q.query, category: q.category, timeRange: run.timeRange, appliedTimeRange: null, timeRangeIgnored: false,
          status: 'pending', resultCount: 0, engines: [], failedEngines: [], cachedAt: null, error: null,
        }
        run.queries.push(rec)
        try {
          const r = await this.d.research.search({ query: q.query, timeRange: run.timeRange as TimeRange, categories: [q.category] })
          rec.status = 'done'
          rec.resultCount = r.results.length
          rec.engines = [...new Set(r.results.flatMap((x) => x.engines))]
          rec.failedEngines = r.unresponsive
          rec.appliedTimeRange = r.appliedTimeRange
          rec.timeRangeIgnored = r.timeRangeIgnored
          rec.cachedAt = r.cachedAt
          for (const result of r.results) found.push({ result, query: q.query, timeRange: r.appliedTimeRange })
          ;(raw['queries'] as unknown[]).push({ pillar, query: q.query, response: r.raw, cachedAt: r.cachedAt })
        } catch (err) {
          rec.status = 'failed'
          rec.error = err instanceof SearchError ? err.message : String((err as Error)?.message ?? err)
        }
        this.save(sprintId, run, { raw })                                   // incremental save after every query
      }
      if (signal.aborted) break
      if (run.queries.some((q) => q.pillar === pillar && q.timeRangeIgnored) && !run.warnings.includes(TIME_RANGE_NOTE)) {
        run.warnings.push(TIME_RANGE_NOTE)
      }

      // Rank, then date the undated ones that made the cut.
      let sources = toSources(found, this.now())
      let fetches = 0
      for (const s of sources) {
        if (signal.aborted || fetches >= MAX_PAGE_FETCHES) break
        if (s.publishedDate) continue
        fetches++
        const pd = await this.d.pageDate(s.url, signal)
        pr.pageDates.push({ url: s.url, publishedDate: pd.publishedDate, reason: pd.reason })
        if (pd.publishedDate) { s.publishedDate = pd.publishedDate; s.dateStatus = 'inferred'; pr.datesFromPages++ }
      }

      const base = estimateTokens(summaryPrompt(brief, pillar, [], this.now()))
      const { kept, dropped } = budgetSources(sources, base)
      pr.sources = kept.length
      pr.droppedForSpace = dropped
      if (dropped) run.warnings.push(`${pillar}: ${dropped} source(s) left out to stay inside the model's 4096-token context.`)
      if (!kept.length) {
        pr.status = 'done'
        pr.error = found.length ? 'Results had no usable text to summarise.' : 'No results for these queries.'
        this.save(sprintId, run, { raw })
        continue
      }

      pr.status = 'summarising'
      this.save(sprintId, run, { raw })
      let modelText = ''
      try {
        modelText = await this.d.generate(summaryPrompt(brief, pillar, kept, this.now()), {
          maxTokens: 700, temperature: 0.2, schema: CLAIMS_SCHEMA, label: `Research summary (${pillar})`,
        })
      } catch (err) {
        pr.status = 'failed'
        pr.error = `The model did not answer: ${String((err as Error)?.message ?? err)}`
        this.save(sprintId, run, { raw })
        continue
      }
      ;(raw['model'] as Record<string, unknown>)[pillar] = modelText

      const { accepted, rejected } = validateClaims(parseClaims(modelText), new Map(kept.map((s) => [s.id, `${s.title} ${s.snippet}`])))
      pr.claims = accepted.length
      pr.unsourced = rejected
      pr.status = 'done'
      if (!accepted.length) pr.error = rejected.length ? 'The model\'s claims did not cite the retrieved sources, so none were kept.' : 'The model returned no claims.'
      this.save(sprintId, run, { raw, evidence: { [pillar]: toEvidence(accepted, kept, run.id) } })
    }

    run.finishedAt = this.now().toISOString()
    if (signal.aborted) run.status = 'cancelled'
    else if (run.pillars.every((p) => p.status === 'done' && !p.error)) run.status = 'complete'
    else if (run.pillars.some((p) => p.status === 'done' && p.claims > 0)) run.status = 'partial'
    else run.status = 'failed'
    if (run.status === 'failed' && !run.message) run.message = 'No sourced claims came out of this run. See each pillar for why.'
    this.save(sprintId, run, { raw })
  }
}

const TIME_RANGE_NOTE = 'The search engines in use ignored the time range, so results from any date were searched; PointZero checks each date itself.'

/** One draft evidence item per (claim, cited source). Tagged llm until the user confirms it. */
export function toEvidence(claims: Array<{ text: string; sources: string[] }>, sources: SourceRecord[], runId: string): object[] {
  const byId = new Map(sources.map((s) => [s.id, s]))
  const out: object[] = []
  for (const c of claims) {
    for (const id of c.sources) {
      const s = byId.get(id)!
      out.push({
        id: `ev_${randomBytes(5).toString('hex')}`,
        claim: c.text,
        source: 'llm',
        confirmedAt: null,
        url: s.url, title: s.title, domain: s.domain,
        publishedDate: s.publishedDate, dateStatus: s.dateStatus,
        retrievedAt: s.retrievedAt, snippet: s.snippet,
        query: s.query, engine: s.engine, timeRange: s.timeRange,
        runId,
      })
    }
  }
  return out
}
