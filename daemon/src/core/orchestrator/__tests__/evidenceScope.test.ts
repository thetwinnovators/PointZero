// Who may write evidence, and what happens when they may not.
//
// This was an exact string match on `'evidence'` inside the persistence loop,
// with `break` on failure. An agent declaring `business:poschi.evidence` — the
// namespaced scope domain isolation requires — was not recognised, so every
// candidate it proposed was dropped in silence. The agent reported creating
// three evidence records, none existed, and the Critic downstream had nothing
// to review. Nothing errored anywhere.
//
// So there are two properties here, and the second matters as much as the
// first: a namespaced scope grants the write, and a refusal leaves a record.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FlowOsStore } from '../../store/flowOsStore.js'
import { FlowEventBus } from '../../events/eventBus.js'
import { AgentRegistry } from '../../registry/agentRegistry.js'
import { ToolRegistry } from '../../registry/toolRegistry.js'
import { FlowOrchestrator } from '../orchestrator.js'
import type { AgentDefinition, AgentResult, FlowAgentCapability } from '../../contracts/index.js'

const EVIDENCE = [{
  claim: 'Activation measured 42% over 2026-09-06 to 2026-09-13 across 318 records.',
  stance: 'supports' as const,
  kind: 'application_data' as const,
  sourceRef: 'poschi:rep_2026w37:provider_activation',
  reliability: 0.55,
  relatedEntityIds: [],
  goalIds: [],
}]

const definition = (writableScopes: string[], id = 'poschi-intelligence'): AgentDefinition => ({
  id, name: 'Poschi Intelligence', shortName: 'Poschi',
  category: 'domain', maturity: 'prototype',
  description: 'reads reports', capabilities: [],
  readableScopes: ['business:poschi.report_imports'],
  writableScopes,
  requiredPermissionLevel: 'recommendation',
  supportsBackgroundExecution: true,
  canCreateChildTasks: false,
  canCreateMemoryCandidates: false,
  canRequestApproval: false,
  toolIds: [],
  status: 'available',
})

const capability = (def: AgentDefinition, result: AgentResult): FlowAgentCapability => ({
  definition: def, canHandle: () => true, execute: async () => result,
})

describe('writing evidence from a namespaced scope', () => {
  let dir: string
  let store: FlowOsStore
  let orch: FlowOrchestrator
  let agents: AgentRegistry

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'evscope-'))
    store = new FlowOsStore(join(dir, 'flow-os.db'))
    agents = new AgentRegistry(store)
    orch = new FlowOrchestrator(store, new FlowEventBus(store, () => {}), agents, new ToolRegistry())
  })
  afterEach(() => {
    try { store.close() } catch { /* closed */ }
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* windows lock */ }
  })

  const run = async (scopes: string[]) => {
    const def = definition(scopes)
    agents.register(def, capability(def, {
      status: 'completed',
      summary: 'drafted a report',
      outputs: {},
      evidenceCandidates: EVIDENCE,
    }))
    const task = await orch.submitRequest({
      title: 'Analyse Poschi report', objective: 'analyse the poschi report', type: 'lookup',
    })
    const after = await orch.advance(task.id)
    return { taskId: after.id, evidence: store.listEvidence({ taskId: after.id }) }
  }

  // The bug, as a test.
  it('persists evidence for an agent scoped to business:poschi.evidence', async () => {
    const { evidence } = await run(['business:poschi.evidence', 'business:poschi.reports'])
    expect(evidence).toHaveLength(1)
    expect(evidence[0]!.sourceRef).toBe('poschi:rep_2026w37:provider_activation')
  })

  it('still persists evidence for the bare scope', async () => {
    const { evidence } = await run(['evidence'])
    expect(evidence).toHaveLength(1)
  })

  it('persists for any other namespace too, rather than special-casing Poschi', async () => {
    const { evidence } = await run(['business:acme.evidence'])
    expect(evidence).toHaveLength(1)
  })

  it('refuses an agent that declares no evidence scope at all', async () => {
    const { evidence } = await run(['reports'])
    expect(evidence).toHaveLength(0)
  })

  // The half that made the original bug invisible.
  it('records the refusal rather than dropping it in silence', async () => {
    const { taskId } = await run(['reports'])
    const audit = store.listAudit({ taskId, limit: 50 })
    const refusal = audit.find((a) => a.action === 'evidence_write_refused')
    expect(refusal, 'a refused write must leave a record').toBeDefined()
    expect(refusal!.result).toBe('blocked')
    // Names what it proposed and what it actually holds, so the fix is obvious.
    expect(refusal!.error).toMatch(/proposed 1 evidence record/)
    expect(refusal!.error).toMatch(/has: reports/)
  })

  it('writes no refusal when nothing was proposed', async () => {
    const def = definition(['reports'])
    agents.register(def, capability(def, { status: 'completed', summary: 'nothing', outputs: {} }))
    const task = await orch.submitRequest({ title: 'x', objective: 'analyse the poschi report', type: 'lookup' })
    const after = await orch.advance(task.id)
    const audit = store.listAudit({ taskId: after.id, limit: 50 })
    expect(audit.find((a) => a.action === 'evidence_write_refused')).toBeUndefined()
  })

  // `break` exited the whole loop on the first candidate, so the count was
  // wrong as well as the permission.
  it('persists every candidate, not just the first', async () => {
    const def = definition(['business:poschi.evidence'])
    agents.register(def, capability(def, {
      status: 'completed', summary: 'drafted', outputs: {},
      evidenceCandidates: [
        { ...EVIDENCE[0]!, sourceRef: 'poschi:r:provider_activation' },
        { ...EVIDENCE[0]!, sourceRef: 'poschi:r:cancellations' },
        { ...EVIDENCE[0]!, sourceRef: 'poschi:r:provider_retention' },
      ],
    }))
    const task = await orch.submitRequest({ title: 'x', objective: 'analyse the poschi report', type: 'lookup' })
    const after = await orch.advance(task.id)
    expect(store.listEvidence({ taskId: after.id })).toHaveLength(3)
  })
})
