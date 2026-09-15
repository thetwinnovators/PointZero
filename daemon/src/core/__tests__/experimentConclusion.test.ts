// Closing an experiment.
//
// `flow_experiments` had an INSERT and nothing else — no select, no update, no
// route, no screen. So Flow Lab designed five experiments, the owner approved
// all five, and every one sat at `active` with a null result for four days,
// because there was nowhere for a result to go.
//
// That is why Flow Lab had never completed anything. Stopping at approval is
// deliberate — it designs experiments and never runs them — but the far side of
// that gap was missing, so its work had no way to finish.
//
// The rules that matter here are about who decides and what cannot be undone.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FlowOsStore } from '../store/flowOsStore.js'

let dir: string
let store: FlowOsStore

const experiment = (over: Record<string, unknown> = {}) => store.createExperiment({
  title: 'Cheap validation: why stylists lose repeat clients',
  domain: 'venture',
  hypothesis: 'Stylists are losing repeat clients when rebooking depends on remembering to text',
  expectedOutcome: 'Enough signal to tell whether the hypothesis is worth a larger test.',
  variables: ['The claim under test'],
  constraints: ['No money is spent.'],
  successCriteria: ['A measurable result is obtained within the stated window.'],
  failureCriteria: ['No measurable result within the window.'],
  executionPlan: ['Run it once, unchanged.'],
  measurements: ['Observed result'],
  status: 'active',
  linkedGoalIds: [],
  linkedTaskIds: ['task_1'],
  ...over,
} as any)

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'exp-'))
  store = new FlowOsStore(join(dir, 'exp.db'))
})
afterEach(() => {
  store.close()
  try { rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ }
})

describe('reading an experiment back', () => {
  it('returns one that was written', () => {
    const e = experiment()
    const read = store.getExperiment(e.id)!
    expect(read.title).toBe(e.title)
    expect(read.successCriteria).toEqual(['A measurable result is obtained within the stated window.'])
    expect(read.failureCriteria).toEqual(['No measurable result within the window.'])
  })

  it('lists them, newest first, and filters by status', () => {
    experiment({ title: 'one' })
    experiment({ title: 'two', status: 'completed' })
    expect(store.listExperiments().map((e) => e.title)).toContain('one')
    expect(store.listExperiments({ status: ['active'] }).map((e) => e.title)).toEqual(['one'])
  })

  // The link is a JSON array, so a LIKE would match an id that is a prefix of
  // another one.
  it('filters by task without matching a prefix of another id', () => {
    experiment({ linkedTaskIds: ['task_1'] })
    experiment({ linkedTaskIds: ['task_12'] })
    expect(store.listExperiments({ taskId: 'task_1' })).toHaveLength(1)
  })

  it('reports nothing for an id that does not exist', () => {
    expect(store.getExperiment('experiment_nope')).toBeNull()
  })
})

describe('concluding one', () => {
  it('records the result and closes it', () => {
    const e = experiment()
    const done = store.concludeExperiment(e.id, {
      result: 'Ten stylists asked; seven said they never rebook without a prompt.',
      interpretation: 'Points the same way as the hypothesis, on a small sample.',
      confidence: 0.4,
    })
    expect(done.status).toBe('completed')
    expect(done.result).toContain('seven said')
    expect(done.confidence).toBe(0.4)
  })

  it('survives a round trip to disk', () => {
    const e = experiment()
    store.concludeExperiment(e.id, { result: 'nothing measurable happened' })
    expect(store.getExperiment(e.id)!.status).toBe('completed')
    expect(store.getExperiment(e.id)!.result).toBe('nothing measurable happened')
  })

  // The whole point of writing criteria down in advance is that somebody
  // compares the result against them afterwards. A store that inferred success
  // from the prose would defeat it.
  it('does not judge the result itself', () => {
    const e = experiment()
    const done = store.concludeExperiment(e.id, { result: 'It worked brilliantly.' })
    // Closed, with no verdict invented from the words.
    expect(done.status).toBe('completed')
    expect(done.interpretation).toBeUndefined()
  })

  // An inconvenient outcome quietly becoming a convenient one is the failure
  // this record exists to prevent.
  it('refuses to conclude the same experiment twice', () => {
    const e = experiment()
    store.concludeExperiment(e.id, { result: 'no measurable result within the window' })
    expect(() => store.concludeExperiment(e.id, { result: 'actually it went well' }))
      .toThrow(/already concluded/i)
    expect(store.getExperiment(e.id)!.result).toBe('no measurable result within the window')
  })

  it('refuses to conclude a cancelled experiment', () => {
    const e = experiment({ status: 'cancelled' })
    expect(() => store.concludeExperiment(e.id, { result: 'x' })).toThrow(/cancelled/i)
  })

  it('refuses an id that does not exist', () => {
    expect(() => store.concludeExperiment('experiment_nope', { result: 'x' })).toThrow(/no experiment/i)
  })

  // An experiment marked concluded must never lack the record of what happened.
  it('carries the outcome it was closed with', () => {
    const e = experiment()
    const outcome = store.createOutcome({
      experimentId: e.id, taskId: 'task_1',
      summary: 'ran it', expected: e.expectedOutcome, actual: 'seven of ten',
      verdict: 'as_expected', measurements: [], goalIds: [],
    })
    const done = store.concludeExperiment(e.id, { result: 'seven of ten', outcomeId: outcome.id })
    expect(done.outcomeId).toBe(outcome.id)
    expect(store.listOutcomes().find((o) => o.id === outcome.id)?.experimentId).toBe(e.id)
  })
})

// The state the live system was in: designed, approved, and stuck.
describe('the five that were stuck', () => {
  it('are findable now, which they were not before', () => {
    for (let i = 0; i < 5; i++) experiment({ title: `stuck ${i}` })
    const open = store.listExperiments({ status: ['active'] })
    expect(open).toHaveLength(5)
    expect(open.every((e) => e.result === undefined)).toBe(true)
  })

  it('can each be closed independently', () => {
    const ids = [0, 1, 2].map((i) => experiment({ title: `stuck ${i}` }).id)
    store.concludeExperiment(ids[1]!, { result: 'did not run in the end' })
    expect(store.listExperiments({ status: ['active'] })).toHaveLength(2)
    expect(store.listExperiments({ status: ['completed'] })).toHaveLength(1)
  })
})
