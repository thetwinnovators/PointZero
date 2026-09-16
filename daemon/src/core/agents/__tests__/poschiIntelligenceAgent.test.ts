// The agent that reads Poschi figures, and everything it is not allowed to do.
//
// Most of these are negative. The analysis is tested next door; what is tested
// here is the authority boundary, because that is the part where a mistake is
// silent — an agent that gained a Gmail scope or started returning memory
// candidates would keep working perfectly and quietly move a client's business
// data somewhere it can never be removed from.

import { describe, it, expect } from 'vitest'
import {
  createPoschiIntelligenceAgent, POSCHI_INTELLIGENCE_DEFINITION,
} from '../poschiIntelligenceAgent.js'
import { assertRegistrable, type AgentContext, type AgentTask } from '../../contracts/index.js'
import { POSCHI_SCOPE } from '../../../integrations/poschi/reports/types.js'

const REPORT = {
  schema_version: '1.0',
  report_type: 'weekly_poschi_intelligence_input',
  report_id: 'rep_2026w37',
  generated_at: '2026-09-13T02:00:00.000Z',
  period: { from: '2026-09-06', to: '2026-09-13', timezone: 'Europe/London' },
  privacy_level: 'aggregate_only',
  source_system: 'poschi',
  metrics: [{
    resource: 'provider_activation',
    metric_definition: 'Share of providers registering in the window who reached a first confirmed booking.',
    sample_size: 318,
    validity: 'usable',
    overall: { rate: 0.42 },
    comparison: { rate: 0.61 },
    segments: [],
    data_quality: { missing_data_notes: [], tracking_notes: [], privacy_level: 'aggregate_only' },
  }],
}

const task = (over: Partial<AgentTask> = {}): AgentTask => ({
  id: 'task_1',
  title: 'Analyse the scheduled Poschi intelligence report',
  type: 'poschi_report_analysis',
  objective: 'analyse the scheduled poschi intelligence report',
  requestedBy: 'system',
  status: 'running',
  priority: 'medium',
  goalIds: [],
  relatedEntityIds: [],
  inputs: {},
  outputs: {},
  requiredPermissions: [],
  dependencies: [],
  attempts: 1,
  progress: 0,
  createdAt: '2026-09-13T00:00:00.000Z',
  updatedAt: '2026-09-13T00:00:00.000Z',
  ...over,
} as AgentTask)

const ctx = (priorOutputs: Record<string, unknown> = {}, t = task()): AgentContext => ({
  task: t,
  taskObjective: t.objective,
  priorOutputs,
} as AgentContext)

const agent = createPoschiIntelligenceAgent()

describe('what this agent may do', () => {
  it('registers, because it has an implementation behind its maturity', () => {
    expect(() => assertRegistrable(POSCHI_INTELLIGENCE_DEFINITION, true)).not.toThrow()
  })

  // The gate that stops a definition claiming more than it has.
  it('would be refused if it claimed a maturity with nothing behind it', () => {
    expect(() => assertRegistrable({ ...POSCHI_INTELLIGENCE_DEFINITION, maturity: 'active' }, false)).toThrow()
  })

  it('takes Poschi work and leaves everything else alone', () => {
    expect(agent.canHandle(task())).toBe(true)
    expect(agent.canHandle(task({ type: 'lookup', objective: 'find an income opportunity' }))).toBe(false)
  })
})

// The security posture, stated as tests rather than as a comment.
describe('what this agent may never do', () => {
  it('holds no tools at all — no Gmail, no Drive, no web', () => {
    expect(POSCHI_INTELLIGENCE_DEFINITION.toolIds).toEqual([])
  })

  it('cannot create memory candidates', () => {
    // Poschi figures in the user's own memory cannot be separated out again.
    expect(POSCHI_INTELLIGENCE_DEFINITION.canCreateMemoryCandidates).toBe(false)
  })

  it('cannot request approval or spawn children', () => {
    // Sending is a different capability. Nothing this agent produces can ask
    // to be acted on.
    expect(POSCHI_INTELLIGENCE_DEFINITION.canRequestApproval).toBe(false)
    expect(POSCHI_INTELLIGENCE_DEFINITION.canCreateChildTasks).toBe(false)
  })

  it('writes only inside the Poschi namespace', () => {
    for (const scope of POSCHI_INTELLIGENCE_DEFINITION.writableScopes) {
      expect(scope.startsWith(POSCHI_SCOPE), scope).toBe(true)
    }
    for (const scope of POSCHI_INTELLIGENCE_DEFINITION.readableScopes) {
      expect(scope.startsWith(POSCHI_SCOPE), scope).toBe(true)
    }
  })

  it('returns nothing that would escape the namespace', async () => {
    const r = await agent.execute(ctx({ poschiReport: REPORT }))
    expect(r.status).toBe('completed')
    // Each of these is enacted by the orchestrator into a GENERAL store.
    expect(r.memoryCandidates ?? []).toEqual([])
    expect(r.graphProposals ?? []).toEqual([])
    expect(r.createdTasks ?? []).toEqual([])
    expect(r.approvalRequests ?? []).toEqual([])
  })
})

describe('with a validated report', () => {
  it('drafts a report and proposes evidence', async () => {
    const r = await agent.execute(ctx({ poschiReport: REPORT }))
    expect(r.status).toBe('completed')
    expect(r.evidenceCandidates).toHaveLength(1)
    expect(r.evidenceCandidates![0]!.kind).toBe('application_data')
    const draft = (r.outputs as any).poschiReportDraft
    expect(draft.domainScope).toBe(POSCHI_SCOPE)
    expect(draft.state).toBe('generated')
  })

  it('says plainly that nothing has reviewed it yet', async () => {
    const r = await agent.execute(ctx({ poschiReport: REPORT }))
    expect(r.summary).toContain('Handing to the Critic')
    // This summary is shown against the run forever and never updated, so it
    // must not assert a state that changes a second later. "Not reviewed yet"
    // made every completed run look like a pipeline that never reviews.
    expect(r.summary).not.toMatch(/not reviewed/i)
    expect(r.nextRecommendedAction).toContain('Critic')
  })

  it('names the shared instrumentation as a risk, every time', async () => {
    const r = await agent.execute(ctx({ poschiReport: REPORT }))
    expect(r.risks!.join(' ')).toContain('one system and one instrumentation')
  })

  it('keeps its own confidence low on a first pass', async () => {
    const r = await agent.execute(ctx({ poschiReport: REPORT }))
    expect(r.confidence).toBeLessThanOrEqual(0.5)
  })

  it('flags metrics the sender itself called thin', async () => {
    const thin = { ...REPORT, metrics: [{ ...REPORT.metrics[0], validity: 'insufficient' }] }
    const r = await agent.execute(ctx({ poschiReport: thin }))
    expect(r.risks!.join(' ')).toContain('insufficient or limited')
  })
})

describe('with nothing usable', () => {
  it('blocks rather than drafting an empty report', async () => {
    const r = await agent.execute(ctx({}))
    expect(r.status).toBe('blocked')
    expect((r.outputs as any).poschiReportDraft).toBeUndefined()
  })

  // Nothing re-runs ingestion between attempts, so the driver would otherwise
  // spend its backoff proving the same absence repeatedly.
  it('says retrying will not help', async () => {
    const r = await agent.execute(ctx({}))
    expect(r.shortfall?.selfClearing).toBe(false)
    expect(r.shortfall?.kind).toBe('data')
  })

  // Re-validated at the point of use, not merely at ingestion: a task can be
  // built by hand, replayed, or created by a path nobody has written yet.
  it('refuses a report that does not validate, even if something upstream passed it', async () => {
    const r = await agent.execute(ctx({ poschiReport: { ...REPORT, privacy_level: 'identified' } }))
    expect(r.status).toBe('blocked')
    expect(r.summary).toContain('does not validate')
  })

  it('refuses one carrying raw personal records', async () => {
    const leaky = {
      ...REPORT,
      metrics: [{ ...REPORT.metrics[0], segments: [{ provider_email: 'a@b.example', rate: 0.4 }] }],
    }
    const r = await agent.execute(ctx({ poschiReport: leaky }))
    expect(r.status).toBe('blocked')
  })

  it('reads a report attached to the task as well as to prior outputs', async () => {
    const r = await agent.execute(ctx({}, task({ inputs: { poschiReport: REPORT } } as any)))
    expect(r.status).toBe('completed')
  })
})

describe('the agent and the business context', () => {
  it('puts a decision on the draft for every metric', async () => {
    const result = await agent.execute(ctx({ poschiReport: REPORT }))
    expect(result.status).toBe('completed')
    const draft = result.outputs!.poschiReportDraft as any
    expect(Array.isArray(draft.decisions)).toBe(true)
    expect(draft.decisions.length).toBe(REPORT.metrics.length)
  })

  it('carries the context note onto the draft', async () => {
    const result = await agent.execute(ctx({ poschiReport: REPORT }))
    const draft = result.outputs!.poschiReportDraft as any
    expect(Array.isArray(draft.decisionContextNote)).toBe(true)
  })

  // Whether a context file exists on this machine is not something a test can
  // assume, so this asserts the assumption is STATED either way rather than
  // asserting which way it went.
  it('says whether business context was configured, rather than staying silent', async () => {
    const result = await agent.execute(ctx({ poschiReport: REPORT }))
    // Case-insensitive: the sentence capitalises "Business context" when the
    // file loaded and lowercases it when it did not, and the assertion is about
    // the statement being made either way rather than about its first letter.
    expect(result.assumptions!.join(' ').toLowerCase()).toContain('business context')
  })

  // The agent has no tools and reaches nothing off this machine. Reading its
  // own config file is the same move the delivery config already makes.
  it('still declares no tools', () => {
    expect(POSCHI_INTELLIGENCE_DEFINITION.toolIds).toEqual([])
  })
})

// ── Regeneration ─────────────────────────────────────────────────────────────
//
// Rebuilding a report from the payload still attached to its task is how a
// report drafted before a section existed gets that section. The version is
// what makes it safe: an approval binds to a hash of the exported bytes, so a
// rebuild that came back as v1 again would leave the old approval pointing at
// a document nobody had read, with nothing downstream able to tell.
describe('rebuilding a report from the payload it came from', () => {
  it('drafts at the version the task carries', async () => {
    const r = await agent.execute(ctx({}, task({
      inputs: { poschiReport: REPORT, reportVersion: 4 },
    })))
    expect(r.status).toBe('completed')
    expect((r.outputs?.poschiReportDraft as any).version).toBe(4)
  })

  it('drafts at version 1 when nothing says otherwise', async () => {
    const r = await agent.execute(ctx({}, task({ inputs: { poschiReport: REPORT } })))
    expect(r.status).toBe('completed')
    expect((r.outputs?.poschiReportDraft as any).version).toBe(1)
  })

  // A version that arrived broken must not silently become something else.
  it('ignores a version that is not one', async () => {
    for (const bad of ['', 'two', 0, -3, null]) {
      const r = await agent.execute(ctx({}, task({
        inputs: { poschiReport: REPORT, reportVersion: bad },
      })))
      expect(r.status, String(bad)).toBe('completed')
      expect((r.outputs?.poschiReportDraft as any).version, String(bad)).toBe(1)
    }
  })

  // The whole point of rebuilding: the sections that did not exist when the
  // original was drafted are present in the rebuild.
  it('carries the usability sections the original could not have had', async () => {
    const withFunnel = {
      ...REPORT,
      metrics: REPORT.metrics.map((m: any, i: number) => (i > 0 ? m : {
        ...m,
        stages: [
          { id: 'a', name: 'Signed up', reached: 100, instrumented: true, event: 'e', note: '' },
          { id: 'b', name: 'Photo', reached: null, instrumented: false, event: null, note: '' },
        ],
        pages: [{
          path: '/book/:id', name: 'Booking', visits: 100, exits: 20, stalls: null,
          median_dwell_ms: 1000, click_through_rate: 0.4, note: '',
        }],
        stall_definition: null,
      })),
    }
    const r = await agent.execute(ctx({}, task({
      inputs: { poschiReport: withFunnel, reportVersion: 2 },
    })))
    expect(r.status).toBe('completed')
    const draft = r.outputs?.poschiReportDraft as any
    expect(draft.usability).toHaveLength(1)
    expect(draft.usability[0].steps[1].reached).toBeNull()
    expect(draft.usability[0].surfaces[0].exitRate).toBeCloseTo(0.2)
  })
})
