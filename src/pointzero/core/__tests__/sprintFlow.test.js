// Stepper and stage status (FR-1), Next best action (FR-2), and the evidence
// and disposition operations (FR-6, FR-10, FR-20, RS-12/14).
import { describe, it, expect } from 'vitest'
import { phaseStates, stageStates, nextBestAction } from '../sprintFlow.js'
import {
  confirmEvidence, unconfirmEvidence, rejectEvidence, restoreEvidence, setAgeReason,
  addDiscoveryEvidence, setDisposition, withVerdict, syncDerived,
} from '../evidenceOps.js'
import { evidenceQualifies, summariseEvidence } from '../freshness.js'

const NOW = new Date('2026-12-01T12:00:00Z')
const NAMES = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']
const stages = { stage1: {}, stage2: [], stage3: [], stage4: [], stage6: {} }
const draft = (id, date = '2026-06-01') => ({ id, source: 'llm', confirmedAt: null, url: `https://example.org/${id}`, claim: 'c', publishedDate: date })
const sprint = (score = 8, extra = {}) => ({
  id: 's', title: 'T', problemStatement: 'p', status: 'complete', problemDiscovery: 'answers', ...stages,
  stage5: { pillars: Object.fromEntries(NAMES.map((n) => [n, { score, evidence: [draft(`${n}-1`)] }])) },
  stageErrors: Object.fromEntries(['stage1', 'stage2', 'stage3', 'stage4', 'stage5', 'stage6'].map((k) => [k, null])),
  ...extra,
})

describe('stage and phase status', () => {
  it('reads each stage from the stored errors and data; empty responses are told apart', () => {
    const s = stageStates({ ...sprint(), stage3: null, stageErrors: { stage3: 'empty-response', stage4: 'parse-failed' } })
    expect(s.map((x) => x.state)).toEqual(['done', 'done', 'empty', 'failed', 'done', 'done'])
  })

  it('marks the stage being run from the run log', () => {
    const s = stageStates({ status: 'running', runLogs: ['Stage 2: Pain Point Map complete'], stage1: {}, stage2: [] })
    expect(s.find((x) => x.state === 'running').n).toBe(3)
  })

  it('locks phases until what they need exists', () => {
    expect(phaseStates({ title: 't' })).toMatchObject({ define: { state: 'open' }, analyse: { state: 'locked' }, decide: { state: 'locked' }, build: { state: 'locked' } })
    const p = phaseStates(sprint(), { now: NOW })
    expect(p).toMatchObject({ define: { state: 'done' }, analyse: { state: 'done' }, decide: { state: 'open' }, build: { state: 'open' } })
    expect(phaseStates(setDisposition(sprint(), 'parked'), { now: NOW }).decide.state).toBe('done')
  })
})

describe('next best action', () => {
  it('follows discovery, run, retry, evidence, PRD, decision, export', () => {
    // Define first (user, 2026-12-08): say what you want to do, then the questions.
    expect(nextBestAction({ title: 't' })).toMatchObject({ id: 'write-problem', phase: 'frame' })
    expect(nextBestAction({ title: 't', problemStatement: 'p' }).id).toBe('generate-questions')
    expect(nextBestAction({ followUpQuestions: 'q' }).id).toBe('answer-questions')
    expect(nextBestAction({ followUpQuestions: 'q', problemDiscovery: 'a' }).id).toBe('run')
    expect(nextBestAction({ status: 'running' }).id).toBe('watch')
    const partial = { ...sprint(), stage4: null, stageErrors: { stage4: 'parse-failed' } }
    expect(nextBestAction(partial, { now: NOW })).toMatchObject({ id: 'retry-failed', label: 'Retry Feasibility matrix' })
    expect(nextBestAction(sprint(), { now: NOW })).toMatchObject({ id: 'gather-evidence', phase: 'decide' })
    const backed = sprint(8)
    for (const n of NAMES.slice(0, 3)) backed.stage5.pillars[n].evidence = [{ id: n, source: 'user_discovery', claim: 'x' }]
    expect(nextBestAction(backed, { now: NOW }).id).toBe('generate-prd')
    expect(nextBestAction({ ...backed, prdNotes: 'prd' }, { now: NOW }).id).toBe('set-disposition')
    expect(nextBestAction(setDisposition({ ...backed, prdNotes: 'prd' }, 'validated'), { now: NOW }).id).toBe('export')
    expect(nextBestAction(sprint(2), { now: NOW }).id).toBe('set-disposition')   // DROP: evidence will not save it
  })
})

describe('evidence operations', () => {
  it('confirming sources on 3 of 5 pillars moves the verdict to BUILD, in code, with a change note', () => {
    let item = sprint(8)
    let change = null
    for (const n of NAMES.slice(0, 3)) ({ item, change } = confirmEvidence(item, n, `${n}-1`, NOW))
    expect(item.verdict).toBe('BUILD')
    expect(item.verdictRationale).toMatch(/60%/)
    expect(change).toEqual({ at: NOW.toISOString(), from: 'VALIDATE', to: 'BUILD', cause: 'evidence', note: 'Validate → Build: 3 of 5 pillars now have qualifying evidence.' })
    expect(item.verdictHistory).toEqual([change])                       // kept on the sprint (FR-10)
    expect(item.pillarCoverage).toEqual({ scored: 5, total: 5, unmapped: [] })  // FR-12
    expect(item.stage5.pillars.Desirability.evidence[0]).toMatchObject({ source: 'web', confirmedAt: NOW.toISOString() })
  })

  it('a confirmed source that is stale counts only with a written reason, which is stored', () => {
    let item = sprint(8)
    item.stage5.pillars.Desirability.evidence = [draft('old', '2015-01-01')]
    ;({ item } = confirmEvidence(item, 'Desirability', 'old', NOW))
    expect(evidenceQualifies(item.stage5.pillars.Desirability.evidence[0], NOW)).toBe(false)
    ;({ item } = setAgeReason(item, 'Desirability', 'old', 'evergreen', 'The regulation text has not changed.', NOW))
    expect(item.stage5.pillars.Desirability.evidence[0].evergreen).toEqual({ reason: 'The regulation text has not changed.', at: NOW.toISOString() })
    expect(evidenceQualifies(item.stage5.pillars.Desirability.evidence[0], NOW)).toBe(true)
    ;({ item } = setAgeReason(item, 'Desirability', 'old', 'evergreen', '   ', NOW))
    expect(evidenceQualifies(item.stage5.pillars.Desirability.evidence[0], NOW)).toBe(false)
  })

  it('rejecting marks, never deletes; a rejected item never counts and is left out of counts', () => {
    let { item } = confirmEvidence(sprint(8), 'Desirability', 'Desirability-1', NOW)
    ;({ item } = rejectEvidence(item, 'Desirability', 'Desirability-1', NOW))
    const e = item.stage5.pillars.Desirability.evidence
    expect(e).toHaveLength(1)
    expect(e[0]).toMatchObject({ source: 'llm', confirmedAt: null, rejectedAt: NOW.toISOString() })
    expect(evidenceQualifies(e[0], NOW)).toBe(false)
    expect(summariseEvidence(e, NOW)).toMatchObject({ drafts: 0, fresh: 0 })
    ;({ item } = restoreEvidence(item, 'Desirability', 'Desirability-1', NOW))
    expect(item.stage5.pillars.Desirability.evidence[0].rejectedAt).toBeNull()
    ;({ item } = unconfirmEvidence(item, 'Desirability', 'Desirability-1', NOW))
    expect(item.stage5.pillars.Desirability.evidence[0].source).toBe('llm')
  })

  it('a source without a link cannot be confirmed as web evidence', () => {
    const item = sprint(8)
    item.stage5.pillars.Desirability.evidence = [{ id: 'x', source: 'llm', claim: 'no link' }]
    expect(() => confirmEvidence(item, 'Desirability', 'x', NOW)).toThrow(/link/)
  })

  it('the person adds discovery evidence, tagged user_discovery, which counts', () => {
    const { item } = addDiscoveryEvidence(sprint(8), 'Viability', { claim: '14 of 20 interviewees pay for a workaround', kind: 'interview', date: '2026-11-20' }, NOW)
    const added = item.stage5.pillars.Viability.evidence.at(-1)
    expect(added).toMatchObject({ source: 'user_discovery', kind: 'interview', date: '2026-11-20' })
    expect(evidenceQualifies(added, NOW)).toBe(true)
    expect(() => addDiscoveryEvidence(sprint(8), 'Viability', { claim: ' ' })).toThrow()
  })

  it('the composite stays what the code computes from the pillars; evidence does not move it', () => {
    const before = { ...sprint(8), compositeScore: 80 }
    const { item } = confirmEvidence(before, 'Desirability', 'Desirability-1', NOW)
    expect(item.compositeScore).toBe(80)
    expect(withVerdict(before, before, NOW).change).toBeNull()
  })

  it('syncDerived brings an older stored score and verdict in line, and records why', () => {
    const old = { ...sprint(8), compositeScore: 61, verdict: 'PARK', verdictRationale: 'old rules' }
    old.stage5.pillars.Impact = { score: 1, weight: 20 }   // counted 20 by the old rules
    const { item, changed, change } = syncDerived(old, NOW)
    expect(changed).toBe(true)
    expect(item).toMatchObject({ compositeScore: 80, verdict: 'VALIDATE', pillarCoverage: { scored: 5, unmapped: ['Impact'] } })
    expect(change).toMatchObject({ from: 'PARK', to: 'VALIDATE', cause: 'recalculated' })
    expect(change.note).toMatch(/score 61 → 80/)
    expect(syncDerived(item, NOW).changed).toBe(false)     // already in line: nothing to save
  })
})

describe('disposition', () => {
  it('records value, reason and date without touching the run status; null clears it', () => {
    const d = setDisposition(sprint(), 'parked', 'Waiting for pricing data', NOW)
    expect(d.status).toBe('complete')
    expect(d.disposition).toEqual({ value: 'parked', reason: 'Waiting for pricing data', decidedAt: NOW.toISOString(), by: null })
    const cleared = setDisposition(d, null, '', NOW)
    expect(cleared.disposition).toBeNull()
    expect(cleared.dispositionHistory.map((h) => h.value)).toEqual(['parked', null])   // the earlier decision is kept
  })
  // User, 2026-12-09: "records who made the decision and saves their reason ... along with a time stamp".
  it('records who decided, and keeps every earlier decision with its reason', () => {
    const legacy = { ...sprint(), disposition: { value: 'parked', reason: 'Old reason', decidedAt: '2026-01-01T00:00:00.000Z' } }
    const d = setDisposition(legacy, 'validated', 'Pricing came back', NOW, { id: 'owner', name: 'Dana Fake' })
    expect(d.disposition).toMatchObject({ value: 'validated', reason: 'Pricing came back', by: { id: 'owner', name: 'Dana Fake' }, decidedAt: NOW.toISOString() })
    expect(d.dispositionHistory).toHaveLength(2)
    expect(d.dispositionHistory[0]).toMatchObject({ value: 'parked', reason: 'Old reason', by: null })
    expect(() => setDisposition(d, 'shipped')).toThrow()
  })
})
