// Permissions and the attention budget.
//
// Both exist to say no, so the tests are mostly about refusals — and about the
// middle answer, which is the one that gets lost. "Needs approval" is not a
// yes, and a permission service that lets callers collapse the two has failed
// at the only thing it does.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PermissionService } from '../permissions.js'
import { FlowOsStore } from '../../store/flowOsStore.js'
import {
  judgeSignal, detectSignals, DEFAULT_WATCH_POLICY,
  type WatchSignal,
} from '../../agents/flowWatchAgent.js'
import type { AgentDefinition } from '../../contracts/index.js'

const agent = (over: Partial<AgentDefinition> = {}): AgentDefinition => ({
  id: 'a', name: 'A', shortName: 'A', category: 'domain', maturity: 'prototype',
  description: '', capabilities: [],
  readableScopes: ['knowledge'], writableScopes: ['evidence'],
  requiredPermissionLevel: 'recommendation',
  supportsBackgroundExecution: false, canCreateChildTasks: false,
  canCreateMemoryCandidates: false, canRequestApproval: false,
  toolIds: [], status: 'available', ...over,
})

describe('PermissionService', () => {
  const p = new PermissionService()

  describe('reads', () => {
    it('allows a declared scope', () => {
      expect(p.decide({ agent: agent(), action: 'read', scope: 'knowledge' }).outcome).toBe('allow')
    })

    it('refuses an undeclared one', () => {
      expect(p.decide({ agent: agent(), action: 'read', scope: 'flow_trade' }).outcome).toBe('refuse')
    })

    // Reads are governed by scope, not level — that is what read_only is for.
    it('lets a read_only agent read what it declared', () => {
      const a = agent({ requiredPermissionLevel: 'read_only', writableScopes: [], readableScopes: ['money'] })
      expect(p.decide({ agent: a, action: 'read', scope: 'money' }).outcome).toBe('allow')
    })
  })

  describe('writes', () => {
    it('allows a recommendation agent to write its declared scope', () => {
      expect(p.decide({ agent: agent(), action: 'write', scope: 'evidence' }).outcome).toBe('allow')
    })

    it('refuses a scope it did not declare', () => {
      expect(p.decide({ agent: agent(), action: 'write', scope: 'flow_trade' }).outcome).toBe('refuse')
    })

    it('refuses a read_only agent outright', () => {
      const a = agent({ requiredPermissionLevel: 'read_only', writableScopes: [] })
      const d = p.decide({ agent: a, action: 'write', scope: 'evidence' })
      expect(d.outcome).toBe('refuse')
      expect(d.reason).toMatch(/may not write anything/)
    })

    // The whole meaning of the level.
    it('makes a user_approval agent confirm even inside its own scope', () => {
      const a = agent({ requiredPermissionLevel: 'user_approval' })
      expect(p.decide({ agent: a, action: 'write', scope: 'evidence' }).outcome).toBe('needs_approval')
    })

    it('refuses a write that names no scope', () => {
      expect(p.decide({ agent: agent(), action: 'write' }).outcome).toBe('refuse')
    })
  })

  describe('actions', () => {
    // The floor applies whatever the level says.
    it('requires approval for the always-approve actions', () => {
      const a = agent({ requiredPermissionLevel: 'restricted', canRequestApproval: true })
      for (const action of ['financial_action', 'trading_action', 'external_communication', 'delete'] as const) {
        expect(p.decide({ agent: a, action }).outcome, action).toBe('needs_approval')
      }
    })

    // An agent that cannot ask cannot do the thing either. Otherwise the floor
    // becomes a suggestion the moment someone forgets the flag.
    it('refuses an always-approve action when the agent cannot ask', () => {
      const a = agent({ requiredPermissionLevel: 'restricted', canRequestApproval: false })
      const d = p.decide({ agent: a, action: 'external_communication' })
      expect(d.outcome).toBe('refuse')
      expect(d.reason).toMatch(/cannot ask for it/)
    })

    it('refuses a recommendation agent from acting itself', () => {
      const d = p.decide({ agent: agent(), action: 'restricted_action' })
      expect(d.outcome).toBe('refuse')
      expect(d.reason).toMatch(/only recommend/)
    })

    it('refuses a read_only agent from acting at all', () => {
      const a = agent({ requiredPermissionLevel: 'read_only', writableScopes: [] })
      expect(p.decide({ agent: a, action: 'restricted_action' }).outcome).toBe('refuse')
    })
  })

  describe('capability flags', () => {
    it('follows the registered flags for child tasks and memory', () => {
      expect(p.decide({ agent: agent(), action: 'create_child_task' }).outcome).toBe('refuse')
      expect(p.decide({ agent: agent({ canCreateChildTasks: true }), action: 'create_child_task' }).outcome).toBe('allow')
      expect(p.decide({ agent: agent(), action: 'propose_memory' }).outcome).toBe('refuse')
      expect(p.decide({ agent: agent({ canCreateMemoryCandidates: true }), action: 'propose_memory' }).outcome).toBe('allow')
    })
  })

  // The distinction the whole service exists to preserve.
  it('never reports "needs approval" as allowed', () => {
    const a = agent({ requiredPermissionLevel: 'user_approval' })
    expect(p.decide({ agent: a, action: 'write', scope: 'evidence' }).outcome).toBe('needs_approval')
    expect(p.allows({ agent: a, action: 'write', scope: 'evidence' })).toBe(false)
  })

  it('always explains itself', () => {
    const cases = [
      { agent: agent(), action: 'read' as const, scope: 'nope' },
      { agent: agent(), action: 'write' as const, scope: 'nope' },
      { agent: agent(), action: 'restricted_action' as const },
      { agent: agent(), action: 'create_child_task' as const },
    ]
    for (const c of cases) expect(p.decide(c).reason.length, JSON.stringify(c)).toBeGreaterThan(10)
  })
})

// ── Flow Watch ───────────────────────────────────────────────────────────────

describe('attention budget', () => {
  const signal = (over: Partial<WatchSignal> = {}): WatchSignal => ({
    key: 'k1', title: 'Something', detail: 'x',
    relevance: 0.9, confidence: 0.9, urgent: false, ...over,
  })
  const ctx = (over: Partial<{ recentKeys: Set<string>; surfacedToday: number }> = {}) => ({
    recentKeys: new Set<string>(), surfacedToday: 0, ...over,
  })

  it('surfaces a signal that clears every bar', () => {
    expect(judgeSignal(signal(), DEFAULT_WATCH_POLICY, ctx()).surface).toBe(true)
  })

  it('holds one below the relevance bar', () => {
    const v = judgeSignal(signal({ relevance: 0.2 }), DEFAULT_WATCH_POLICY, ctx())
    expect(v.surface).toBe(false)
    if (!v.surface) expect(v.keepAsCandidate).toBe(true)
  })

  it('holds one below the confidence bar', () => {
    expect(judgeSignal(signal({ confidence: 0.1 }), DEFAULT_WATCH_POLICY, ctx()).surface).toBe(false)
  })

  // "You already know" and "this is not important enough" lead to different
  // fixes, so the reason has to say which.
  it('reports a duplicate as a duplicate, not as low relevance', () => {
    const v = judgeSignal(signal({ relevance: 0.1 }), DEFAULT_WATCH_POLICY, ctx({ recentKeys: new Set(['k1']) }))
    expect(v.surface).toBe(false)
    if (!v.surface) {
      expect(v.reason).toMatch(/already raised/)
      expect(v.keepAsCandidate).toBe(false)
    }
  })

  it('stops at the daily cap', () => {
    const v = judgeSignal(signal(), DEFAULT_WATCH_POLICY, ctx({ surfacedToday: DEFAULT_WATCH_POLICY.maxNotificationsPerDay }))
    expect(v.surface).toBe(false)
    if (!v.surface) expect(v.reason).toMatch(/daily cap/)
  })

  // A hard cap that silences something genuinely time-critical is the failure
  // mode on the other side.
  it('lets an urgent signal through the cap when the policy allows', () => {
    const v = judgeSignal(signal({ urgent: true }), DEFAULT_WATCH_POLICY, ctx({ surfacedToday: 99 }))
    expect(v.surface).toBe(true)
    if (v.surface) expect(v.reason).toMatch(/urgent/)
  })

  it('holds an urgent signal when overrides are off', () => {
    const policy = { ...DEFAULT_WATCH_POLICY, allowUrgentOverrides: false }
    expect(judgeSignal(signal({ urgent: true }), policy, ctx({ surfacedToday: 99 })).surface).toBe(false)
  })

  // A default that surfaces a lot is a default nobody changes and everybody
  // learns to ignore.
  it('ships a tight default rather than a permissive one', () => {
    expect(DEFAULT_WATCH_POLICY.maxNotificationsPerDay).toBeLessThanOrEqual(5)
    expect(DEFAULT_WATCH_POLICY.minimumConfidenceScore).toBeGreaterThanOrEqual(0.5)
  })
})

describe('signal detection', () => {
  let dir: string
  let store: FlowOsStore

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'watch-'))
    store = new FlowOsStore(join(dir, 'flow-os.db'))
  })
  afterEach(() => {
    try { store.close() } catch { /* closed */ }
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* lock */ }
  })

  it('says nothing when there is nothing to say', () => {
    expect(detectSignals(store)).toHaveLength(0)
  })

  it('notices blocked work', () => {
    const t = store.createTask({ title: 'T', type: 'x', objective: 'o', requestedBy: 'user' })
    store.updateTaskStatus(t.id, 'blocked', { statusMessage: 'search is down' })
    const s = detectSignals(store)
    expect(s.some((x) => x.title.match(/cannot proceed/))).toBe(true)
  })

  // Every signal here is a stored fact, so claiming less than certainty about
  // whether it is true would be false modesty.
  it('reports full confidence for facts read straight from the store', () => {
    const t = store.createTask({ title: 'T', type: 'x', objective: 'o', requestedBy: 'user' })
    store.updateTaskStatus(t.id, 'blocked')
    expect(detectSignals(store)[0]!.confidence).toBe(1)
  })

  it('notices approvals left unanswered for over a day', () => {
    store.raw().prepare(`
      INSERT INTO approval_requests (id, title, description, requested_by_agent_id,
        related_goal_ids_json, action_type, risk_level, proposed_action_json,
        action_fingerprint, evidence_refs_json, risks_json, reason_required, status, requested_at)
      VALUES ('apr_old', 'Old ask', 'x', 'a', '[]', 'experiment_execution', 'low', '{}', 'f', '[]', '[]', 'because', 'pending', ?)
    `).run(new Date(Date.now() - 48 * 3600_000).toISOString())
    const s = detectSignals(store)
    expect(s.some((x) => x.title.match(/unanswered/))).toBe(true)
  })

  it('leaves a fresh approval alone', () => {
    store.createApproval({
      title: 'New ask', description: 'x', requestedByAgentId: 'a', relatedGoalIds: [],
      actionType: 'experiment_execution', riskLevel: 'low', proposedAction: {},
      actionFingerprint: 'f', evidenceRefs: [], risks: [], reasonRequired: 'because',
    })
    expect(detectSignals(store).some((x) => x.title.match(/unanswered/))).toBe(false)
  })

  // One failure is noise; a pattern is a signal.
  it('waits for more than one retryable failure before raising it', () => {
    const one = store.createTask({ title: 'A', type: 'x', objective: 'o', requestedBy: 'user' })
    store.updateTaskStatus(one.id, 'running')
    store.updateTaskStatus(one.id, 'failed', { error: { message: 'x', recoverable: true } })
    expect(detectSignals(store).some((s) => s.title.match(/could be retried/))).toBe(false)

    const two = store.createTask({ title: 'B', type: 'x', objective: 'o', requestedBy: 'user' })
    store.updateTaskStatus(two.id, 'running')
    store.updateTaskStatus(two.id, 'failed', { error: { message: 'x', recoverable: true } })
    expect(detectSignals(store).some((s) => s.title.match(/could be retried/))).toBe(true)
  })

  it('raises a lesson once enough outcomes stand behind it', () => {
    store.createLesson({
      statement: 'A pattern', outcomeIds: ['o1', 'o2', 'o3'], evidenceRefs: [],
      confidence: 0.6, supportingOutcomeCount: 3, goalIds: [], relatedEntityIds: [],
      status: 'candidate',
    })
    expect(detectSignals(store).some((s) => s.title.match(/lesson/i))).toBe(true)
  })

  it('leaves a single-outcome lesson alone', () => {
    store.createLesson({
      statement: 'An anecdote', outcomeIds: ['o1'], evidenceRefs: [],
      confidence: 0.3, supportingOutcomeCount: 1, goalIds: [], relatedEntityIds: [],
      status: 'candidate',
    })
    expect(detectSignals(store).some((s) => s.title.match(/lesson/i))).toBe(false)
  })

  // Every signal must say what to do about it. A signal with no action is
  // noise with a timestamp.
  it('gives every signal something the user could do', () => {
    const t = store.createTask({ title: 'T', type: 'x', objective: 'o', requestedBy: 'user' })
    store.updateTaskStatus(t.id, 'blocked')
    for (const s of detectSignals(store)) expect(s.proposedAction, s.title).toBeTruthy()
  })
})
