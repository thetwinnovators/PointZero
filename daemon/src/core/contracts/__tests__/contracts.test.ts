// The contracts carry rules, not just shapes. These are the rules.
//
// Each block here corresponds to a place where getting it wrong would not throw
// — it would quietly do the wrong thing: a completed task restarted, an
// approval reused for a different action, a planned agent shown as working, a
// disconnected tool shown as connected.

import { describe, it, expect } from 'vitest'
import {
  canTransition, isTerminal, fromLegacyStatus, toLegacyStatus,
  readySteps, planIsComplete, findDependencyCycle,
  type FlowPlanStep, type TaskStatus,
} from '../tasks.js'
import {
  fingerprintAction, approvalStillValid, alwaysNeedsApproval, redact,
} from '../approvals.js'
import { assertRegistrable, acceptsNewWork, AgentRegistrationError, type AgentDefinition } from '../agents.js'
import { checkToolAccess, isUsable, type ToolDefinition } from '../tools.js'
import { goalProgress } from '../goals.js'
import { lessonIsSupported, mayAutosave, experimentIsWellFormed } from '../learning.js'
import { newId, isId, kindOf } from '../ids.js'
import { isFailureEvent, isLearningEvent } from '../events.js'

// ── Task state machine ───────────────────────────────────────────────────────

describe('task transitions', () => {
  it('lets work progress the normal way', () => {
    expect(canTransition('queued', 'planning')).toBe(true)
    expect(canTransition('planning', 'running')).toBe(true)
    expect(canTransition('running', 'completed')).toBe(true)
  })

  // Planning ends by handing the work back to the queue with a plan attached.
  // Omitting this made every planned task throw the moment its plan was built.
  it('lets planning finish by returning the work to the queue', () => {
    expect(canTransition('planning', 'queued')).toBe(true)
  })

  // A completed task that can be restarted is how the same side effect happens
  // twice — the external call, the memory promotion, the trade.
  it('will not reopen a settled task', () => {
    for (const to of ['queued', 'planning', 'running'] as TaskStatus[]) {
      expect(canTransition('completed', to), `completed -> ${to}`).toBe(false)
      expect(canTransition('cancelled', to), `cancelled -> ${to}`).toBe(false)
    }
  })

  it('treats completed and cancelled as terminal, and nothing else', () => {
    expect(isTerminal('completed')).toBe(true)
    expect(isTerminal('cancelled')).toBe(true)
    expect(isTerminal('failed')).toBe(false)     // a failure can be retried
    expect(isTerminal('blocked')).toBe(false)    // a block can clear
  })

  // Blocked is "could not be attempted", failed is "was attempted and did not
  // work". Blocked must be able to recover once the obstacle clears.
  it('lets a blocked task resume when whatever blocked it clears', () => {
    expect(canTransition('blocked', 'queued')).toBe(true)
    expect(canTransition('blocked', 'running')).toBe(true)
  })

  it('allows an explicit retry from failed but no other revival', () => {
    expect(canTransition('failed', 'queued')).toBe(true)
    expect(canTransition('failed', 'completed')).toBe(false)
  })

  it('routes approval both ways — granted resumes, denied can still be cancelled', () => {
    expect(canTransition('waiting_for_approval', 'running')).toBe(true)
    expect(canTransition('waiting_for_approval', 'cancelled')).toBe(true)
  })
})

describe('legacy status translation', () => {
  // The existing flowtask rows keep their own vocabulary; renaming on disk
  // would be a destructive migration of live data for cosmetic agreement.
  it('maps the existing vocabulary onto the OS one', () => {
    expect(fromLegacyStatus('awaiting_approval')).toBe('waiting_for_approval')
    expect(fromLegacyStatus('scheduled')).toBe('queued')
    expect(fromLegacyStatus('draft')).toBe('queued')
  })

  // Neither was attempted, and neither is going to be right now.
  it('reads paused and skipped as blocked rather than failed', () => {
    expect(fromLegacyStatus('paused')).toBe('blocked')
    expect(fromLegacyStatus('skipped')).toBe('blocked')
  })

  it('never invents a status for a value it does not know', () => {
    expect(fromLegacyStatus('nonsense')).toBe('queued')
  })

  it('round-trips the statuses that exist in both vocabularies', () => {
    for (const s of ['running', 'completed', 'failed', 'cancelled', 'queued'] as TaskStatus[]) {
      expect(fromLegacyStatus(toLegacyStatus(s)), s).toBe(s)
    }
  })
})

// ── Plans ────────────────────────────────────────────────────────────────────

const step = (over: Partial<FlowPlanStep> = {}): FlowPlanStep => ({
  id: 's1', order: 1, objective: 'do a thing',
  requiredToolIds: [], dependsOnStepIds: [], completionCriteria: [],
  status: 'pending', createdAt: '', updatedAt: '', ...over,
})

describe('plan readiness', () => {
  it('holds a step back until what it depends on is done', () => {
    const plan = { steps: [
      step({ id: 'a', order: 1 }),
      step({ id: 'b', order: 2, dependsOnStepIds: ['a'] }),
    ] }
    expect(readySteps(plan).map((s) => s.id)).toEqual(['a'])
  })

  it('releases the dependent step once the first completes', () => {
    const plan = { steps: [
      step({ id: 'a', order: 1, status: 'completed' }),
      step({ id: 'b', order: 2, dependsOnStepIds: ['a'] }),
    ] }
    expect(readySteps(plan).map((s) => s.id)).toEqual(['b'])
  })

  // A step the plan decided not to take is not an outstanding obligation.
  it('counts a skipped dependency as satisfied', () => {
    const plan = { steps: [
      step({ id: 'a', order: 1, status: 'skipped' }),
      step({ id: 'b', order: 2, dependsOnStepIds: ['a'] }),
    ] }
    expect(readySteps(plan).map((s) => s.id)).toEqual(['b'])
  })

  it('returns ready steps in plan order', () => {
    const plan = { steps: [step({ id: 'b', order: 2 }), step({ id: 'a', order: 1 })] }
    expect(readySteps(plan).map((s) => s.id)).toEqual(['a', 'b'])
  })

  it('does not call a plan complete while a step is blocked', () => {
    expect(planIsComplete({ steps: [
      step({ id: 'a', status: 'completed' }),
      step({ id: 'b', status: 'blocked' }),
    ] })).toBe(false)
  })

  it('calls a plan complete when every step has settled', () => {
    expect(planIsComplete({ steps: [
      step({ id: 'a', status: 'completed' }),
      step({ id: 'b', status: 'skipped' }),
    ] })).toBe(true)
  })

  // An empty plan is not a finished plan; reporting it complete would let an
  // objective be closed with nothing done.
  it('does not call an empty plan complete', () => {
    expect(planIsComplete({ steps: [] })).toBe(false)
  })
})

describe('dependency cycles', () => {
  // Steps that wait on each other present as a plan that is merely slow.
  it('finds a cycle rather than hanging on it', () => {
    const cycle = findDependencyCycle([
      step({ id: 'a', dependsOnStepIds: ['b'] }),
      step({ id: 'b', dependsOnStepIds: ['a'] }),
    ])
    expect(cycle).toBeTruthy()
    expect(cycle).toContain('a')
    expect(cycle).toContain('b')
  })

  it('finds a longer cycle too', () => {
    expect(findDependencyCycle([
      step({ id: 'a', dependsOnStepIds: ['b'] }),
      step({ id: 'b', dependsOnStepIds: ['c'] }),
      step({ id: 'c', dependsOnStepIds: ['a'] }),
    ])).toBeTruthy()
  })

  it('passes a plain chain', () => {
    expect(findDependencyCycle([
      step({ id: 'a' }),
      step({ id: 'b', dependsOnStepIds: ['a'] }),
      step({ id: 'c', dependsOnStepIds: ['b'] }),
    ])).toBeNull()
  })

  // A reference to a step that does not exist is a different fault, and
  // reporting it as a cycle would send the reader looking for the wrong thing.
  it('does not mistake a dangling reference for a cycle', () => {
    expect(findDependencyCycle([step({ id: 'a', dependsOnStepIds: ['ghost'] })])).toBeNull()
  })

  // A diamond visits the same node twice without cycling.
  it('does not flag a diamond', () => {
    expect(findDependencyCycle([
      step({ id: 'a' }),
      step({ id: 'b', dependsOnStepIds: ['a'] }),
      step({ id: 'c', dependsOnStepIds: ['a'] }),
      step({ id: 'd', dependsOnStepIds: ['b', 'c'] }),
    ])).toBeNull()
  })
})

// ── Approvals ────────────────────────────────────────────────────────────────

describe('approval fingerprinting', () => {
  it('ignores key order, so re-serialising does not invalidate a good approval', () => {
    expect(fingerprintAction({ a: 1, b: 2 })).toBe(fingerprintAction({ b: 2, a: 1 }))
  })

  it('ignores key order at depth', () => {
    expect(fingerprintAction({ x: { a: 1, b: [{ p: 1, q: 2 }] } }))
      .toBe(fingerprintAction({ x: { b: [{ q: 2, p: 1 }], a: 1 } }))
  })

  it('changes when a value changes', () => {
    expect(fingerprintAction({ shares: 10 })).not.toBe(fingerprintAction({ shares: 1000 }))
  })

  it('changes when a field is added', () => {
    expect(fingerprintAction({ shares: 10 })).not.toBe(fingerprintAction({ shares: 10, account: 'x' }))
  })

  it('distinguishes array order, which is meaningful', () => {
    expect(fingerprintAction({ steps: ['a', 'b'] })).not.toBe(fingerprintAction({ steps: ['b', 'a'] }))
  })
})

describe('approvalStillValid', () => {
  const action = { shares: 10, symbol: 'SPY' }
  const approved = {
    status: 'approved' as const,
    actionFingerprint: fingerprintAction(action),
    expiresAt: undefined,
  }

  it('passes the action that was actually approved', () => {
    expect(approvalStillValid(approved, action).ok).toBe(true)
  })

  // The case this whole mechanism exists for: approve small, execute large.
  it('refuses an action that changed after approval', () => {
    const r = approvalStillValid(approved, { shares: 1000, symbol: 'SPY' })
    expect(r.ok).toBe(false)
    expect(r).toMatchObject({ code: 'action_changed' })
  })

  it('refuses an approval that was never granted', () => {
    const r = approvalStillValid({ ...approved, status: 'pending' }, action)
    expect(r).toMatchObject({ ok: false, code: 'not_approved' })
  })

  it('refuses a denied approval', () => {
    const r = approvalStillValid({ ...approved, status: 'denied' }, action)
    expect(r).toMatchObject({ ok: false, code: 'not_approved' })
  })

  it('refuses an expired approval', () => {
    const r = approvalStillValid(
      { ...approved, expiresAt: '2020-01-01T00:00:00Z' },
      action,
      new Date('2026-01-01T00:00:00Z'),
    )
    expect(r).toMatchObject({ ok: false, code: 'expired' })
  })

  it('accepts one that has not expired yet', () => {
    const r = approvalStillValid(
      { ...approved, expiresAt: '2026-12-31T00:00:00Z' },
      action,
      new Date('2026-01-01T00:00:00Z'),
    )
    expect(r.ok).toBe(true)
  })

  // Three distinct failures that need three distinct user responses.
  it('names which of the three failures occurred', () => {
    const codes = new Set([
      approvalStillValid({ ...approved, status: 'pending' }, action),
      approvalStillValid({ ...approved, expiresAt: '2020-01-01T00:00:00Z' }, action),
      approvalStillValid(approved, { shares: 99 }),
    ].map((r) => (r.ok ? 'ok' : r.code)))
    expect(codes).toEqual(new Set(['not_approved', 'expired', 'action_changed']))
  })
})

describe('always-approve floor', () => {
  it('covers everything irreversible, outward-facing or costly', () => {
    for (const a of ['financial_action', 'trading_action', 'external_communication', 'data_share', 'delete', 'permission_change'] as const) {
      expect(alwaysNeedsApproval(a), a).toBe(true)
    }
  })

  // Not on the floor — these are governed by permission level instead, which
  // may still require approval. The floor is a minimum, never a maximum.
  it('leaves policy-governed actions to the permission layer', () => {
    expect(alwaysNeedsApproval('memory_promotion')).toBe(false)
    expect(alwaysNeedsApproval('restricted_action')).toBe(false)
  })
})

describe('audit redaction', () => {
  it('removes secrets at the top level', () => {
    expect(redact({ apiKey: 'sk-live-1', user: 'jeno' })).toEqual({ apiKey: '[redacted]', user: 'jeno' })
  })

  it('removes them at depth and inside arrays', () => {
    const out: any = redact({ calls: [{ headers: { authorization: 'Bearer x' } }] })
    expect(out.calls[0].headers.authorization).toBe('[redacted]')
  })

  it('catches a secret hidden inside a longer key name', () => {
    const out: any = redact({ userApiKeyValue: 'sk-1', refreshTokenForAccount: 't' })
    expect(out.userApiKeyValue).toBe('[redacted]')
    expect(out.refreshTokenForAccount).toBe('[redacted]')
  })

  // §21.1 forbids persisting private reasoning as explicitly as it forbids keys.
  it('removes private reasoning', () => {
    const out: any = redact({ chainOfThought: 'first I...', reasoning: 'because...' })
    expect(out.chainOfThought).toBe('[redacted]')
    expect(out.reasoning).toBe('[redacted]')
  })

  it('leaves ordinary content alone', () => {
    expect(redact({ summary: 'filed 3 documents', count: 3 })).toEqual({ summary: 'filed 3 documents', count: 3 })
  })
})

// ── Agent registration ───────────────────────────────────────────────────────

const agent = (over: Partial<AgentDefinition> = {}): AgentDefinition => ({
  id: 'flow-research', name: 'Flow Research', shortName: 'Research',
  category: 'learning', maturity: 'active',
  description: 'x', capabilities: [],
  readableScopes: [], writableScopes: [],
  requiredPermissionLevel: 'recommendation',
  supportsBackgroundExecution: false, canCreateChildTasks: false,
  canCreateMemoryCandidates: false, canRequestApproval: false,
  toolIds: [], status: 'available', ...over,
})

describe('agent registration honesty', () => {
  // The rule the plan states twice: do not display a planned agent as active.
  it('refuses to register an active agent with nothing behind it', () => {
    expect(() => assertRegistrable(agent({ maturity: 'active' }), false))
      .toThrow(AgentRegistrationError)
  })

  it('refuses the same for validated, restricted and deprecated', () => {
    for (const m of ['validated', 'restricted', 'deprecated'] as const) {
      expect(() => assertRegistrable(agent({ maturity: m }), false), m).toThrow(AgentRegistrationError)
    }
  })

  it('allows a planned agent with no implementation, which is the honest case', () => {
    expect(() => assertRegistrable(agent({ maturity: 'planned' }), false)).not.toThrow()
  })

  // Understating is honest; overstating is not. A working capability may be
  // held at prototype deliberately while it is being proven.
  it('allows an implemented capability to be held at prototype', () => {
    expect(() => assertRegistrable(agent({ maturity: 'prototype' }), true)).not.toThrow()
  })

  it('says what to do about it', () => {
    expect(() => assertRegistrable(agent({ maturity: 'active' }), false))
      .toThrow(/use "planned" until it can actually run a task/)
  })

  it('refuses a read_only agent that claims it can write', () => {
    expect(() => assertRegistrable(agent({ requiredPermissionLevel: 'read_only', writableScopes: ['memory'] }), true))
      .toThrow(/read_only but declares writable scopes/)
  })

  it('requires an id and a name', () => {
    expect(() => assertRegistrable(agent({ id: '' }), true)).toThrow(/id is required/)
    expect(() => assertRegistrable(agent({ name: '  ' }), true)).toThrow(/needs a name/)
  })
})

describe('routing eligibility', () => {
  it('will not route work to something that does not exist yet', () => {
    expect(acceptsNewWork('planned')).toBe(false)
  })

  it('will not route new work to a deprecated capability', () => {
    expect(acceptsNewWork('deprecated')).toBe(false)
  })

  it('routes to everything that can actually run', () => {
    for (const m of ['prototype', 'active', 'validated', 'restricted'] as const) {
      expect(acceptsNewWork(m), m).toBe(true)
    }
  })
})

// ── Tools ────────────────────────────────────────────────────────────────────

const tool = (over: Partial<ToolDefinition> = {}): ToolDefinition => ({
  id: 'web_research', name: 'Web Research', description: 'x',
  category: 'research', status: 'connected',
  supportedActions: ['search', 'fetch'],
  allowedAgentIds: ['flow-research'],
  requiresUserApprovalFor: [], ...over,
})

describe('tool access', () => {
  it('allows a permitted agent a supported action on a working tool', () => {
    expect(checkToolAccess(tool(), 'flow-research', 'search')).toEqual({ allowed: true, requiresApproval: false })
  })

  it('flags an action that needs approval without refusing it outright', () => {
    const r = checkToolAccess(tool({ requiresUserApprovalFor: ['fetch'] }), 'flow-research', 'fetch')
    expect(r).toEqual({ allowed: true, requiresApproval: true })
  })

  // Four different reasons a call does not happen, each needing a different
  // response from the user. A single "denied" would hide which.
  it('distinguishes the four ways access is refused', () => {
    expect(checkToolAccess(undefined, 'a', 'search')).toMatchObject({ code: 'not_registered' })
    expect(checkToolAccess(tool(), 'venture-flow', 'search')).toMatchObject({ code: 'agent_not_permitted' })
    expect(checkToolAccess(tool(), 'flow-research', 'delete')).toMatchObject({ code: 'action_not_supported' })
    expect(checkToolAccess(tool({ status: 'not_configured' }), 'flow-research', 'search'))
      .toMatchObject({ code: 'tool_unusable' })
  })

  it('surfaces the tool error in the refusal, so the user can fix it', () => {
    const r = checkToolAccess(tool({ status: 'error', lastError: 'CAPTCHA' }), 'flow-research', 'search')
    expect(r.allowed).toBe(false)
    if (!r.allowed) expect(r.reason).toMatch(/CAPTCHA/)
  })

  it('lists what the tool does support when the action is wrong', () => {
    const r = checkToolAccess(tool(), 'flow-research', 'delete')
    if (!r.allowed) expect(r.reason).toMatch(/search, fetch/)
  })

  // "Never present unavailable, disconnected, or future tools as connected."
  it('treats only connected and available as usable', () => {
    expect(isUsable('connected')).toBe(true)
    expect(isUsable('available')).toBe(true)
    for (const s of ['requires_permission', 'not_configured', 'unavailable', 'error'] as const) {
      expect(isUsable(s), s).toBe(false)
    }
  })
})

// ── Goals, learning, ids, events ─────────────────────────────────────────────

describe('goal progress', () => {
  it('reports a fraction when there is something to measure', () => {
    expect(goalProgress({ targetValue: 1000, currentValue: 250 })).toBe(0.25)
  })

  // Null is "nothing to measure", zero is "measured, no movement". Rendering
  // the first as 0% reports failure where there is only absence.
  it('returns null rather than zero when the goal has no target', () => {
    expect(goalProgress({ targetValue: undefined, currentValue: 5 })).toBeNull()
    expect(goalProgress({ targetValue: 0, currentValue: 5 })).toBeNull()
    expect(goalProgress({ targetValue: 100, currentValue: undefined })).toBeNull()
  })

  it('still reports a real zero as zero', () => {
    expect(goalProgress({ targetValue: 100, currentValue: 0 })).toBe(0)
  })

  it('clamps past the target rather than reporting over 100%', () => {
    expect(goalProgress({ targetValue: 100, currentValue: 150 })).toBe(1)
  })
})

describe('learning thresholds', () => {
  // One outcome is an anecdote — the same discipline the trading scorecard
  // applies to strategy promotion.
  it('does not call a lesson supported on a single outcome', () => {
    expect(lessonIsSupported({ supportingOutcomeCount: 1 })).toBe(false)
    expect(lessonIsSupported({ supportingOutcomeCount: 3 })).toBe(true)
  })

  it('only autosaves observations of our own system, and only when confident', () => {
    expect(mayAutosave({ type: 'outcome', confidence: 0.9 })).toBe(true)
    expect(mayAutosave({ type: 'experience', confidence: 0.9 })).toBe(true)
    expect(mayAutosave({ type: 'outcome', confidence: 0.5 })).toBe(false)
  })

  // Anything strategic, financial or inferred goes to the user.
  it('never autosaves a conclusion about the world', () => {
    for (const t of ['knowledge', 'strategy', 'lesson', 'hypothesis', 'decision', 'preference'] as const) {
      expect(mayAutosave({ type: t, confidence: 1 }), t).toBe(false)
    }
  })

  // An experiment that can only succeed is not a test.
  it('requires an experiment to say how it could fail', () => {
    expect(experimentIsWellFormed({ hypothesis: 'h', successCriteria: ['a'], failureCriteria: [] })).toBe(false)
    expect(experimentIsWellFormed({ hypothesis: 'h', successCriteria: ['a'], failureCriteria: ['b'] })).toBe(true)
  })

  it('requires an experiment to have a hypothesis at all', () => {
    expect(experimentIsWellFormed({ hypothesis: '', successCriteria: ['a'], failureCriteria: ['b'] })).toBe(false)
  })
})

describe('ids', () => {
  it('prefixes by record kind so a mis-wired reference is visible', () => {
    expect(newId('task').startsWith('task_')).toBe(true)
    expect(isId('task', newId('task'))).toBe(true)
    expect(isId('goal', newId('task'))).toBe(false)
  })

  it('reads a kind back off an id', () => {
    expect(kindOf(newId('approval'))).toBe('approval')
    expect(kindOf('nope_123')).toBeNull()
  })

  it('does not collide across calls', () => {
    const ids = new Set(Array.from({ length: 500 }, () => newId('event')))
    expect(ids.size).toBe(500)
  })
})

describe('event classification', () => {
  it('knows what counts as a failure', () => {
    expect(isFailureEvent('task_failed')).toBe(true)
    expect(isFailureEvent('tool_failed')).toBe(true)
    expect(isFailureEvent('task_completed')).toBe(false)
  })

  // Agent Watch's Learning feed is built from exactly this set, so it cannot
  // drift from what the rest of the system calls learning.
  it('knows what counts as learning', () => {
    expect(isLearningEvent('lesson_created')).toBe(true)
    expect(isLearningEvent('outcome_recorded')).toBe(true)
    expect(isLearningEvent('graph_contradiction_detected')).toBe(true)
    expect(isLearningEvent('task_started')).toBe(false)
  })
})
