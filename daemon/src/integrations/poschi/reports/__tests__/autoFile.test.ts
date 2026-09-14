// Filing a reviewed report without anybody asking.
//
// The gap this closes was invisible by construction: the analysis plan reported
// success at every step and the owner saw nothing, because filing was a route
// nobody called. So the tests here are mostly about the two ways that could
// happen again — filing the wrong thing, and failing to file without saying so.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  autoFile, whatToFile, ANALYSIS_TASK_TYPE, FILING_ACTOR, TASK_COMPLETION_AUTHORITY,
  type AutoFileDeps,
} from '../autoFile.js'
import { POSCHI_SCOPE, type PoschiIntelligenceReport } from '../types.js'
import type { FlowEvent } from '../../../../core/contracts/index.js'

const REPORT = (over: Partial<PoschiIntelligenceReport> = {}): PoschiIntelligenceReport => ({
  id: 'prep_w37', domainScope: POSCHI_SCOPE, version: 1,
  title: 'Poschi Intelligence Report',
  period: { start: '2026-09-06', end: '2026-09-13', timezone: 'Europe/London' },
  classification: 'internal_business_intelligence', privacyLevel: 'aggregate_only',
  executiveSummary: 'Activation fell to 42% from 61%.',
  observations: [{
    title: 'Activation is down', summary: 'Of providers registering, 42% reached a first booking.',
    confidence: 0.6, evidenceLevel: 'observation', metric: 'provider_activation',
    currentValue: 0.42, comparisonValue: 0.61, trend: 'down', sampleSize: 318,
  }],
  recommendations: [{ action: 'Establish why activation fell', priority: 'high', requiresApproval: true }],
  limitations: ['Product data records what providers did, never what they would have done otherwise.'],
  possibleConfounders: ['Cohort maturity.'],
  dataQuality: ['Offline bookings are not counted.'],
  affectedGroups: ['Providers registering in the window'],
  evidenceSummary: ['1 product-data extract'],
  criticReview: {
    recommendation: 'research_more', confidence: 0.7,
    checks: [{ name: 'source diversity', passed: false, detail: 'All evidence comes from 1 domain.' }],
    causalConfidence: 'correlational', framing: 'association',
    nextBestTest: 'Change one thing for a randomly chosen group.',
  },
  sourceResourceKeys: ['provider_activation'],
  state: 'ready_for_owner_review',
  createdByAgentId: 'poschi-intelligence',
  createdAt: '2026-09-13T00:00:00.000Z', updatedAt: '2026-09-13T00:00:00.000Z',
  ...over,
})

const EVENT = (over: Partial<FlowEvent> = {}): FlowEvent => ({
  id: 'evt_1', type: 'task_completed', actorType: 'agent', actorId: TASK_COMPLETION_AUTHORITY,
  taskId: 'task_1', entityIds: [], title: 'done', createdAt: '2026-09-14T00:00:00.000Z',
  ...over,
} as FlowEvent)

const TASK = (report: PoschiIntelligenceReport = REPORT()) =>
  ({ type: ANALYSIS_TASK_TYPE, outputs: { poschiReport: report } })

/** A completed analysis that produced no report — the plan ran and the agent
 *  blocked, which is the common case rather than an exotic one. */
const EMPTY_TASK = () => ({ type: ANALYSIS_TASK_TYPE, outputs: {} })

function harness(dir: string, task: { type?: string; outputs?: Record<string, unknown> } | null = TASK()) {
  const emitted: any[] = []
  const documents: any[] = []
  const folders: any[] = []
  const deps: AutoFileDeps = {
    getTask: () => task,
    configDir: dir,
    documents: {
      listFolders: () => folders,
      upsertFolder: (f) => { folders.push(f); return f },
      upsertDocument: (d) => { documents.push(d); return d },
    },
    emit: async (e) => { emitted.push(e); return e },
  }
  return { deps, emitted, documents, folders }
}

describe('deciding what to file', () => {
  it('files a reviewed Poschi report', () => {
    expect(whatToFile(EVENT(), TASK()).file).toBe(true)
  })

  it('ignores anything that is not a completion', () => {
    const d = whatToFile(EVENT({ type: 'task_blocked' } as any), TASK())
    expect(d.file).toBe(false)
  })

  it('ignores a task of another type, which is most of them', () => {
    const d = whatToFile(EVENT(), { type: 'research', outputs: {} })
    expect(d.file).toBe(false)
    if (d.file) return
    expect(d.reason).toContain('research')
  })

  it('ignores a completion carrying no report', () => {
    expect(whatToFile(EVENT(), EMPTY_TASK()).file).toBe(false)
  })

  // The lifecycle gate, restated. A draft sitting in My Documents is
  // indistinguishable from a finished report, and only the review makes it one.
  it('refuses a report that has not reached owner review', () => {
    for (const state of ['draft', 'generated', 'under_critic_review'] as const) {
      const d = whatToFile(EVENT(), TASK(REPORT({ state })))
      expect(d.file, state).toBe(false)
      if (d.file) return
      expect(d.reason, state).toContain(state)
    }
  })

  it('refuses a report with no Critic review attached', () => {
    const d = whatToFile(EVENT(), TASK(REPORT({ criticReview: undefined })))
    expect(d.file).toBe(false)
    if (d.file) return
    expect(d.reason).toContain('no Critic review')
  })

  it('refuses a report scoped somewhere other than Poschi', () => {
    expect(whatToFile(EVENT(), TASK(REPORT({ domainScope: 'personal.memory' as any }))).file).toBe(false)
  })
})

describe('filing on completion', () => {
  let dir: string
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'poschi-autofile-')) })
  afterEach(() => { try { rmSync(dir, { recursive: true, force: true }) } catch { /* windows lock */ } })

  it('files the report and records that it did', async () => {
    const { deps, emitted, documents } = harness(dir)
    const r = await autoFile(EVENT(), deps)
    expect(r.action).toBe('filed')
    expect(documents).toHaveLength(1)
    expect(emitted).toHaveLength(1)
    expect(emitted[0].type).toBe('task_completed')
    expect(emitted[0].title).toContain('My Documents')
    expect(emitted[0].metadata.documentId).toBe(documents[0].id)
  })

  it('names the Critic verdict in what it records, so the feed is readable', async () => {
    const { deps, emitted } = harness(dir)
    await autoFile(EVENT(), deps)
    expect(emitted[0].summary).toContain('research_more')
  })

  it('emits nothing and files nothing for an unrelated task', async () => {
    const { deps, emitted, documents } = harness(dir, { type: 'research', outputs: {} })
    const r = await autoFile(EVENT(), deps)
    expect(r.action).toBe('skipped')
    expect(documents).toHaveLength(0)
    expect(emitted).toHaveLength(0)
  })

  // A refusal nobody is told about is the same as a report that never arrived.
  it('records a refusal as blocked, rather than staying quiet', async () => {
    const { deps, emitted, documents } = harness(
      dir, TASK(REPORT({ executiveSummary: 'Contact aisha@salon.example for detail.' })),
    )
    const r = await autoFile(EVENT(), deps)
    expect(r.action).toBe('refused')
    expect(documents).toHaveLength(0)
    expect(emitted).toHaveLength(1)
    expect(emitted[0].type).toBe('task_blocked')
    expect(emitted[0].summary).toContain('executiveSummary')
  })

  // The bus reports subscriber errors and never rethrows, so a throw escaping
  // this function would become a console warning and the report would silently
  // not appear — the exact failure this module replaces.
  it('never throws, and records the failure when the store does', async () => {
    const { deps, emitted } = harness(dir)
    deps.documents.upsertDocument = () => { throw new Error('knowledge.db is locked') }
    const r = await autoFile(EVENT(), deps)
    expect(r.action).toBe('errored')
    expect(emitted).toHaveLength(1)
    expect(emitted[0].type).toBe('task_blocked')
    expect(emitted[0].summary).toContain('knowledge.db is locked')
  })

  it('survives the recording itself failing', async () => {
    const { deps } = harness(dir)
    deps.documents.upsertDocument = () => { throw new Error('store down') }
    deps.emit = async () => { throw new Error('bus down') }
    await expect(autoFile(EVENT(), deps)).resolves.toMatchObject({ action: 'errored' })
  })
})

describe('not feeding itself', () => {
  let dir: string
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'poschi-loop-')) })
  afterEach(() => { try { rmSync(dir, { recursive: true, force: true }) } catch { /* windows lock */ } })

  // Twice now. The first guard was a deny-list on this module's own actor,
  // which held until a sibling subscriber also began emitting task_completed:
  // that re-triggered this one, and because filing is idempotent but email is
  // not, one report went out as five copies.
  //
  // So the rule is an allow-list. A task completes once and the orchestrator
  // says so; anything else emitting task_completed is not a completion, whether
  // it exists today or gets added next week.
  it('reacts only to the orchestrator, not to any other emitter', () => {
    for (const actorId of [FILING_ACTOR, 'poschi-report-autosend', 'something-invented-later']) {
      const d = whatToFile(EVENT({ actorId }), TASK())
      expect(d.file, actorId).toBe(false)
      if (d.file) return
      expect(d.reason, actorId).toContain('not the orchestrator')
    }
  })

  it('files exactly once when its own events are fed back in', async () => {
    const { deps, emitted, documents } = harness(dir)
    await autoFile(EVENT(), deps)
    // Replay everything it emitted, the way the bus does.
    for (const e of [...emitted]) {
      await autoFile(EVENT({ type: e.type, actorId: e.actorId }) as any, deps)
    }
    // And a sibling's completion, which is what actually broke it.
    await autoFile(EVENT({ actorId: 'poschi-report-autosend' }), deps)
    expect(documents).toHaveLength(1)
    expect(emitted).toHaveLength(1)
  })
})
